// Le décodeur de la platine Wii vu du thread principal (PRD M15, ticket 3) : le `WiiDecoder` de
// Rust (#321), par les exports `rro_wii_decoder_*` de rro_web.wasm (engine/rro-web/src/wii.rs). Le TS
// ne fait que transporter les octets : natif et web décodent de la même façon (CA-2).
//
// Une instance de rro_web.wasm à part, sans le moteur : le décodeur vit sur le thread principal,
// d'où partent tous les envois vers la file des commandes (SPSC).

import type { EtatPlatine } from "../../moteur/commandes";

/** Rapport d'état de la Wiimote (extension branchée ou débranchée). */
export const RAPPORT_ETAT = 0x20;

/** Côté où la platine est montée (`WII_SIDE_*`). */
export const COTE_GAUCHE = 0;
export const COTE_DROIT = 1;

/** La calibration de la platine Wii (`WiiCalibration`). */
export interface CalibrationWii {
  cote: typeof COTE_GAUCHE | typeof COTE_DROIT;
  /** Bornes du Crossfader, de 0 à 15. */
  crossfaderMin: number;
  crossfaderMax: number;
  turnsPerTick: number;
}

/**
 * Sans calibration guidée (PRD M15, ticket 4) : platine montée à droite, Crossfader de 0 à 15, et les
 * tours par tick mesurés à la main par `rro-cli wii-calibrate` en M3 (863 ticks par tour,
 * `docs/hardware/wii-turntable.md`). Le 1/64 de `WiiCalibration::default` n'a jamais été mesuré.
 */
export const CALIBRATION_WII_PAR_DEFAUT: Readonly<CalibrationWii> = Object.freeze({
  cote: COTE_DROIT,
  crossfaderMin: 0,
  crossfaderMax: 15,
  turnsPerTick: 0.001159,
});

/** Exports `rro_wii_decoder_*` de rro_web.wasm. Les pointeurs sont des octets dans `memory`. */
interface ExportsWii {
  memory: WebAssembly.Memory;
  rro_wii_decoder_new(cote: number, min: number, max: number, turnsPerTick: number): number;
  rro_wii_decoder_free(decodeur: number): void;
  rro_wii_decoder_report(decodeur: number): number;
  rro_wii_decoder_push(decodeur: number, longueur: number, tUs: number): number;
  rro_wii_decoder_state(decodeur: number): number;
}

/** `WII_REPORT_CAPACITY` : l'identifiant et les données d'un rapport. */
const CAPACITE_RAPPORT = 32;

export class DecodeurWii {
  private constructor(
    private readonly ex: ExportsWii,
    private handle: number,
  ) {}

  /** Un décodeur neuf, dans une instance neuve de `module` (rro_web.wasm). */
  static creer(module: WebAssembly.Module, calibration: CalibrationWii = CALIBRATION_WII_PAR_DEFAUT): DecodeurWii {
    const ex = new WebAssembly.Instance(module, {}).exports as unknown as ExportsWii;
    const { cote, crossfaderMin, crossfaderMax, turnsPerTick } = calibration;
    const handle = ex.rro_wii_decoder_new(cote, crossfaderMin, crossfaderMax, turnsPerTick);
    if (handle === 0) {
      throw new Error(`unknown Wii turntable side: ${cote}`);
    }
    return new DecodeurWii(ex, handle);
  }

  /**
   * Le rapport `reportId` de `data` (sans l'identifiant, comme WebHID le donne), reçu à `tUs` (µs,
   * monotone). Renvoie le Turntable State d'un rapport 0x32, sinon `null` ; un rapport 0x20 remet
   * le décodeur à zéro.
   */
  pousser(reportId: number, data: Uint8Array, tUs: number): EtatPlatine | null {
    const longueur = Math.min(data.length + 1, CAPACITE_RAPPORT);
    const tampon = new Uint8Array(this.ex.memory.buffer, this.ex.rro_wii_decoder_report(this.handle), CAPACITE_RAPPORT);
    tampon[0] = reportId;
    tampon.set(data.subarray(0, longueur - 1), 1);
    if (this.ex.rro_wii_decoder_push(this.handle, longueur, tUs) === 0) {
      return null;
    }
    // WiiStateMessage : platter_speed f32, buttons u32, crossfader f32, effects_dial f32.
    const vue = new DataView(this.ex.memory.buffer, this.ex.rro_wii_decoder_state(this.handle), 16);
    return {
      platterSpeed: vue.getFloat32(0, true),
      buttons: vue.getUint32(4, true),
      crossfader: vue.getFloat32(8, true),
      effectsDial: vue.getFloat32(12, true),
    };
  }

  liberer(): void {
    if (this.handle !== 0) {
      this.ex.rro_wii_decoder_free(this.handle);
      this.handle = 0;
    }
  }
}
