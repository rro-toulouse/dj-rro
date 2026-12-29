// La calibration de la platine PS3 (ADR 0018). Le calibreur de Rust (ps3/calibrator.rs), par les
// exports `rro_ps3_calibrator_*` de rro_web.wasm, lit les rapports et les mesure ; le TS en tire la
// calibration, étape par étape :
// - repos : la zone morte du plateau ;
// - Crossfader : ses bornes, sur une course complète ;
// - 5 tours dans chaque sens : une échelle par sens, car les captures diffèrent de 20 %.

import { message, type Message } from "../../i18n/message";
import type { Calibrable, EtapeCalibration, MesureCalibration } from "../input-devices";
import { type CalibrationPs3, TAILLE_RAPPORT } from "./decodeur";

/** Exports `rro_ps3_calibrator_*` de rro_web.wasm. Les pointeurs sont des octets dans `memory`. */
interface ExportsCalibreur {
  memory: WebAssembly.Memory;
  rro_ps3_calibrator_new(): number;
  rro_ps3_calibrator_free(calibreur: number): void;
  rro_ps3_calibrator_start(calibreur: number, zoneMorte: number): void;
  rro_ps3_calibrator_report(calibreur: number): number;
  rro_ps3_calibrator_push(calibreur: number, tUs: number): void;
  rro_ps3_calibrator_measure(calibreur: number): number;
}

/** Ce qu'une étape a vu (`Ps3Measure`). */
interface Mesure {
  /** Rapports lus d'une platine allumée. */
  rapports: number;
  /** Plus grande vitesse du plateau, en unités. */
  pic: number;
  /** Positions extrêmes du Crossfader, de 0 à 1023. */
  min: number;
  max: number;
  /** Vitesse cumulée sur le temps, en unités·s, + = sens horaire. */
  cumul: number;
}

/** Le `Ps3Calibrator` de Rust, dans une instance de rro_web.wasm à part. */
export class CalibreurPs3 {
  private constructor(
    private readonly ex: ExportsCalibreur,
    private handle: number,
  ) {}

  static creer(module: WebAssembly.Module): CalibreurPs3 {
    const ex = new WebAssembly.Instance(module, {}).exports as unknown as ExportsCalibreur;
    return new CalibreurPs3(ex, ex.rro_ps3_calibrator_new());
  }

  /** Commence une étape, avec la zone morte déjà mesurée. */
  commencer(zoneMorte: number): void {
    this.ex.rro_ps3_calibrator_start(this.handle, zoneMorte);
  }

  /** Mesure le rapport `data`, reçu à `tUs` (µs, monotone). */
  pousser(data: Uint8Array, tUs: number): void {
    if (data.length === TAILLE_RAPPORT) {
      new Uint8Array(this.ex.memory.buffer, this.ex.rro_ps3_calibrator_report(this.handle), TAILLE_RAPPORT).set(data);
      this.ex.rro_ps3_calibrator_push(this.handle, tUs);
    }
  }

  mesure(): Mesure {
    // Ps3Measure : reports, platter_peak, crossfader_min, crossfader_max u32, platter_unit_seconds f32.
    const p = this.ex.rro_ps3_calibrator_measure(this.handle);
    const vue = new DataView(this.ex.memory.buffer, p, 20);
    return {
      rapports: vue.getUint32(0, true),
      pic: vue.getUint32(4, true),
      min: vue.getUint32(8, true),
      max: vue.getUint32(12, true),
      cumul: vue.getFloat32(16, true),
    };
  }

  liberer(): void {
    if (this.handle !== 0) {
      this.ex.rro_ps3_calibrator_free(this.handle);
      this.handle = 0;
    }
  }
}

const entier = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;

const echelle = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v > 0;

/** Une calibration PS3 gardée, relue ; `null` si elle n'en est pas une. */
export function calibrationPs3Lue(brut: unknown): CalibrationPs3 | null {
  if (typeof brut !== "object" || brut === null) {
    return null;
  }
  const { facteurHoraire, facteurAntihoraire, crossfaderMin, crossfaderMax, zoneMorte } = brut as Record<string, unknown>;
  if (
    !echelle(facteurHoraire) ||
    !echelle(facteurAntihoraire) ||
    !entier(crossfaderMin, 0, 1023) ||
    !entier(crossfaderMax, 0, 1023) ||
    crossfaderMin >= crossfaderMax ||
    !entier(zoneMorte, 0, 255)
  ) {
    return null;
  }
  return { facteurHoraire, facteurAntihoraire, crossfaderMin, crossfaderMax, zoneMorte };
}

const FACTEUR: Intl.NumberFormatOptions = { minimumFractionDigits: 4, maximumFractionDigits: 4 };

/** Une calibration PS3, en une ligne. */
export function decrireCalibrationPs3(c: CalibrationPs3): Message {
  return message("platines.decrire.ps3", {
    horaire: { nombre: c.facteurHoraire, format: FACTEUR },
    antihoraire: { nombre: c.facteurAntihoraire, format: FACTEUR },
    min: String(c.crossfaderMin),
    max: String(c.crossfaderMax),
    zone: String(c.zoneMorte),
  });
}

