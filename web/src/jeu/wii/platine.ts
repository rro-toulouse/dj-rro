// La platine Wii, Input Device `wii` (PRD M15, ticket 3 ; ADR 0018 amendé). Le transport
// est celui du prototype M10 (docs/hardware/wii-webhid.md) :
// - init de rro-adapters (wii/transport.rs) : demande d'état 0x15, 0x55 en 0xA400F0, 0x00 en
//   0xA400FB, lecture et vérification de l'identifiant en 0xA400FA, puis le mode de rapport 0x32 en
//   continu. WebHID retire l'identifiant du rapport : l'accusé 0x22 porte le rapport accusé en
//   `data[2]` et l'erreur en `data[3]`, l'identifiant est en `data[5..11]` de 0x21 ;
// - un rapport d'état 0x20 relance le mode 0x32 (comme `next_extension`) ;
// - un rejet de `sendReport` est une déconnexion : la Wiimote s'est éteinte.
//
// Le décodage est celui de Rust (DecodeurWii) : chaque `inputreport` lui passe ses octets, et chaque
// Turntable State part tout de suite sur la CiblePlatine, depuis le thread principal (environ 100 Hz).
//
// La calibration (PRD M15, ticket 4) passe par le calibreur de Rust (wii/calibration.ts), qui écoute
// les rapports bruts. La platine relit celle des Réglages à chaque rapport : quand elle change, le
// décodeur est recréé avec elle, sans rouvrir la Wiimote.
//
// La lumière d'Euphoria est la LED de la platine : 0x01 en 0xA400FB l'allume, 0x00 l'éteint. Les
// écritures passent une à une, chacune attendant son accusé.

import { ErreurJoueur, texteErreur } from "../../i18n/erreurs";
import { message } from "../../i18n/message";
import type { Calibrable, CiblePlatine, EtatLumiere, InputDevice } from "../input-devices";
import { type CalibreurWii, calibrableWii } from "./calibration";
import { CALIBRATION_WII_PAR_DEFAUT, type CalibrationWii, type DecodeurWii, RAPPORT_ETAT } from "./decodeur";
import type { AppareilHid, FiltreHid, RapportHid } from "../hid";

const NINTENDO = 0x057e;
/** Les Wiimote : RVL-CNT-01 et RVL-CNT-01-TR (Wiimote Plus). */
export const FILTRES_WII: readonly FiltreHid[] = [
  { vendorId: NINTENDO, productId: 0x0306 },
  { vendorId: NINTENDO, productId: 0x0330 },
];

export const estUneWiimote = (a: { vendorId: number; productId: number }) =>
  FILTRES_WII.some((f) => f.vendorId === a.vendorId && f.productId === a.productId);

/** Identifiant d'extension de la platine Wii. */
const ID_PLATINE = [0x03, 0x00, 0xa4, 0x20, 0x01, 0x03];
const MODE_32 = new Uint8Array([0x04, 0x32]);
/** Registre de la LED d'Euphoria (0xA400FB), qui sert aussi à l'init. */
const REGISTRE_LED = 0xfb;
const DELAI_REPONSE_MS = 1000;

/** Rapport 0x16 (sans son identifiant) qui écrit `valeur` en 0xA400`bas`. */
function rapportEcriture(bas: number, valeur: number): Uint8Array<ArrayBuffer> {
  const r = new Uint8Array(21);
  r.set([0x04, 0xa4, 0x00, bas, 0x01, valeur]);
  return r;
}

const accuse = (id: number, d: Uint8Array) => (id === 0x22 && d.length >= 4 && d[2] === 0x16 ? { erreur: d[3] } : null);
const identifiant = (id: number, d: Uint8Array) =>
  id === 0x21 && d.length >= 11 ? { erreur: d[2] & 0x0f, id: [...d.subarray(5, 11)] } : null;

const hex = (octets: readonly number[]) => octets.map((o) => o.toString(16).toUpperCase().padStart(2, "0")).join(" ");

interface Attente {
  lire(reportId: number, data: Uint8Array): unknown;
  resoudre(valeur: unknown): void;
}

export class PlatineWii implements InputDevice {
  /** Durée d'un état de la LED quand elle clignote. */
  static readonly DEMI_PERIODE_CLIGNOTEMENT_MS = 250;

  readonly type = "wii";
  /** Une seule platine Wii par joueur en v1 : l'id ne dépend pas de l'appareil. */
  readonly id = "wii";
  readonly nom = message("platines.wii");

