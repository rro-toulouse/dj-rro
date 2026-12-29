// Les réglages du joueur (PRD M16, ticket 4 ; ADR 0017 amendé) : offsets de latence, mapping du
// clavier, volume général, Input Device choisi (PRD M15, ticket 0), manettes déclarées platines Xbox 360
// (ticket 1), platine PS3 déjà utilisée (ADR 0018), calibration de chaque type de platine (ticket 4), langue de l'interface (PRD M18), dernière
// Difficulté choisie et netteté du Highway (ADR 0022). Chacun est une valeur du magasin `reglages` d'IndexedDB (#287), lue
// avec sa valeur par défaut : un réglage ajouté plus tard (calibration des platines en M15, langue en
// M18) n'y demande pas de migration.
//
// Une valeur gardée illisible rend sa valeur par défaut. Sans IndexedDB (navigation privée, accès
// refusé), les réglages vivent en mémoire, le temps de la page.

import { netteteLue, type ReglageNettete } from "../art/nettete";
import { LANGUE_PAR_DEFAUT, langueLue, type ReglageLangue } from "../i18n/langues";
import { OFFSETS_NULS, offsetsLus, type OffsetsUs } from "../calibration/offsets";
import { DIFFICULTE_PAR_DEFAUT, difficulteLue } from "../jeu/difficulte";
import { MAPPING_PAR_DEFAUT, type Mapping, mappingLu } from "../jeu/mapping";
import { calibrationPs3Lue } from "../jeu/ps3/calibration";
import { CALIBRATION_PS3_PAR_DEFAUT, type CalibrationPs3 } from "../jeu/ps3/decodeur";
import { calibrationWiiLue } from "../jeu/wii/calibration";
import { CALIBRATION_WII_PAR_DEFAUT, type CalibrationWii } from "../jeu/wii/decodeur";
import { CALIBRATION_XBOX_PAR_DEFAUT, type CalibrationXbox, calibrationXboxLue } from "../jeu/xbox";
import { type OptionsOuverture, Stockage } from "../sauvegarde/stockage";

/** Ce que les réglages demandent au stockage du joueur : la façade `Stockage` de #287 en a la forme. */
export interface MagasinReglages {
  /** La valeur d'un réglage, ou `parDefaut` s'il n'a jamais été écrit. */
  reglage<T>(nom: string, parDefaut: T): Promise<T>;
  ecrireReglage<T>(nom: string, valeur: T): Promise<void>;
}

/** Le nom de chaque réglage dans le magasin. */
export const REGLAGES = {
  offsets: "offsets",
  clavier: "clavier",
  volume: "volume",
  inputDevice: "inputDevice",
  platinesXbox: "platinesXbox",
  platinePs3Connue: "platinePs3Connue",
  calibrations: "calibrations",
  langue: "langue",
  difficulte: "difficulte",
  nettete: "nettete",
} as const;

/** La calibration de chaque type de platine, une seule platine par type en v1 ; un type absent garde
 * sa valeur par défaut. */
export interface Calibrations {
  wii?: CalibrationWii;
  xbox?: CalibrationXbox;
  ps3?: CalibrationPs3;
}

export type TypeCalibrable = keyof Calibrations;

/** La relecture de la calibration de chaque type. */
const CALIBRATIONS_LUES: { [T in TypeCalibrable]: (brut: unknown) => Calibrations[T] | null } = {
  wii: calibrationWiiLue,
  xbox: calibrationXboxLue,
  ps3: calibrationPs3Lue,
};

/** Les calibrations gardées, relues : chaque type à part, une illisible est oubliée. */
export function calibrationsLues(brut: unknown): Calibrations {
  const lues: Calibrations = {};
  if (typeof brut !== "object" || brut === null || Array.isArray(brut)) {
    return lues;
  }
  const gardees = brut as Record<string, unknown>;
  const wii = calibrationWiiLue(gardees.wii);
  const xbox = calibrationXboxLue(gardees.xbox);
  const ps3 = calibrationPs3Lue(gardees.ps3);
  if (wii) {
    lues.wii = wii;
  }
  if (xbox) {
    lues.xbox = xbox;
  }
  if (ps3) {
    lues.ps3 = ps3;
  }
  return lues;
}

