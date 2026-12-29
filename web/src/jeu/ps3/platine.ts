// La platine PS3, Input Device `ps3` (ADR 0018), par son dongle USB. Le dongle envoie ses rapports
// sans rien demander : ouvrir suffit, il n'y a ni init ni écriture.
//
// Le dongle ouvert ne veut pas dire la platine connectée : éteinte, il continue d'envoyer un rapport
// neutre, que le décodeur de Rust reconnaît en une demi-seconde. La platine est alors déconnectée,
// et le registre passe au clavier ; elle revient seule au premier rapport qui n'est plus neutre.
//
// La calibration (calibration.ts) écoute les rapports bruts. La platine relit celle des Réglages à
// chaque rapport, comme la platine Wii : une nouvelle s'applique à chaud.
//
// Pas de lumière d'Euphoria : aucune commande essayée ne l'allume (docs/hardware/ps3-webhid.md).

import { ErreurJoueur, texteErreur } from "../../i18n/erreurs";
import { message } from "../../i18n/message";
import type { AppareilHid, FiltreHid, RapportHid } from "../hid";
import type { Calibrable, CiblePlatine, InputDevice } from "../input-devices";
import { calibrablePs3, type CalibreurPs3 } from "./calibration";
import { CALIBRATION_PS3_PAR_DEFAUT, type CalibrationPs3, type DecodeurPs3 } from "./decodeur";

/** Le dongle de la platine PS3. */
export const FILTRE_PS3: Readonly<FiltreHid> = Object.freeze({ vendorId: 0x12ba, productId: 0x0140 });

export const estUnDonglePs3 = (a: FiltreHid) =>
  a.vendorId === FILTRE_PS3.vendorId && a.productId === FILTRE_PS3.productId;

export class PlatinePs3 implements InputDevice {
  readonly type = "ps3";
  /** Une seule platine PS3 par joueur : l'id ne dépend pas de l'appareil. */
  readonly id = "ps3";
  readonly nom = message("platines.ps3");

  private appareil: AppareilHid | null = null;
  private decodeur: DecodeurPs3 | null = null;
  private connecte_ = false;
  /** La dernière erreur d'ouverture ; vide si tout va bien. */
  erreur = "";
  private readonly abonnes = new Set<(connecte: boolean) => void>();
  private cible: CiblePlatine | null = null;

  private readonly lireRapport = (e: Event) => this.recevoir(e as RapportHid);

  private readonly calibrationLue: () => CalibrationPs3;
  /** La calibration du décodeur en cours. */
  private calibrationDecodeur: CalibrationPs3 | null = null;
  private readonly ecouteurs = new Set<(data: Uint8Array, tUs: number) => void>();

  /** La calibration guidée, si la platine a un calibreur. */
  readonly calibration?: Calibrable<CalibrationPs3>;

  /**
   * `creerDecodeur` : un décodeur neuf, à chaque ouverture et à chaque nouvelle calibration ;
   * `calibration` : celle des Réglages, relue à chaque rapport ; `creerCalibreur` : la capacité
   * calibration.
   */
  constructor(
    private readonly creerDecodeur: (calibration: CalibrationPs3) => DecodeurPs3,
    options: { calibration?: () => CalibrationPs3; creerCalibreur?: () => CalibreurPs3 } = {},
  ) {
    this.calibrationLue = options.calibration ?? (() => CALIBRATION_PS3_PAR_DEFAUT);
    if (options.creerCalibreur) {
      this.calibration = calibrablePs3((ecouteur) => {
        this.ecouteurs.add(ecouteur);
        return () => void this.ecouteurs.delete(ecouteur);
      }, options.creerCalibreur);
    }
  }

  /** La platine est allumée, et son dongle ouvert. */
  get connecte(): boolean {
    return this.connecte_;
  }

  /** Le dongle est ouvert, platine allumée ou non. */
  get ouvert(): boolean {
    return this.appareil !== null;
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

  /** Ouvre le dongle ; renvoie `true` s'il s'ouvre, que la platine soit allumée ou non. */
  async ouvrir(appareil: AppareilHid): Promise<boolean> {
    this.fermer();
    try {
      if (!appareil.opened) {
        await appareil.open();
      }
    } catch (e) {
      const detail = e instanceof Error ? e.message : String(e);
      this.erreur = texteErreur(new ErreurJoueur("erreurs.ps3.ouverture", { detail }));
      this.changerConnexion(false);
      return false;
    }
    this.erreur = "";
    // Le premier rapport dit si la platine est allumée.
    this.nouveauDecodeur();
    this.appareil = appareil;
    appareil.addEventListener("inputreport", this.lireRapport);
    return true;
  }

  /** Le dongle est parti (`disconnect`). */
  deconnecter(): void {
    this.fermer();
    this.changerConnexion(false);
  }

  /** Un décodeur neuf, avec la calibration des Réglages. */
  private nouveauDecodeur(): DecodeurPs3 {
    this.decodeur?.liberer();
    this.calibrationDecodeur = this.calibrationLue();
    this.decodeur = this.creerDecodeur(this.calibrationDecodeur);
    return this.decodeur;
  }

  private fermer(): void {
    this.appareil?.removeEventListener("inputreport", this.lireRapport);
    this.appareil = null;
    this.decodeur?.liberer();
    this.decodeur = null;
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

  private recevoir(e: RapportHid): void {
    let decodeur = this.decodeur;
    if (decodeur === null) {
      return;
    }
    const data = new Uint8Array(e.data.buffer, e.data.byteOffset, e.data.byteLength);
    const tUs = Math.round(e.timeStamp * 1000);
    for (const ecouteur of this.ecouteurs) {
      ecouteur(data, tUs);
    }
    if (this.calibrationLue() !== this.calibrationDecodeur) {
      decodeur = this.nouveauDecodeur();
    }
    const etat = decodeur.pousser(data, tUs);
    // La connexion d'abord : le registre branche la cible qui reçoit ce premier état.
    this.changerConnexion(decodeur.allumee);
    if (etat !== null) {
      this.cible?.input(etat);
    }
  }
}
