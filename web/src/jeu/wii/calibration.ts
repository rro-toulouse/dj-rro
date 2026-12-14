// La calibration de la platine Wii (PRD M15, ticket 4) : les calculs sont ceux de Rust
// (wii/calibration.rs), par les exports `rro_wii_calibrator_*` de rro_web.wasm (#321), comme
// `rro-cli wii-calibrate`. Le TS ne fait que verser les rapports de chaque étape au calibreur :
// - Crossfader : ses bornes, sur une course complète ;
// - 5 tours : le côté monté (la platine qui a tourné) et les tours par tick.

import { message, type Message } from "../../i18n/message";
import type { Calibrable, EtapeCalibration, MesureCalibration } from "../input-devices";
import { type CalibrationWii, COTE_DROIT, COTE_GAUCHE } from "./decodeur";

/** Exports `rro_wii_calibrator_*` de rro_web.wasm. Les pointeurs sont des octets dans `memory`. */
interface ExportsCalibreur {
  memory: WebAssembly.Memory;
  rro_wii_calibrator_new(): number;
  rro_wii_calibrator_free(calibreur: number): void;
  rro_wii_calibrator_report(calibreur: number): number;
  rro_wii_calibrator_push(calibreur: number, longueur: number): number;
  rro_wii_calibrator_clear(calibreur: number): void;
  rro_wii_calibrator_side(calibreur: number): number;
  rro_wii_calibrator_crossfader_min(calibreur: number): number;
  rro_wii_calibrator_crossfader_max(calibreur: number): number;
  rro_wii_calibrator_turns_per_tick(calibreur: number, cote: number, tours: number): number;
}

/** `WII_REPORT_CAPACITY` : l'identifiant et les données d'un rapport. */
const CAPACITE_RAPPORT = 32;

/** Le `WiiCalibrator` de Rust : il garde les rapports d'une étape et en tire la calibration. */
export class CalibreurWii {
  private constructor(
    private readonly ex: ExportsCalibreur,
    private handle: number,
  ) {}

  /** Un calibreur vide, dans une instance neuve de `module` (rro_web.wasm). */
  static creer(module: WebAssembly.Module): CalibreurWii {
    const ex = new WebAssembly.Instance(module, {}).exports as unknown as ExportsCalibreur;
    return new CalibreurWii(ex, ex.rro_wii_calibrator_new());
  }

  /** Garde le rapport `reportId` de `data` (sans l'identifiant, comme WebHID le donne) s'il porte
   * l'extension. */
  pousser(reportId: number, data: Uint8Array): void {
    const longueur = Math.min(data.length + 1, CAPACITE_RAPPORT);
    const tampon = new Uint8Array(this.ex.memory.buffer, this.ex.rro_wii_calibrator_report(this.handle), CAPACITE_RAPPORT);
    tampon[0] = reportId;
    tampon.set(data.subarray(0, longueur - 1), 1);
    this.ex.rro_wii_calibrator_push(this.handle, longueur);
  }

  /** Oublie les rapports gardés : une étape recommence. */
  vider(): void {
    this.ex.rro_wii_calibrator_clear(this.handle);
  }

  /** Le côté de la platine qui a tourné ; `null` si aucune n'a vraiment bougé. */
  cote(): typeof COTE_GAUCHE | typeof COTE_DROIT | null {
    const cote = this.ex.rro_wii_calibrator_side(this.handle);
    return cote === COTE_GAUCHE || cote === COTE_DROIT ? cote : null;
  }

  /** Les bornes du Crossfader observées (de 0 à 15) ; `null` s'il n'a pas bougé. */
  crossfader(): { min: number; max: number } | null {
    const min = this.ex.rro_wii_calibrator_crossfader_min(this.handle);
    const max = this.ex.rro_wii_calibrator_crossfader_max(this.handle);
    return min < 0 || max < 0 ? null : { min, max };
  }

  /** Les tours par tick de la platine du côté `cote`, pour `tours` tours ; `null` sans tick. */
  toursParTick(cote: number, tours: number): number | null {
    const tpt = this.ex.rro_wii_calibrator_turns_per_tick(this.handle, cote, tours);
    return Number.isFinite(tpt) && tpt > 0 ? tpt : null;
  }

  liberer(): void {
    if (this.handle !== 0) {
      this.ex.rro_wii_calibrator_free(this.handle);
      this.handle = 0;
    }
  }
}

const entier = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;