  private appareil: AppareilHid | null = null;
  private decodeur: DecodeurWii | null = null;
  private initialisee = false;
  private connecte_ = false;
  /** La dernière erreur d'ouverture ou d'init ; vide si tout va bien. */
  erreur = "";
  private readonly abonnes = new Set<(connecte: boolean) => void>();
  private cible: CiblePlatine | null = null;
  private attentes: Attente[] = [];

  /** L'état voulu de la lumière, la valeur de la LED voulue et la dernière écrite. */
  private lumiere: EtatLumiere = "eteinte";
  private ledVoulue = 0;
  private ledEcrite = 0;
  private clignotement: ReturnType<typeof setInterval> | null = null;
  private ecritures: Promise<void> = Promise.resolve();

  private readonly lireRapport = (e: Event) => this.recevoir(e as RapportHid);
  private readonly calibrationLue: () => CalibrationWii;
  /** La calibration du décodeur en cours. */
  private calibrationDecodeur: CalibrationWii | null = null;
  private readonly ecouteurs = new Set<(reportId: number, data: Uint8Array) => void>();

  /** La calibration guidée, si la platine a un calibreur. */
  readonly calibration?: Calibrable<CalibrationWii>;

  /**
   * `creerDecodeur` : un décodeur neuf, à chaque ouverture et à chaque nouvelle calibration ;
   * `calibration` : celle des Réglages, relue à chaque rapport ; `creerCalibreur` : la capacité
   * calibration.
   */
  constructor(
    private readonly creerDecodeur: (calibration: CalibrationWii) => DecodeurWii,
    options: { calibration?: () => CalibrationWii; creerCalibreur?: () => CalibreurWii } = {},
  ) {
    this.calibrationLue = options.calibration ?? (() => CALIBRATION_WII_PAR_DEFAUT);
    if (options.creerCalibreur) {
      this.calibration = calibrableWii((ecouteur) => {
        this.ecouteurs.add(ecouteur);
        return () => void this.ecouteurs.delete(ecouteur);
      }, options.creerCalibreur);
    }
  }

  /** Un décodeur neuf, avec la calibration des Réglages. */
  private nouveauDecodeur(): void {
    this.decodeur?.liberer();
    this.calibrationDecodeur = this.calibrationLue();
    this.decodeur = this.creerDecodeur(this.calibrationDecodeur);
  }

  get connecte(): boolean {
    return this.connecte_;
  }

  surConnexion(abonne: (connecte: boolean) => void): () => void {
    this.abonnes.add(abonne);
    return () => void this.abonnes.delete(abonne);
  }

  brancher(cible: CiblePlatine): () => void {
    this.cible = cible;
    return () => {
      if (this.cible === cible) {
        this.cible = null;
      }
    };
  }

  /** Ouvre `appareil` et fait l'init ; renvoie `true` si la platine envoie ses rapports. */
  async ouvrir(appareil: AppareilHid): Promise<boolean> {
    this.appareil?.removeEventListener("inputreport", this.lireRapport);
    this.appareil = appareil;
    this.initialisee = false;
    this.nouveauDecodeur();
    try {
      if (!appareil.opened) {
        await appareil.open();
      }
      appareil.addEventListener("inputreport", this.lireRapport);
      await this.initialiser(appareil);
    } catch (e) {
      this.erreur = texteErreur(e);
      this.changerConnexion(false);
      return false;
    }
    this.erreur = "";
    this.initialisee = true;
    // L'init a écrit 0x00 en 0xA400FB : la LED est éteinte.
    this.ledEcrite = 0;
    this.changerConnexion(true);
    this.ecrireLed();
    return true;
  }

  /** La Wiimote est partie (`disconnect`, ou un rapport refusé). */
  deconnecter(): void {
    this.initialisee = false;
    this.appareil?.removeEventListener("inputreport", this.lireRapport);
    this.changerConnexion(false);
  }

  eclairer(etat: EtatLumiere): void {
    if (etat === this.lumiere) {
      return;
    }
    this.lumiere = etat;
    if (this.clignotement !== null) {
      clearInterval(this.clignotement);
      this.clignotement = null;
    }
    this.ledVoulue = etat === "eteinte" ? 0 : 1;
    if (etat === "clignotante") {
      this.clignotement = setInterval(() => {
        this.ledVoulue = 1 - this.ledVoulue;
        this.ecrireLed();
      }, PlatineWii.DEMI_PERIODE_CLIGNOTEMENT_MS);
    }
    this.ecrireLed();
  }

  private changerConnexion(connecte: boolean): void {
    if (connecte === this.connecte_) {
      return;
    }
    this.connecte_ = connecte;
    for (const abonne of this.abonnes) {
      abonne(connecte);
    }
  }

