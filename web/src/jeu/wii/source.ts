// La découverte de la platine Wii par WebHID (PRD M15, ticket 3), source du registre des Input
// Devices :
// - au chargement, une Wiimote déjà autorisée est rouverte sans sélecteur (`getDevices`) ;
// - la première fois, le joueur la choisit dans la section « Commandes » des Réglages
//   (`requestDevice`, qui demande un geste) ;
// - `connect` (un bouton appuyé après une veille) la rouvre et refait l'init ; `disconnect` la marque
//   débranchée. Une fois connue, la platine reste dans le registre, débranchée ou non.
//
// rro_web.wasm (pour le décodeur) n'est compilé qu'à la première Wiimote trouvée.

import { message, type Message } from "../../i18n/message";
import type { DecouverteInputDevices, SourceInputDevices } from "../input-devices";
import { CalibreurWii } from "./calibration";
import { CALIBRATION_WII_PAR_DEFAUT, type CalibrationWii, DecodeurWii } from "./decodeur";
import type { AppareilHid, ConnexionHid, Hid } from "../hid";
import { estUneWiimote, FILTRES_WII, PlatineWii } from "./platine";

export class SourceWii {
  private platine: PlatineWii | null = null;
  private appareil: AppareilHid | null = null;
  private registre: DecouverteInputDevices | null = null;
  /** Résolue une fois la Wiimote déjà autorisée rouverte (ou aucune trouvée). */
  pret: Promise<void> = Promise.resolve();

  private readonly surConnect = (e: Event) => {
    const appareil = (e as ConnexionHid).device;
    if (estUneWiimote(appareil)) {
      void this.ouvrir(appareil);
    }
  };

  private readonly surDisconnect = (e: Event) => {
    if ((e as ConnexionHid).device === this.appareil) {
      this.platine?.deconnecter();
    }
  };

  /** `module` : rro_web.wasm compilé, demandé à la première Wiimote ; `calibration` : celle des
   * Réglages, relue à chaque rapport. */
  constructor(
    private readonly hid: Hid,
    private readonly module: () => Promise<WebAssembly.Module>,
    private readonly calibration: () => CalibrationWii = () => CALIBRATION_WII_PAR_DEFAUT,
  ) {}

  readonly source: SourceInputDevices = (registre) => {
    this.registre = registre;
    this.hid.addEventListener("connect", this.surConnect);
    this.hid.addEventListener("disconnect", this.surDisconnect);
    this.pret = this.hid.getDevices().then(async (appareils) => {
      const wiimote = appareils.find(estUneWiimote);
      if (wiimote) {
        await this.ouvrir(wiimote);
      }
    });
    return () => {
      this.hid.removeEventListener("connect", this.surConnect);
      this.hid.removeEventListener("disconnect", this.surDisconnect);
      this.registre = null;
    };
  };

  /** Ce que la section « Commandes » des Réglages dit de la Wii ; `null` avant toute Wiimote. */
  get etat(): Message | null {
    const p = this.platine;
    if (p === null) {
      return null;
    }
    if (p.connecte) {
      return message("platines.wii.connectee");
    }
    return p.erreur !== "" ? message("platines.wii.erreur", { erreur: p.erreur }) : message("platines.wii.deconnectee");
  }

  /** Le sélecteur de WebHID, dans le geste du joueur ; renvoie `true` si la platine répond. */
  async choisir(): Promise<boolean> {
    let appareils: AppareilHid[];
    try {
      appareils = await this.hid.requestDevice({ filters: [...FILTRES_WII] });
    } catch {
      return false;
    }
    const wiimote = appareils.find(estUneWiimote);
    return wiimote ? this.ouvrir(wiimote) : false;
  }

  private async ouvrir(appareil: AppareilHid): Promise<boolean> {
    if (this.platine === null) {
      const module = await this.module();
      this.platine ??= new PlatineWii((c) => DecodeurWii.creer(module, c), {
        calibration: this.calibration,
        creerCalibreur: () => CalibreurWii.creer(module),
      });
    }
    this.appareil = appareil;
    this.registre?.ajouter(this.platine);
    return this.platine.ouvrir(appareil);
  }
}
