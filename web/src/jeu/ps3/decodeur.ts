// Le décodeur de la platine PS3 vu du thread principal (ADR 0018) : le `Ps3Decoder` de Rust, par les
// exports `rro_ps3_decoder_*` de rro_web.wasm (engine/rro-web/src/ps3.rs). Comme pour la Wii, le TS ne
// fait que transporter les octets, dans une instance de rro_web.wasm à part.

import type { EtatPlatine } from "../../moteur/commandes";

/** La calibration de la platine PS3 (`Ps3Calibration`). */
export interface CalibrationPs3 {
  /** Tours/s par unité du capteur, dans chaque sens. */
  facteurHoraire: number;
  facteurAntihoraire: number;
  /** Bornes du Crossfader, de 0 à 1023. */
  crossfaderMin: number;
  crossfaderMax: number;
  /** Unités du plateau ignorées autour du repos. */
  zoneMorte: number;
}

/** Sans calibration : l'échelle mesurée sur une seule platine (`docs/hardware/ps3-webhid.md`). */
export const CALIBRATION_PS3_PAR_DEFAUT: Readonly<CalibrationPs3> = Object.freeze({
  facteurHoraire: 0.1,
  facteurAntihoraire: 0.1,
  crossfaderMin: 16,
  crossfaderMax: 1008,
  zoneMorte: 0,
});

/** Exports `rro_ps3_decoder_*` de rro_web.wasm. Les pointeurs sont des octets dans `memory`. */
interface ExportsPs3 {
  memory: WebAssembly.Memory;
  rro_ps3_decoder_new(horaire: number, antihoraire: number, min: number, max: number, zoneMorte: number): number;
  rro_ps3_decoder_free(decodeur: number): void;
  rro_ps3_decoder_report(decodeur: number): number;
  rro_ps3_decoder_push(decodeur: number, longueur: number, tUs: number): number;
  rro_ps3_decoder_state(decodeur: number): number;
  rro_ps3_decoder_is_on(decodeur: number): number;
}

/** `PS3_REPORT_CAPACITY` : la taille d'un rapport. */
export const TAILLE_RAPPORT = 27;

export class DecodeurPs3 {
  private constructor(
    private readonly ex: ExportsPs3,
    private handle: number,
  ) {}

  /** Un décodeur neuf, dans une instance neuve de `module` (rro_web.wasm). */
  static creer(module: WebAssembly.Module, calibration: CalibrationPs3 = CALIBRATION_PS3_PAR_DEFAUT): DecodeurPs3 {
    const ex = new WebAssembly.Instance(module, {}).exports as unknown as ExportsPs3;
    const c = calibration;
    const handle = ex.rro_ps3_decoder_new(
      c.facteurHoraire,
      c.facteurAntihoraire,
      c.crossfaderMin,
      c.crossfaderMax,
      c.zoneMorte,
    );
    if (handle === 0) {
      throw new Error("invalid PS3 turntable calibration");
    }
    return new DecodeurPs3(ex, handle);
  }

  /** La platine est allumée, d'après les derniers rapports. */
  get allumee(): boolean {
    return this.ex.rro_ps3_decoder_is_on(this.handle) === 1;
  }

  /** Le rapport `data`, reçu à `tUs` (µs, monotone). Renvoie son Turntable State ; `null` si la
   * platine est éteinte ou si le rapport n'a pas la bonne taille. */
  pousser(data: Uint8Array, tUs: number): EtatPlatine | null {
    if (data.length !== TAILLE_RAPPORT) {
      return null;
    }
    new Uint8Array(this.ex.memory.buffer, this.ex.rro_ps3_decoder_report(this.handle), TAILLE_RAPPORT).set(data);
    if (this.ex.rro_ps3_decoder_push(this.handle, TAILLE_RAPPORT, tUs) === 0) {
      return null;
    }
    // TurntableStateMessage : platter_speed f32, buttons u32, crossfader f32, effects_dial f32.
    const vue = new DataView(this.ex.memory.buffer, this.ex.rro_ps3_decoder_state(this.handle), 16);
    return {
      platterSpeed: vue.getFloat32(0, true),
      buttons: vue.getUint32(4, true),
      crossfader: vue.getFloat32(8, true),
      effectsDial: vue.getFloat32(12, true),
    };
  }

  liberer(): void {
    if (this.handle !== 0) {
      this.ex.rro_ps3_decoder_free(this.handle);
      this.handle = 0;
    }
  }
}