/** Le nombre de tours guidés, dans chaque sens. */
const TOURS = 5;

const ETAPES_PS3: readonly EtapeCalibration[] = [
  { id: "repos", titre: message("platines.repos.titre"), consigne: message("platines.repos.consigne") },
  { id: "crossfader", titre: message("platines.crossfader.titre"), consigne: message("platines.crossfader.consigne") },
  {
    id: "horaire",
    titre: message("platines.tours.titreHoraire", { n: TOURS }),
    consigne: message("platines.tours.consigne", { n: TOURS }),
  },
  {
    id: "antihoraire",
    titre: message("platines.tours.titreAntihoraire", { n: TOURS }),
    consigne: message("platines.tours.consigneAntihoraire", { n: TOURS }),
  },
];

/** Plus que ces unités au repos, quelqu'un touche le plateau : un demi-tour par seconde en fait 5. */
const ZONE_MORTE_MAX = 3;
/** Moins que cette course, le Crossfader n'est pas allé d'un bout à l'autre. */
const COURSE_CROSSFADER_MIN = 512;
/** Le bruit du Crossfader contre une butée : les bornes sont en deçà, pour que la butée donne ±1. */
const BRUIT_CROSSFADER = 12;
/** Moins que ces unités·s cumulées, le plateau n'a pas tourné (5 tours en font environ 50). */
const PLATEAU_MIN = 10;

/** Ce que la mesure demande à la platine : ses rapports bruts, tant qu'elle les écoute. */
export type EcouteRapports = (ecouteur: (data: Uint8Array, tUs: number) => void) => () => void;

/** La capacité calibration de la platine PS3. */
export function calibrablePs3(ecouter: EcouteRapports, creerCalibreur: () => CalibreurPs3): Calibrable<CalibrationPs3> {
  return {
    etapes: ETAPES_PS3,
    mesurer: () => new MesurePs3(ecouter, creerCalibreur()),
    decrire: decrireCalibrationPs3,
  };
}

class MesurePs3 implements MesureCalibration<CalibrationPs3> {
  private etape = "";
  private desabonner: (() => void) | null;
  private readonly calibration: Partial<CalibrationPs3> = {};

  constructor(
    ecouter: EcouteRapports,
    private readonly calibreur: CalibreurPs3,
  ) {
    this.desabonner = ecouter((data, tUs) => {
      if (this.etape !== "") {
        calibreur.pousser(data, tUs);
      }
    });
  }

  commencer(id: string): void {
    this.etape = id;
    this.calibreur.commencer(this.calibration.zoneMorte ?? 0);
  }

  apercu(): Message {
    const m = this.calibreur.mesure();
    if (m.rapports === 0) {
      return message("platines.apercu.attente");
    }
    switch (this.etape) {
      case "repos":
        return message("platines.apercu.repos", { ecart: String(m.pic) });
      case "crossfader":
        return message("platines.apercu.crossfader", { min: String(m.min), max: String(m.max) });
      default:
        return message("platines.apercu.unites", { n: String(Math.round(Math.abs(m.cumul))) });
    }
  }

  finir(): Message | null {
    const etape = this.etape;
    this.etape = "";
    const m = this.calibreur.mesure();
    if (m.rapports === 0) {
      return message("platines.erreur.muette");
    }
    switch (etape) {
      case "repos":
        if (m.pic > ZONE_MORTE_MAX) {
          return message("platines.erreur.plateauBouge");
        }
        this.calibration.zoneMorte = m.pic;
        return null;
      case "crossfader":
        if (m.max - m.min < COURSE_CROSSFADER_MIN) {
          return message("platines.erreur.course");
        }
        this.calibration.crossfaderMin = m.min + BRUIT_CROSSFADER;
        this.calibration.crossfaderMax = m.max - BRUIT_CROSSFADER;
        return null;
      default:
        return this.finirTours(etape === "horaire", m.cumul);
    }
  }

  private finirTours(horaire: boolean, cumul: number): Message | null {
    if (Math.abs(cumul) < PLATEAU_MIN) {
      return message(horaire ? "platines.erreur.pasTourne" : "platines.erreur.pasTourneAntihoraire", { n: TOURS });
    }
    if (cumul > 0 !== horaire) {
      return message("platines.erreur.autreSens");
    }
    this.calibration[horaire ? "facteurHoraire" : "facteurAntihoraire"] = TOURS / Math.abs(cumul);
    return null;
  }

  resultat(): CalibrationPs3 {
    const c = calibrationPs3Lue(this.calibration);
    if (c === null) {
      throw new Error("incomplete PS3 turntable calibration");
    }
    return c;
  }

  arreter(): void {
    this.etape = "";
    this.desabonner?.();
    this.desabonner = null;
    this.calibreur.liberer();
  }
}
