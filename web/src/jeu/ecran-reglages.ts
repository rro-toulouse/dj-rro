// L'écran des réglages (PRD M16, ticket 4) : offsets (avec le lien vers la calibration), Input
// Device actif (section « Commandes », PRD M15, ticket 0, et son écran de calibration guidé, ticket 4), mapping du clavier, volume général, espace occupé, état de la persistance, et l'export et l'import de la
// sauvegarde (ticket 6). La vue est calculée ici, en messages des catalogues `reglages` et `platines`
// (PRD M18) ; l'interface Svelte (ui/Reglages.svelte) l'affiche et renvoie les actions.

import type { Nettete, ReglageNettete } from "../art/nettete";
import { offsets } from "../calibration/ecran";
import { VERSION } from "../distribution/version";
import type { ReglageLangue } from "../i18n/langues";
import { message, type Message } from "../i18n/message";
import { EcranCalibration, type VueCalibration } from "./ecran-calibration";
import { type FicheAppareil, fichesAppareils } from "./fiches-appareils";
import type { FluxSauvegarde, VueSauvegarde } from "./flux-sauvegarde";
import type { InputDevice, InputDevices } from "./input-devices";
import { decrireCalibrationPs3 } from "./ps3/calibration";
import { decrireCalibrationWii } from "./wii/calibration";
import { decrireCalibrationXbox, type ManetteConnectee } from "./xbox";
import type { ReglagesJoueur, TypeCalibrable } from "../reglages/reglages";
import {
  type Action,
  ACTIONS,
  CaptureTouche,
  type Disposition,
  libelle,
  NOMS_ACTIONS,
  type ToucheCapturee,
} from "./mapping";

/** Ce que `navigator.storage` dit du stockage ; `null` : inconnu. */
export interface EtatStockage {
  /** Octets occupés et quota, par `navigator.storage.estimate()`. */
  utilise: number | null;
  quota: number | null;
  /** `navigator.storage.persisted()` : le navigateur n'effacera pas les données sous pression. */
  persistant: boolean | null;
}

export const STOCKAGE_INCONNU: EtatStockage = Object.freeze({ utilise: null, quota: null, persistant: null });

/** Lit l'état du stockage du navigateur ; inconnu sans `navigator.storage`. */
export async function etatDuStockage(): Promise<EtatStockage> {
  const stockage = globalThis.navigator?.storage as StorageManager | undefined;
  if (!stockage) {
    return STOCKAGE_INCONNU;
  }
  const [estimation, persistant] = await Promise.all([
    stockage.estimate().catch(() => null),
    stockage.persisted().catch(() => null),
  ]);
  return { utilise: estimation?.usage ?? null, quota: estimation?.quota ?? null, persistant };
}

export interface VueToucheReglage {
  action: Action;
  nom: Message;
  /** Le libellé de la touche ; pendant la capture, l'écran dit plutôt quoi faire. */
  touche: string;
  enCapture: boolean;
}

export interface OptionInputDevice {
  /** L'id de l'Input Device ; vide : automatique. */
  valeur: string;
  nom: Message;
}

/** Une manette de l'API Gamepad, que le joueur peut déclarer platine Xbox 360. */
export interface VueManette {
  index: number;
  nom: Message;
  platine: boolean;
}

/** La découverte des platines Xbox 360 (`DecouverteXbox`), vue des Réglages. */
export interface ManettesDeclarables {
  manettes(): readonly ManetteConnectee[];
  declarer(indices: readonly number[]): void;
}

/** Les platines de la section « Commandes » : le choix de l'Input Device actif. */
export interface VuePlatines {
  /** La valeur de l'option choisie. */
  choix: string;
  options: OptionInputDevice[];
  /** Le nom de l'Input Device actif. */
  actif: Message;
  /** Les manettes connectées : l'API Gamepad ne distingue pas la platine Xbox 360 d'une manette. */
  manettes: VueManette[];
  /** Où en est la platine Wii (`null` avant tout choix) ; `null` sans WebHID : pas de bouton pour
   * la choisir (PRD M15, ticket 3). */
  wii: { etat: Message | null } | null;
  /** Où en est la platine PS3, et si le bouton propose de la reconnecter plutôt que de la choisir ;
   * `null` sans WebHID (ADR 0018). */
  ps3: { etat: Message | null; reconnecter: boolean } | null;
  /** Le nom de l'Input Device actif et sa calibration gardée, en une ligne ; `null` s'il ne se calibre pas. */
  calibration: { appareil: Message; etat: Message } | null;
}