/** Une calibration Wii gardée, relue ; `null` si elle n'en est pas une. */
export function calibrationWiiLue(brut: unknown): CalibrationWii | null {
  if (typeof brut !== "object" || brut === null) {
    return null;
  }
  const { cote, crossfaderMin, crossfaderMax, turnsPerTick } = brut as Record<string, unknown>;
  if (
    (cote !== COTE_GAUCHE && cote !== COTE_DROIT) ||
    !entier(crossfaderMin, 0, 15) ||
    !entier(crossfaderMax, 0, 15) ||
    crossfaderMin >= crossfaderMax ||
    typeof turnsPerTick !== "number" ||
    !Number.isFinite(turnsPerTick) ||
    turnsPerTick <= 0
  ) {
    return null;
  }
  return { cote, crossfaderMin, crossfaderMax, turnsPerTick };
}

/** Un entier sans séparateur de milliers : « 1157 crans ». */
const entierSansSeparateur = (n: number) => ({ nombre: n, format: { useGrouping: false } });

/** Une calibration Wii, en une ligne. */
export function decrireCalibrationWii(c: CalibrationWii): Message {
  return message("platines.decrire.wii", {
    cote: message(c.cote === COTE_DROIT ? "platines.cote.droite" : "platines.cote.gauche"),
    min: c.crossfaderMin,
    max: c.crossfaderMax,
    crans: entierSansSeparateur(Math.round(1 / c.turnsPerTick)),
  });
}

/** Le nombre de tours guidés, comme `rro-cli wii-calibrate`. */
const TOURS_CALIBRATION = 5;

const ETAPES_WII: readonly EtapeCalibration[] = [
  {
    id: "crossfader",
    titre: message("platines.crossfader.titre"),
    consigne: message("platines.crossfader.consigne"),
  },
  {
    id: "tours",
    titre: message("platines.tours.titre", { n: TOURS_CALIBRATION }),
    consigne: message("platines.tours.consigne", { n: TOURS_CALIBRATION }),
  },
];

/** Ce que la mesure demande à la platine : ses rapports bruts, tant qu'elle les écoute. */
export type EcouteRapports = (ecouteur: (reportId: number, data: Uint8Array) => void) => () => void;

/** La capacité calibration de la platine Wii. */
export function calibrableWii(ecouter: EcouteRapports, creerCalibreur: () => CalibreurWii): Calibrable<CalibrationWii> {
  return {
    etapes: ETAPES_WII,
    mesurer: () => new MesureWii(ecouter, creerCalibreur()),
    decrire: decrireCalibrationWii,
  };
}

class MesureWii implements MesureCalibration<CalibrationWii> {
  private etape = "";
  private desabonner: (() => void) | null;
  private readonly calibration: Partial<CalibrationWii> = {};

  constructor(
    ecouter: EcouteRapports,
    private readonly calibreur: CalibreurWii,
  ) {
    this.desabonner = ecouter((reportId, data) => {
      if (this.etape !== "") {
        calibreur.pousser(reportId, data);
      }
    });
  }

  commencer(id: string): void {
    this.etape = id;
    this.calibreur.vider();
  }

  apercu(): Message {
    if (this.etape === "crossfader") {
      const bornes = this.calibreur.crossfader();
      return bornes === null
        ? message("platines.apercu.crossfaderImmobile")
        : message("platines.apercu.crossfader", { min: bornes.min, max: bornes.max });
    }
    const cote = this.calibreur.cote();
    const tpt = cote === null ? null : this.calibreur.toursParTick(cote, 1);
    return tpt === null ? message("platines.apercu.plateauImmobile") : message("platines.apercu.crans", { n: entierSansSeparateur(Math.round(1 / tpt)) });
  }

  finir(): Message | null {
    const etape = this.etape;
    this.etape = "";
    if (etape === "crossfader") {
      const bornes = this.calibreur.crossfader();
      if (bornes === null) {
        return message("platines.erreur.crossfaderImmobile");
      }
      this.calibration.crossfaderMin = bornes.min;
      this.calibration.crossfaderMax = bornes.max;
      return null;
    }
    const cote = this.calibreur.cote();
    const tpt = cote === null ? null : this.calibreur.toursParTick(cote, TOURS_CALIBRATION);
    if (cote === null || tpt === null) {
      return message("platines.erreur.pasTourne", { n: TOURS_CALIBRATION });
    }
    this.calibration.cote = cote;
    this.calibration.turnsPerTick = tpt;
    return null;
  }

  resultat(): CalibrationWii {
    const c = calibrationWiiLue(this.calibration);
    if (c === null) {
      throw new Error("incomplete Wii turntable calibration");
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