/** Le volume général par défaut, en %. */
export const VOLUME_PAR_DEFAUT = 100;

/** Le volume gardé, relu : un nombre ramené dans [0 ; 100] et arrondi au %, sinon le volume par
 * défaut. */
export function volumeLu(brut: unknown): number {
  if (typeof brut !== "number" || !Number.isFinite(brut)) {
    return VOLUME_PAR_DEFAUT;
  }
  return Math.min(100, Math.max(0, Math.round(brut)));
}

/** Le gain du GainNode placé après l'AudioWorklet, pour un volume en %. Linéaire en amplitude. */
export function gainDuVolume(volume: number): number {
  return volume / 100;
}

/** L'id de l'Input Device choisi, relu : une chaîne non vide, sinon `null` (automatique). */
export function inputDeviceLu(brut: unknown): string | null {
  return typeof brut === "string" && brut !== "" ? brut : null;
}

/** La manette déclarée platine Xbox 360, relue : son index (`Gamepad.index`), ou `null`. Le réglage
 * garde une liste, d'avant l'ADR 0021 (amendement du 2026-12-29) : s'il en reste plusieurs, celle choisie
 * comme Input Device l'emporte, sinon la première. */
export function platineXboxLue(brut: unknown, inputDevice: string | null): number | null {
  if (!Array.isArray(brut)) {
    return null;
  }
  const index = brut.filter((i): i is number => Number.isInteger(i) && i >= 0).sort((a, b) => a - b);
  return index.find((i) => inputDevice === `xbox:${i}`) ?? index[0] ?? null;
}

/** Le choix de la netteté, relu : un niveau inconnu donne « auto ». */
export function reglageNetteteLu(brut: unknown): ReglageNettete {
  return netteteLue(brut) ?? "auto";
}

type Lus = [
  OffsetsUs,
  Mapping,
  number,
  string | null,
  number | null,
  boolean,
  Calibrations,
  ReglageLangue,
  number,
  ReglageNettete,
];

/** Les réglages de `magasin`, chacun relu ou à sa valeur par défaut. */
async function lireReglages(magasin: MagasinReglages): Promise<Lus> {
  const [offsets, mapping, volume, inputDevice, platinesXbox, platinePs3Connue, calibrations, langue, difficulte, nettete] = await Promise.all([
    magasin.reglage<unknown>(REGLAGES.offsets, undefined),
    magasin.reglage<unknown>(REGLAGES.clavier, undefined),
    magasin.reglage<unknown>(REGLAGES.volume, undefined),
    magasin.reglage<unknown>(REGLAGES.inputDevice, undefined),
    magasin.reglage<unknown>(REGLAGES.platinesXbox, undefined),
    magasin.reglage<unknown>(REGLAGES.platinePs3Connue, undefined),
    magasin.reglage<unknown>(REGLAGES.calibrations, undefined),
    magasin.reglage<unknown>(REGLAGES.langue, undefined),
    magasin.reglage<unknown>(REGLAGES.difficulte, undefined),
    magasin.reglage<unknown>(REGLAGES.nettete, undefined),
  ]);
  return [
    offsetsLus(offsets),
    mappingLu(mapping),
    volumeLu(volume),
    inputDeviceLu(inputDevice),
    platineXboxLue(platinesXbox, inputDeviceLu(inputDevice)),
    platinePs3Connue === true,
    calibrationsLues(calibrations),
    langueLue(langue),
    difficulteLue(difficulte),
    reglageNetteteLu(nettete),
  ];
}

export class ReglagesJoueur {
  private readonly abonnes = new Set<() => void>();