/** La découverte de la platine Wii par WebHID, vue des Réglages (`SourceWii`). */
export interface ChoixPlatineWii {
  readonly etat: Message | null;
  /** Le sélecteur de WebHID ; à appeler dans le geste du joueur. */
  choisir(): Promise<boolean>;
}

/** La découverte de la platine PS3 par WebHID, vue des Réglages (`SourcePs3`). */
export interface ChoixPlatinePs3 {
  readonly etat: Message | null;
  /** Le dongle est ouvert, platine allumée ou non. */
  readonly ouvert: boolean;
  /** Le sélecteur de WebHID ; à appeler dans le geste du joueur. */
  choisir(): Promise<boolean>;
}

export const NOM_AUTOMATIQUE = message("reglages.platines.automatique");

export interface VueReglages {
  offsets: Message;
  /** `null` sans registre des Input Devices. */
  platines: VuePlatines | null;
  /** Une fiche par Input Device (ADR 0021) ; `null` sans registre. */
  appareils: FicheAppareil[] | null;
  touches: VueToucheReglage[];
  /** De 0 à 100 %. */
  volume: number;
  /** Le réglage de la langue de l'interface (PRD M18). */
  langue: ReglageLangue;
  /** Le choix de la netteté, et le niveau qu'Auto utilise en ce moment. */
  nettete: { choix: ReglageNettete; auto: Nettete };
  espace: Message;
  /** Le risque de perdre les données, `null` sans risque connu. */
  alerte: Message | null;
  /** L'export et l'import de la sauvegarde ; `null` sans stockage gardé. */
  sauvegarde: VueSauvegarde | null;
  /** Le tag Git du build. */
  version: string;
  /** L'écran guidé de la calibration des platines, `null` s'il est fermé. */
  calibration: VueCalibration | null;
}

const TYPES_CALIBRABLES: readonly string[] = ["xbox", "wii", "ps3"] satisfies TypeCalibrable[];

/** Le type de l'Input Device, s'il se calibre et que les Réglages gardent sa calibration. */
function typeCalibrable(appareil: InputDevice): TypeCalibrable | null {
  return appareil.calibration && TYPES_CALIBRABLES.includes(appareil.type) ? (appareil.type as TypeCalibrable) : null;
}

/** Ce que la découverte Xbox attend : la manette déclarée, seule, ou aucune. */
export const manettesXbox = (index: number | null): number[] => (index === null ? [] : [index]);

const PAS_CALIBREE = message("reglages.platines.pasCalibree");

const UNITES = ["reglages.unite.o", "reglages.unite.ko", "reglages.unite.Mo", "reglages.unite.Go", "reglages.unite.To"] as const;

const DIXIEME: Intl.NumberFormatOptions = { maximumFractionDigits: 1 };

/** « 1,2 Mo » : des octets, en multiples de 1 000, au dixième. */
export function octetsLisibles(octets: number): Message {
  let valeur = octets;
  let i = 0;
  while (valeur >= 1_000 && i < UNITES.length - 1) {
    valeur /= 1_000;
    i++;
  }
  return message(UNITES[i], { n: { nombre: valeur, format: DIXIEME } });
}

export class EcranReglages {
  private readonly capture: CaptureTouche;
  private calibration: EcranCalibration | null = null;

  constructor(
    private readonly reglages: ReglagesJoueur,
    private disposition: Disposition | null,
    private stockage: EtatStockage,
    private readonly sauvegarde: FluxSauvegarde | null = null,
    private readonly appareils: InputDevices | null = null,
    private readonly xbox: ManettesDeclarables | null = null,
    private readonly wii: ChoixPlatineWii | null = null,
    private readonly ps3: ChoixPlatinePs3 | null = null,
    private readonly netteteAuto: () => Nettete = () => "haute",
  ) {
    this.capture = new CaptureTouche(reglages.mapping);
  }

  /** Met à jour ce qui se lit après coup : la disposition du clavier et l'état du stockage. */
  maj(disposition: Disposition | null, stockage: EtatStockage): void {
    this.disposition = disposition;
    this.stockage = stockage;
  }

