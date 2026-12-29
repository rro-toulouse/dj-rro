// La découverte de la platine PS3 par WebHID (ADR 0018), source du registre des Input Devices :
// - au chargement, un dongle encore autorisé est rouvert sans sélecteur (`getDevices`) ;
// - sinon, le joueur le choisit dans la section « Commandes » des Réglages (`requestDevice`). Le
//   dongle n'a pas de numéro de série : Chrome oublie son autorisation dès qu'il est débranché, et
//   il faut le choisir à nouveau à chaque branchement ;
// - `disconnect` marque la platine débranchée ; elle reste dans le registre.
//
// Comme pour la Wii, rro_web.wasm n'est compilé qu'au premier dongle trouvé.

import { message, type Message } from "../../i18n/message";
import type { AppareilHid, ConnexionHid, Hid } from "../hid";
import type { DecouverteInputDevices, SourceInputDevices } from "../input-devices";
import { CalibreurPs3 } from "./calibration";
import { CALIBRATION_PS3_PAR_DEFAUT, type CalibrationPs3, DecodeurPs3 } from "./decodeur";
import { estUnDonglePs3, FILTRE_PS3, PlatinePs3 } from "./platine";

export class SourcePs3 {
  private platine: PlatinePs3 | null = null;
  private appareil: AppareilHid | null = null;
  private registre: DecouverteInputDevices | null = null;
  /** Résolue une fois le dongle déjà autorisé rouvert (ou aucun trouvé). */
  pret: Promise<void> = Promise.resolve();

  private readonly surConnect = (e: Event) => {
    const appareil = (e as ConnexionHid).device;
    if (estUnDonglePs3(appareil)) {
      void this.ouvrir(appareil);
    }
  };

  private readonly surDisconnect = (e: Event) => {
    if ((e as ConnexionHid).device === this.appareil) {
      this.platine?.deconnecter();
    }
  };

  /** `module` : rro_web.wasm compilé, demandé au premier dongle ; `calibration` : celle des
   * Réglages, relue à chaque rapport. */
  constructor(
    private readonly hid: Hid,
    private readonly module: () => Promise<WebAssembly.Module>,
    private readonly calibration: () => CalibrationPs3 = () => CALIBRATION_PS3_PAR_DEFAUT,
  ) {}

  readonly source: SourceInputDevices = (registre) => {
    this.registre = registre;
    // `connect` ne vient que si le navigateur a gardé l'autorisation (un dongle à numéro de série).
    this.hid.addEventListener("connect", this.surConnect);
    this.hid.addEventListener("disconnect", this.surDisconnect);
    this.pret = this.hid.getDevices().then(async (appareils) => {
      const dongle = appareils.find(estUnDonglePs3);
      if (dongle) {
        await this.ouvrir(dongle);
      }
    });
    return () => {
      this.hid.removeEventListener("connect", this.surConnect);
      this.hid.removeEventListener("disconnect", this.surDisconnect);
      this.registre = null;
    };
  };

  /** Le dongle est ouvert, platine allumée ou non. */
  get ouvert(): boolean {
    return this.platine?.ouvert ?? false;
  }

  /** Ce que la section « Commandes » des Réglages dit de la platine PS3 ; `null` avant tout dongle. */
  get etat(): Message | null {
    const p = this.platine;
    if (p === null) {
      return null;
    }
    if (p.connecte) {
      return message("platines.ps3.connectee");
    }
    if (p.erreur !== "") {
      return message("platines.ps3.erreur", { erreur: p.erreur });
    }
    return message(p.ouvert ? "platines.ps3.eteinte" : "platines.ps3.deconnectee");
  }

  /** Le sélecteur de WebHID, dans le geste du joueur ; renvoie `true` si le dongle s'ouvre. */
  async choisir(): Promise<boolean> {
    let appareils: AppareilHid[];
    try {
      appareils = await this.hid.requestDevice({ filters: [FILTRE_PS3] });
    } catch {
      return false;
    }
    const dongle = appareils.find(estUnDonglePs3);
    return dongle ? this.ouvrir(dongle) : false;
  }

  private async ouvrir(appareil: AppareilHid): Promise<boolean> {
    if (this.platine === null) {
      const module = await this.module();
      this.platine ??= new PlatinePs3((c) => DecodeurPs3.creer(module, c), {
        calibration: this.calibration,
        creerCalibreur: () => CalibreurPs3.creer(module),
      });
    }
    this.appareil = appareil;
    this.registre?.ajouter(this.platine);
    return this.platine.ouvrir(appareil);
  }
}