  private constructor(
    private readonly magasin: (MagasinReglages & { fermer?(): void }) | null,
    private offsets_: OffsetsUs,
    private mapping_: Mapping,
    private volume_: number,
    private inputDevice_: string | null,
    private platineXbox_: number | null,
    private platinePs3Connue_: boolean,
    private calibrations_: Calibrations,
    private langue_: ReglageLangue,
    private difficulte_: number,
    private nettete_: ReglageNettete,
  ) {}

  /** Lit les réglages de `magasin` ; `null` : réglages en mémoire. */
  static async charger(magasin: (MagasinReglages & { fermer?(): void }) | null): Promise<ReglagesJoueur> {
    if (magasin === null) {
      return new ReglagesJoueur(null, { ...OFFSETS_NULS }, MAPPING_PAR_DEFAUT, VOLUME_PAR_DEFAUT, null, null, false, {}, LANGUE_PAR_DEFAUT, DIFFICULTE_PAR_DEFAUT, "auto");
    }
    return new ReglagesJoueur(magasin, ...(await lireReglages(magasin)));
  }

  /** Relit le magasin, que l'import d'une sauvegarde vient de réécrire, et prévient les abonnés. */
  async recharger(): Promise<void> {
    if (this.magasin) {
      [this.offsets_, this.mapping_, this.volume_, this.inputDevice_, this.platineXbox_, this.platinePs3Connue_, this.calibrations_, this.langue_, this.difficulte_, this.nettete_] =
        await lireReglages(this.magasin);
    }
    this.prevenir();
  }

  /** Ferme le magasin ; les réglages restent lisibles en mémoire. */
  fermer(): void {
    this.magasin?.fermer?.();
  }

  /** `false` : les réglages ne survivront pas à la page. */
  get persistants(): boolean {
    return this.magasin !== null;
  }

  get offsets(): OffsetsUs {
    return this.offsets_;
  }

  get mapping(): Mapping {
    return this.mapping_;
  }

  /** Le volume général, de 0 à 100 %. */
  get volume(): number {
    return this.volume_;
  }

  /** L'id de l'Input Device choisi ; `null` : automatique (une platine branchée, sinon le clavier). */
  get inputDevice(): string | null {
    return this.inputDevice_;
  }

  /** La manette déclarée platine Xbox 360, par son index ; `null` : aucune. L'API Gamepad ne distingue
   * pas la platine d'une manette. */
  get platineXbox(): number | null {
    return this.platineXbox_;
  }

  /** Le joueur a déjà choisi une platine PS3 : Chrome oublie son dongle dès qu'il est débranché, et
   * les Réglages proposent alors de la reconnecter. */
  get platinePs3Connue(): boolean {
    return this.platinePs3Connue_;
  }

  /** Les calibrations gardées, par type de platine. */
  get calibrations(): Readonly<Calibrations> {
    return this.calibrations_;
  }

  /** La calibration de la platine Xbox 360, ou sa valeur par défaut. Le même objet tant qu'elle ne
   * change pas. */
  get calibrationXbox(): CalibrationXbox {
    return this.calibrations_.xbox ?? CALIBRATION_XBOX_PAR_DEFAUT;
  }

  /** La calibration de la platine Wii, ou sa valeur par défaut. Le même objet tant qu'elle ne change
   * pas. */
  get calibrationWii(): CalibrationWii {
    return this.calibrations_.wii ?? CALIBRATION_WII_PAR_DEFAUT;
  }

  /** La calibration de la platine PS3, ou sa valeur par défaut. Le même objet tant qu'elle ne change
   * pas. */
  get calibrationPs3(): CalibrationPs3 {
    return this.calibrations_.ps3 ?? CALIBRATION_PS3_PAR_DEFAUT;
  }

  /** La langue de l'interface : « auto » suit le navigateur. */
  get langue(): ReglageLangue {
    return this.langue_;
  }