  /** La prochaine touche ira à `action`. */
  capturer(action: Action): void {
    this.capture.capturer(action);
  }

  /** Renvoie `true` si la touche a été prise par la capture (Échap l'annule) ; sinon, la touche
   * reste à l'écran (Échap le ferme). */
  keydown(e: ToucheCapturee): boolean {
    if (this.calibration !== null) {
      if (e.code === "Escape") {
        this.fermerCalibration();
        return true;
      }
      return false;
    }
    const prise = this.capture.keydown(e);
    if (prise) {
      this.garderMapping();
    }
    return prise;
  }

  parDefaut(): void {
    this.capture.parDefaut();
    this.garderMapping();
  }

  changerVolume(volume: number): void {
    this.reglages.changerVolume(volume).catch(signaler);
  }

  /** « auto », ou une langue ; une valeur inconnue donne « auto ». */
  changerLangue(langue: string): void {
    this.reglages.changerLangue(langue).catch(signaler);
  }

  /** « auto », ou un niveau ; une valeur inconnue donne « auto ». */
  changerNettete(nettete: string): void {
    this.reglages.changerNettete(nettete).catch(signaler);
  }

  /** L'Input Device à rendre actif, par son id ; vide : automatique. */
  choisirInputDevice(valeur: string): void {
    const id = valeur === "" ? null : valeur;
    this.appareils?.choisir(id);
    this.reglages.changerInputDevice(id).catch(signaler);
  }

  /** Déclare (ou non) la manette `index` comme platine Xbox 360. Il n'y en a qu'une : une autre la
   * remplace, et le choix de l'Input Device la suit. */
  declarerPlatineXbox(index: number, platine: boolean): void {
    const avant = this.reglages.platineXbox;
    if (!platine && index !== avant) {
      return;
    }
    const apres = platine ? index : null;
    const choisie = avant !== null && this.reglages.inputDevice === `xbox:${avant}`;
    this.reglages.changerPlatineXbox(apres).catch(signaler);
    this.xbox?.declarer(manettesXbox(apres));
    if (choisie) {
      this.choisirInputDevice(apres === null ? "" : `xbox:${apres}`);
    }
  }

  /** Ouvre le sélecteur de WebHID pour la platine Wii. */
  choisirPlatineWii(): void {
    this.wii?.choisir().catch(signaler);
  }

  /** Ouvre le sélecteur de WebHID pour la platine PS3, et retient qu'elle a été choisie. */
  async choisirPlatinePs3(): Promise<void> {
    if (await this.ps3?.choisir()) {
      await this.reglages.retenirPlatinePs3();
    }
  }

  /** « Calibrer » : l'écran guidé, sur l'Input Device `id`, l'actif par défaut, s'il est connecté et se
   * calibre. L'actif ne change pas. */
  calibrer(id: string | undefined = this.appareils?.actif.id): void {
    const appareil = this.appareils?.appareils.find((a) => a.id === id);
    const type = appareil?.connecte ? typeCalibrable(appareil) : null;
    if (!appareil?.calibration || type === null) {
      return;
    }
    this.calibration?.annuler();
    this.calibration = new EcranCalibration(appareil.nom, appareil.calibration, (c) =>
      this.reglages.changerCalibration(type, c),
    );
  }

  commencerEtape(): void {
    this.calibration?.commencer();
  }

  /** La promesse suit l'écriture de la calibration, à la dernière étape. */
  validerEtape(): Promise<void> {
    return this.calibration?.valider() ?? Promise.resolve();
  }

  /** Ferme l'écran guidé ; avant la fin, rien n'est gardé. */
  fermerCalibration(): void {
    this.calibration?.annuler();
    this.calibration = null;
  }