  /** Écrit la LED voulue si elle a changé, à la suite des écritures en cours. */
  private ecrireLed(): void {
    this.ecritures = this.ecritures.then(async () => {
      const appareil = this.appareil;
      const valeur = this.ledVoulue;
      if (!this.initialisee || appareil === null || valeur === this.ledEcrite) {
        return;
      }
      try {
        await this.ecrireRegistre(appareil, REGISTRE_LED, valeur, "Euphoria LED");
        this.ledEcrite = valeur;
      } catch {
        // Rejet de sendReport, ou pas d'accusé : la Wiimote est partie.
        this.deconnecter();
      }
    });
  }

  private async initialiser(appareil: AppareilHid): Promise<void> {
    await this.envoyer(appareil, 0x15, new Uint8Array([0x00]), "status request 0x15");
    await this.ecrireRegistre(appareil, 0xf0, 0x55, "0x55 to 0xA400F0");
    await this.ecrireRegistre(appareil, REGISTRE_LED, 0x00, "0x00 to 0xA400FB");
    const etape = "identifier read at 0xA400FA";
    const reponse = this.attendre(identifiant, etape);
    await this.envoyer(appareil, 0x17, new Uint8Array([0x04, 0xa4, 0x00, 0xfa, 0x00, 0x06]), etape);
    const { erreur, id } = await reponse;
    if (erreur !== 0) {
      throw new ErreurJoueur("erreurs.wii.lectureRejetee", { code: erreur, etape });
    }
    if (hex(id) !== hex(ID_PLATINE)) {
      throw new ErreurJoueur("erreurs.wii.extensionInconnue", { id: hex(id) });
    }
    await this.envoyer(appareil, 0x12, MODE_32, "report mode 0x32");
  }

  private async envoyer(appareil: AppareilHid, reportId: number, data: Uint8Array<ArrayBuffer>, etape: string) {
    try {
      await appareil.sendReport(reportId, data);
    } catch (e) {
      const nom = e instanceof Error ? `${e.name} ${e.message}` : String(e);
      throw new ErreurJoueur("erreurs.wii.envoiRefuse", { rapport: `0x${reportId.toString(16)}`, etape, detail: nom });
    }
  }

  private async ecrireRegistre(appareil: AppareilHid, bas: number, valeur: number, etape: string): Promise<void> {
    const reponse = this.attendre(accuse, etape);
    await this.envoyer(appareil, 0x16, rapportEcriture(bas, valeur), etape);
    const { erreur } = await reponse;
    if (erreur !== 0) {
      throw new ErreurJoueur("erreurs.wii.ecritureRejetee", { code: erreur, etape });
    }
  }

  /** Attend un rapport pour lequel `lire` ne rend pas `null`. Si l'envoi qui le demande est
   * refusé, personne n'attend plus : le délai dépassé n'est pas une erreur non traitée. */
  private attendre<T>(lire: (reportId: number, data: Uint8Array) => T | null, etape: string): Promise<T> {
    const reponse = new Promise<T>((resoudre, rejeter) => {
      const attente: Attente = { lire, resoudre: resoudre as (v: unknown) => void };
      this.attentes.push(attente);
      setTimeout(() => {
        if (this.attentes.includes(attente)) {
          this.attentes = this.attentes.filter((a) => a !== attente);
          rejeter(new ErreurJoueur("erreurs.wii.sansReponse", { etape }));
        }
      }, DELAI_REPONSE_MS);
    });
    reponse.catch(() => {});
    return reponse;
  }

  private recevoir(e: RapportHid): void {
    const data = new Uint8Array(e.data.buffer, e.data.byteOffset, e.data.byteLength);
    if (this.attentes.length > 0) {
      for (const attente of [...this.attentes]) {
        const lu = attente.lire(e.reportId, data);
        if (lu !== null) {
          this.attentes = this.attentes.filter((a) => a !== attente);
          attente.resoudre(lu);
        }
      }
    }
    for (const ecouteur of this.ecouteurs) {
      ecouteur(e.reportId, data);
    }
    if (this.decodeur !== null && this.calibrationLue() !== this.calibrationDecodeur) {
      this.nouveauDecodeur();
    }
    // Les rapports sont horodatés en µs entières : le décodeur les tronquerait.
    const etat = this.decodeur?.pousser(e.reportId, data, Math.round(e.timeStamp * 1000)) ?? null;
    if (etat !== null) {
      this.cible?.input(etat);
    } else if (e.reportId === RAPPORT_ETAT && this.initialisee && this.appareil !== null) {
      // Extension rebranchée ou changement d'état : relancer le mode 0x32.
      this.appareil.sendReport(0x12, MODE_32).catch(() => this.deconnecter());
    }
  }
}