  /** La dernière Difficulté choisie, de 1 (Beginner) à 5 (Expert). */
  get difficulte(): number {
    return this.difficulte_;
  }

  /** La netteté du Highway pendant une Partie : « auto » suit la machine. */
  get nettete(): ReglageNettete {
    return this.nettete_;
  }

  /** Appelle `abonne` après chaque changement ; renvoie de quoi se désabonner. */
  abonner(abonne: () => void): () => void {
    this.abonnes.add(abonne);
    return () => void this.abonnes.delete(abonne);
  }

  /** Change les offsets, tout de suite en mémoire ; la promesse suit l'écriture dans le magasin. */
  changerOffsets(offsets: OffsetsUs): Promise<void> {
    this.offsets_ = { audioUs: offsets.audioUs, videoUs: offsets.videoUs };
    return this.garder(REGLAGES.offsets, this.offsets_);
  }

  changerMapping(mapping: Mapping): Promise<void> {
    this.mapping_ = { ...mapping };
    return this.garder(REGLAGES.clavier, this.mapping_);
  }

  changerVolume(volume: number): Promise<void> {
    this.volume_ = volumeLu(volume);
    return this.garder(REGLAGES.volume, this.volume_);
  }

  changerInputDevice(id: string | null): Promise<void> {
    this.inputDevice_ = inputDeviceLu(id);
    return this.garder(REGLAGES.inputDevice, this.inputDevice_);
  }

  changerPlatineXbox(index: number | null): Promise<void> {
    this.platineXbox_ = index;
    return this.garder(REGLAGES.platinesXbox, index === null ? [] : [index]);
  }

  /** Retient que le joueur a une platine PS3. */
  async retenirPlatinePs3(): Promise<void> {
    if (!this.platinePs3Connue_) {
      this.platinePs3Connue_ = true;
      await this.garder(REGLAGES.platinePs3Connue, true);
    }
  }

  /** Change la langue, relue : une langue inconnue donne « auto ». */
  changerLangue(langue: unknown): Promise<void> {
    this.langue_ = langueLue(langue);
    return this.garder(REGLAGES.langue, this.langue_);
  }

  changerDifficulte(code: number): Promise<void> {
    this.difficulte_ = difficulteLue(code);
    return this.garder(REGLAGES.difficulte, this.difficulte_);
  }

  /** Change la netteté, relue : un niveau inconnu donne « auto ». */
  changerNettete(nettete: unknown): Promise<void> {
    this.nettete_ = reglageNetteteLu(nettete);
    return this.garder(REGLAGES.nettete, this.nettete_);
  }

  /** Change la calibration d'un type de platine, relue : une calibration illisible est refusée. */
  changerCalibration(type: TypeCalibrable, calibration: unknown): Promise<void> {
    const lue = CALIBRATIONS_LUES[type](calibration);
    if (lue === null) {
      return Promise.reject(new Error(`unreadable ${type} calibration`));
    }
    this.calibrations_ = { ...this.calibrations_, [type]: lue };
    return this.garder(REGLAGES.calibrations, this.calibrations_);
  }

  private prevenir(): void {
    for (const abonne of this.abonnes) {
      abonne();
    }
  }

  private async garder<T>(nom: string, valeur: T): Promise<void> {
    this.prevenir();
    await this.magasin?.ecrireReglage(nom, valeur);
  }
}

/** Ouvre le stockage du joueur et y lit les réglages ; s'il ne s'ouvre pas, des réglages en mémoire. */
export async function ouvrirReglages(options: OptionsOuverture = {}): Promise<ReglagesJoueur> {
  let stockage: Stockage | null = null;
  try {
    stockage = await Stockage.ouvrir(options);
  } catch (e) {
    console.warn("réglages en mémoire : IndexedDB ne s'ouvre pas", e);
  }
  return ReglagesJoueur.charger(stockage);
}