  vue(): VueReglages {
    const { utilise, quota, persistant } = this.stockage;
    const { audioUs, videoUs } = this.reglages.offsets;
    const mapping = this.reglages.mapping;
    return {
      offsets: offsets({ audioUs, videoUs }),
      platines: this.vuePlatines(),
      appareils: this.vueAppareils(),
      touches: ACTIONS.map((action) => {
        const enCapture = this.capture.enCours === action;
        return {
          action,
          nom: message(NOMS_ACTIONS[action]),
          touche: libelle(mapping[action], this.disposition),
          enCapture,
        };
      }),
      volume: this.reglages.volume,
      langue: this.reglages.langue,
      nettete: { choix: this.reglages.nettete, auto: this.netteteAuto() },
      espace:
        utilise === null
          ? message("reglages.stockage.inconnu")
          : quota === null
            ? message("reglages.stockage.utilise", { utilise: octetsLisibles(utilise) })
            : message("reglages.stockage.utiliseSur", { utilise: octetsLisibles(utilise), quota: octetsLisibles(quota) }),
      alerte: !this.reglages.persistants
        ? message("reglages.stockage.indisponible")
        : persistant === false
          ? message("reglages.stockage.effacable")
          : null,
      sauvegarde: this.reglages.persistants && this.sauvegarde ? this.sauvegarde.vue() : null,
      version: VERSION,
      calibration: this.calibration?.vue() ?? null,
    };
  }

  private vueAppareils(): FicheAppareil[] | null {
    if (this.appareils === null) {
      return null;
    }
    return fichesAppareils({
      appareils: this.appareils.appareils,
      actif: this.appareils.actif,
      choix: this.reglages.inputDevice,
      calibrations: this.reglages.calibrations,
      manettes: this.vueManettes(),
      wii: this.wii && { etat: this.wii.etat },
      ps3: this.vuePs3(),
    });
  }

  private vueManettes(): VueManette[] {
    return (this.xbox?.manettes() ?? []).map((m) => ({
      index: m.index,
      nom: message("reglages.platines.manette", { n: m.index + 1, id: m.id }),
      platine: m.platine,
    }));
  }

  private vuePlatines(): VuePlatines | null {
    if (this.appareils === null) {
      return null;
    }
    const choix = this.reglages.inputDevice;
    const options: OptionInputDevice[] = [
      { valeur: "", nom: NOM_AUTOMATIQUE },
      ...this.appareils.appareils.map((a) => ({
        valeur: a.id,
        nom: a.connecte ? a.nom : message("reglages.platines.debranchee", { appareil: a.nom }),
      })),
    ];
    if (choix !== null && !options.some((o) => o.valeur === choix)) {
      options.push({ valeur: choix, nom: message("reglages.platines.absent", { appareil: choix }) });
    }
    const actif = this.appareils.actif;
    return {
      choix: choix ?? "",
      options,
      actif: actif.nom,
      manettes: this.vueManettes(),
      wii: this.wii ? { etat: this.wii.etat } : null,
      ps3: this.vuePs3(),
      calibration: this.calibrationGardee(actif),
    };
  }

  private vuePs3(): VuePlatines["ps3"] {
    if (this.ps3 === null) {
      return null;
    }
    const reconnecter = this.reglages.platinePs3Connue && !this.ps3.ouvert;
    return { etat: this.ps3.etat ?? (reconnecter ? message("platines.ps3.deconnectee") : null), reconnecter };
  }

  private calibrationGardee(appareil: InputDevice): VuePlatines["calibration"] {
    const { xbox, wii, ps3 } = this.reglages.calibrations;
    switch (typeCalibrable(appareil)) {
      case "xbox":
        return {
          appareil: appareil.nom,
          etat: message("reglages.platines.calibrationXbox", { calibration: xbox ? decrireCalibrationXbox(xbox) : PAS_CALIBREE }),
        };
      case "wii":
        return {
          appareil: appareil.nom,
          etat: message("reglages.platines.calibrationWii", { calibration: wii ? decrireCalibrationWii(wii) : PAS_CALIBREE }),
        };
      case "ps3":
        return {
          appareil: appareil.nom,
          etat: message("reglages.platines.calibrationPs3", { calibration: ps3 ? decrireCalibrationPs3(ps3) : PAS_CALIBREE }),
        };
      case null:
        return null;
    }
  }

  private garderMapping(): void {
    const nouveau = this.capture.mapping;
    if (ACTIONS.some((a) => nouveau[a] !== this.reglages.mapping[a])) {
      this.reglages.changerMapping(nouveau).catch(signaler);
    }
  }
}

/** Une écriture refusée par IndexedDB : le réglage reste en mémoire pour la page. */
function signaler(e: unknown): void {
  console.warn("réglage non gardé", e);
}
