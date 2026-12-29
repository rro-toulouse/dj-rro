// L'écran des réglages (PRD M16, ticket 4) : la vue que l'interface Svelte affiche, le remappage par
// capture d'une touche, « Par défaut », le volume, l'espace occupé et l'état de la persistance.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { VERSION } from "../../src/distribution/version";
import { utiliserLangue } from "../../src/i18n/i18n.svelte";
import { message, type Message } from "../../src/i18n/message";
import { EcranReglages, octetsLisibles, type EtatStockage } from "../../src/jeu/ecran-reglages";
import { FluxSauvegarde } from "../../src/jeu/flux-sauvegarde";
import { type Calibrable, type InputDevice, InputDevices, type TypeInputDevice } from "../../src/jeu/input-devices";
import { MAPPING_PAR_DEFAUT } from "../../src/jeu/mapping";
import { type MagasinReglages, ReglagesJoueur } from "../../src/reglages/reglages";
import { ecrit, ecrite } from "../i18n/ecrit";

// Les textes sont lus en français, la langue des tests Playwright (PRD M18).
beforeAll(() => utiliserLangue("fr"));
afterAll(() => utiliserLangue("en"));

const CLAVIER = message("platines.clavier");
const WII = message("platines.wii");
const XBOX_1 = message("platines.xbox", { n: 1 });

function touche(code: string) {
  return { code, preventDefault: () => {} };
}

const PERSISTANT: EtatStockage = { utilise: 1_234_567, quota: 10_000_000_000, persistant: true };

/** Un magasin en mémoire. */
function magasin(): MagasinReglages {
  const valeurs = new Map<string, unknown>();
  return {
    reglage: <T>(nom: string, parDefaut: T) => Promise.resolve(valeurs.has(nom) ? (valeurs.get(nom) as T) : parDefaut),
    ecrireReglage: (nom, valeur) => Promise.resolve(void valeurs.set(nom, valeur)),
  };
}

/** L'écran sur des réglages gardés, ou en mémoire si le stockage est inconnu (IndexedDB absente). */
async function ecran(stockage: EtatStockage = PERSISTANT, disposition: Map<string, string> | null = null) {
  const reglages = await ReglagesJoueur.charger(stockage.persistant === null ? null : magasin());
  const sauvegarde = new FluxSauvegarde({
    exporter: async () => {},
    lire: () => Promise.reject(new Error("pas de sauvegarde")),
    vierge: async () => true,
    appliquer: async () => [],
  });
  return { reglages, ecran: new EcranReglages(reglages, disposition, stockage, sauvegarde) };
}

/** Un Input Device qui ne pousse rien. */
function appareil(type: TypeInputDevice, id: string, nom: Message, connecte = true): InputDevice {
  return { type, id, nom, connecte, surConnexion: () => () => {}, brancher: () => () => {} };
}

describe("EcranReglages : Platines (PRD M15, ticket 0)", () => {
  async function avecPlatines() {
    const reglages = await ReglagesJoueur.charger(magasin());
    const appareils = new InputDevices(appareil("clavier", "clavier", CLAVIER));
    appareils.ajouter(appareil("wii", "wii", WII));
    appareils.ajouter(appareil("xbox", "xbox-1", XBOX_1, false));
    return { reglages, appareils, ecran: new EcranReglages(reglages, null, PERSISTANT, null, appareils) };
  }

  it("propose l'automatique et chaque Input Device connu, et dit lequel est actif", async () => {
    const { ecran: e } = await avecPlatines();
    expect(ecrite(e.vue().platines)).toEqual({
      choix: "",
      options: [
        { valeur: "", nom: "Automatique (une platine branchée, sinon le clavier)" },
        { valeur: "clavier", nom: "Clavier" },
        { valeur: "wii", nom: "Platine Wii" },
        { valeur: "xbox-1", nom: "Platine Xbox 360 (manette n°1) (débranchée)" },
      ],
      actif: "Platine Wii",
      manettes: [],
      wii: null,
      ps3: null,
      calibration: null,
    });
  });

  it("propose de choisir la platine Wii quand WebHID est là, et dit où elle en est (PRD M15, ticket 3)", async () => {
    const reglages = await ReglagesJoueur.charger(magasin());
    const appareils = new InputDevices(appareil("clavier", "clavier", CLAVIER));
    let choisie = 0;
    const wii: { etat: Message | null; choisir(): Promise<boolean> } = { etat: null, choisir: async () => (choisie++, true) };
    const e = new EcranReglages(reglages, null, PERSISTANT, null, appareils, null, wii);
    expect(e.vue().platines?.wii).toEqual({ etat: null });
    e.choisirPlatineWii();
    expect(choisie).toBe(1);
    wii.etat = message("platines.wii.connectee");
    expect(ecrit(e.vue().platines?.wii?.etat)).toBe("Platine Wii connectée.");
  });

  describe("platine PS3 (ADR 0018)", () => {
    async function avecPs3(reponse: boolean) {
      const reglages = await ReglagesJoueur.charger(magasin());
      const ps3 = { etat: null as Message | null, ouvert: false, choisir: async () => (ps3.ouvert = reponse) };
      const appareils = new InputDevices(appareil("clavier", "clavier", CLAVIER));
      return { reglages, ps3, ecran: new EcranReglages(reglages, null, PERSISTANT, null, appareils, null, null, ps3) };
    }

    it("propose de la choisir la première fois, puis de la reconnecter une fois le dongle débranché", async () => {
      const { reglages, ps3, ecran: e } = await avecPs3(true);
      expect(e.vue().platines?.ps3).toEqual({ etat: null, reconnecter: false });
      await e.choisirPlatinePs3();
      expect(reglages.platinePs3Connue).toBe(true);
      ps3.etat = message("platines.ps3.connectee");
      expect(e.vue().platines?.ps3).toEqual({ etat: ps3.etat, reconnecter: false });

      ps3.ouvert = false;
      ps3.etat = message("platines.ps3.deconnectee");
      expect(e.vue().platines?.ps3).toEqual({ etat: ps3.etat, reconnecter: true });
    });

    it("après un rechargement, dit à qui l'a déjà utilisée qu'elle est déconnectée", async () => {
      const { reglages, ecran: e } = await avecPs3(true);
      await reglages.retenirPlatinePs3();
      expect(e.vue().platines?.ps3?.reconnecter).toBe(true);
      expect(ecrit(e.vue().platines?.ps3?.etat)).toMatch(/déconnectée/);
    });

    it("ne retient rien d'un sélecteur fermé sans choix", async () => {
      const { reglages, ecran: e } = await avecPs3(false);
      await e.choisirPlatinePs3();
      expect(reglages.platinePs3Connue).toBe(false);
    });
  });

  it("garde le choix dans les réglages et l'applique au registre", async () => {
    const { ecran: e, reglages, appareils } = await avecPlatines();
    e.choisirInputDevice("clavier");
    expect(reglages.inputDevice).toBe("clavier");
    expect(appareils.actif.id).toBe("clavier");
    expect(ecrite(e.vue().platines)).toMatchObject({ choix: "clavier", actif: "Clavier" });
    e.choisirInputDevice("");
    expect(reglages.inputDevice).toBeNull();
    expect(appareils.actif.id).toBe("wii");
  });

  it("garde visible un choix dont l'appareil n'est pas découvert", async () => {
    const { ecran: e } = await avecPlatines();
    e.choisirInputDevice("midi-3");
    expect(ecrite(e.vue().platines?.options.at(-1))).toEqual({ valeur: "midi-3", nom: "midi-3 (absent)" });
    expect(ecrit(e.vue().platines?.actif)).toBe("Platine Wii");
  });

  it("ne montre pas de platines sans registre", async () => {
    const { ecran: e } = await ecran();
    expect(e.vue().platines).toBeNull();
  });
});

describe("EcranReglages : platines Xbox 360 déclarées (PRD M15, ticket 1)", () => {
  /** Une découverte simulée : deux manettes connectées. */
  function manettes(declarees: number[]) {
    const vues: number[][] = [];
    return {
      vues,
      manettes: () => [0, 1].map((index) => ({ index, id: "Xbox 360 Controller (XInput STANDARD GAMEPAD)", platine: declarees.includes(index) })),
      declarer: (indices: readonly number[]) => {
        declarees = [...indices];
        vues.push([...indices]);
      },
    };
  }

  async function avecManettes() {
    const reglages = await ReglagesJoueur.charger(magasin());
    const xbox = manettes([]);
    const appareils = new InputDevices(appareil("clavier", "clavier", CLAVIER));
    return { reglages, xbox, ecran: new EcranReglages(reglages, null, PERSISTANT, null, appareils, xbox) };
  }

  it("liste les manettes connectées, chacune déclarable comme platine", async () => {
    const { ecran: e } = await avecManettes();
    expect(ecrite(e.vue().platines?.manettes)).toEqual([
      { index: 0, nom: "Manette n°1 : Xbox 360 Controller (XInput STANDARD GAMEPAD)", platine: false },
      { index: 1, nom: "Manette n°2 : Xbox 360 Controller (XInput STANDARD GAMEPAD)", platine: false },
    ]);
  });

  it("garde la déclaration dans les réglages et l'applique à la découverte", async () => {
    const { ecran: e, reglages, xbox } = await avecManettes();
    e.declarerPlatineXbox(1, true);
    expect(reglages.platineXbox).toBe(1);
    expect(xbox.vues.at(-1)).toEqual([1]);
    expect(e.vue().platines?.manettes[1].platine).toBe(true);
    e.declarerPlatineXbox(1, false);
    expect(reglages.platineXbox).toBeNull();
    expect(xbox.vues.at(-1)).toEqual([]);
  });

  it("n'a qu'une platine Xbox 360 : en déclarer une autre remplace la première, et le choix la suit", async () => {
    const { ecran: e, reglages, xbox } = await avecManettes();
    e.declarerPlatineXbox(0, true);
    e.choisirInputDevice("xbox:0");
    e.declarerPlatineXbox(1, true);
    expect(xbox.vues.at(-1)).toEqual([1]);
    expect(reglages.inputDevice).toBe("xbox:1");
    // Décocher une manette qui n'est pas la platine ne change rien.
    e.declarerPlatineXbox(0, false);
    expect(reglages.platineXbox).toBe(1);
    e.declarerPlatineXbox(1, false);
    expect(reglages.platineXbox).toBeNull();
    expect(reglages.inputDevice).toBeNull();
  });

  it("ne liste aucune manette sans découverte de l'API Gamepad", async () => {
    const reglages = await ReglagesJoueur.charger(magasin());
    const e = new EcranReglages(reglages, null, PERSISTANT, null, new InputDevices(appareil("clavier", "clavier", CLAVIER)));
    expect(e.vue().platines?.manettes).toEqual([]);
  });
});

describe("EcranReglages", () => {
  it("montre les touches de chaque action, libellées par la disposition du clavier", async () => {
    const { ecran: e } = await ecran(PERSISTANT, new Map([["KeyA", "q"]]));
    const vue = e.vue();
    expect(ecrite(vue.touches[0])).toEqual({ action: "green", nom: "Bouton Green", touche: "Q", enCapture: false });
    expect(vue.touches.find((t) => t.action === "scratchAvant")?.touche).toBe("ArrowUp");
    expect(vue.touches).toHaveLength(9);
  });

  it("remappe par capture, échange en cas de conflit et garde le mapping dans les réglages", async () => {
    const { reglages, ecran: e } = await ecran();
    e.capturer("blue");
    expect(e.vue().touches.find((t) => t.action === "blue")?.enCapture).toBe(true);
    expect(e.keydown(touche("KeyA"))).toBe(true);
    expect(reglages.mapping).toMatchObject({ blue: "KeyA", green: "KeyD" });
    expect(e.vue().touches.every((t) => !t.enCapture)).toBe(true);
  });

  it("Échap annule la capture sans changer le mapping", async () => {
    const { reglages, ecran: e } = await ecran();
    e.capturer("green");
    expect(e.keydown(touche("Escape"))).toBe(true);
    expect(reglages.mapping).toEqual(MAPPING_PAR_DEFAUT);
  });

  it("laisse passer les touches hors capture : Échap ferme alors l'écran", async () => {
    const { ecran: e } = await ecran();
    expect(e.keydown(touche("Escape"))).toBe(false);
  });

  it("« Par défaut » remet le mapping de M7b dans les réglages", async () => {
    const { reglages, ecran: e } = await ecran();
    e.capturer("green");
    e.keydown(touche("KeyJ"));
    e.parDefaut();
    expect(reglages.mapping).toEqual(MAPPING_PAR_DEFAUT);
  });

  it("règle le volume", async () => {
    const { reglages, ecran: e } = await ecran();
    e.changerVolume(30);
    expect(reglages.volume).toBe(30);
    expect(e.vue().volume).toBe(30);
  });

  it("règle la netteté, « auto » par défaut, et dit le niveau qu'Auto utilise", async () => {
    const reglages = await ReglagesJoueur.charger(magasin());
    let auto: "haute" | "moyenne" = "haute";
    const e = new EcranReglages(reglages, null, PERSISTANT, null, null, null, null, null, () => auto);
    expect(e.vue().nettete).toEqual({ choix: "auto", auto: "haute" });
    auto = "moyenne";
    expect(e.vue().nettete).toEqual({ choix: "auto", auto: "moyenne" });
    e.changerNettete("basse");
    expect(reglages.nettete).toBe("basse");
    expect(e.vue().nettete).toEqual({ choix: "basse", auto: "moyenne" });
    e.changerNettete("ultra");
    expect(reglages.nettete).toBe("auto");
  });

  it("règle la langue (PRD M18), « auto » par défaut", async () => {
    const { reglages, ecran: e } = await ecran();
    expect(e.vue().langue).toBe("auto");
    e.changerLangue("fr");
    expect(reglages.langue).toBe("fr");
    expect(e.vue().langue).toBe("fr");
    e.changerLangue("de");
    expect(reglages.langue).toBe("auto");
  });

  it("montre les offsets en ms", async () => {
    const { reglages, ecran: e } = await ecran();
    await reglages.changerOffsets({ audioUs: 7_800, videoUs: -79_900 });
    expect(ecrit(e.vue().offsets)).toBe("Audio : +7,8 ms · Vidéo : -79,9 ms");
    await utiliserLangue("en");
    expect(ecrit(e.vue().offsets)).toBe("Audio: +7.8 ms · Video: -79.9 ms");
    await utiliserLangue("fr");
  });

  it("montre l'espace occupé, et rien de signalé quand le stockage est persistant", async () => {
    const { ecran: e } = await ecran();
    expect(ecrit(e.vue().espace)).toBe("1,2 Mo utilisés sur 10 Go");
    expect(e.vue().alerte).toBeNull();
    await utiliserLangue("en");
    expect(ecrit(e.vue().espace)).toBe("1.2 MB used of 10 GB");
    await utiliserLangue("fr");
  });

  it("montre la version du jeu", async () => {
    const { ecran: e } = await ecran();
    expect(e.vue().version).toBe(VERSION);
    expect(VERSION).not.toBe("");
  });

  it("signale un stockage non persistant et propose l'export", async () => {
    const { ecran: e } = await ecran({ ...PERSISTANT, persistant: false });
    expect(ecrit(e.vue().alerte)).toMatch(/peut effacer/);
    expect(e.vue().sauvegarde).not.toBeNull();
  });

  it("propose l'export et l'import de la sauvegarde quand les réglages sont gardés", async () => {
    const { ecran: e } = await ecran();
    expect(e.vue().sauvegarde).toEqual({ etape: "repos", avecMixes: false, message: null, details: [], erreur: "" });
  });

  it("ne propose pas la sauvegarde sans IndexedDB", async () => {
    const { ecran: e } = await ecran({ utilise: null, quota: null, persistant: null });
    expect(e.vue().sauvegarde).toBeNull();
  });

  it("signale des réglages en mémoire, sans IndexedDB", async () => {
    const { ecran: e } = await ecran({ utilise: null, quota: null, persistant: null });
    expect(ecrit(e.vue().espace)).toBe("Espace occupé inconnu");
    expect(ecrit(e.vue().alerte)).toMatch(/rechargement/);
  });
});

describe("octetsLisibles", () => {
  it.each([
    [0, "0 o"],
    [999, "999 o"],
    [1_500, "1,5 ko"],
    [1_234_567, "1,2 Mo"],
    [10_000_000_000, "10 Go"],
  ])("%d octets : %s", (octets, texte) => {
    expect(ecrit(octetsLisibles(octets))).toBe(texte);
  });
});

describe("EcranReglages : calibration des platines (PRD M15, ticket 4)", () => {
  const XBOX = { facteur: 0.04, crossfaderMin: -30_000, crossfaderMax: 31_000, zoneMorte: 2 };

  /** Une calibration en une étape, qui produit `XBOX`. */
  function calibrable(): Calibrable & { arretee: boolean } {
    const c = {
      arretee: false,
      etapes: [{ id: "tours", titre: message("platines.tours.titre", { n: 5 }), consigne: message("platines.tours.consigne", { n: 5 }) }],
      mesurer: () => ({
        commencer: () => {},
        apercu: () => message("platines.apercu.plateauImmobile"),
        finir: () => null,
        resultat: () => XBOX,
        arreter: () => void (c.arretee = true),
      }),
      decrire: () => message("platines.apercu.plateauImmobile"),
    };
    return c;
  }

  async function avecXbox() {
    const reglages = await ReglagesJoueur.charger(magasin());
    const appareils = new InputDevices(appareil("clavier", "clavier", CLAVIER));
    const calibration = calibrable();
    appareils.ajouter({ ...appareil("xbox", "xbox:0", XBOX_1), calibration });
    return { reglages, calibration, appareils, ecran: new EcranReglages(reglages, null, PERSISTANT, null, appareils) };
  }

  it("montre la calibration de l'Input Device actif, et seulement la sienne, s'il se calibre", async () => {
    const { ecran: e, appareils } = await avecXbox();
    expect(ecrite(e.vue().platines?.calibration)).toEqual({
      appareil: "Platine Xbox 360 (manette n°1)",
      etat: "Platine Xbox 360 : réglages par défaut (pas encore calibrée)",
    });
    expect(e.vue().calibration).toBeNull();
    appareils.choisir("clavier");
    expect(e.vue().platines?.calibration).toBeNull();
    e.calibrer();
    expect(e.vue().calibration).toBeNull();
  });

  it("ouvre l'écran guidé, garde la calibration produite dans les Réglages, puis revient", async () => {
    const { ecran: e, reglages } = await avecXbox();
    e.calibrer();
    expect(ecrite(e.vue().calibration)).toMatchObject({ appareil: "Platine Xbox 360 (manette n°1)", etat: "consigne" });
    e.commencerEtape();
    await e.validerEtape();
    expect(e.vue().calibration?.etat).toBe("fini");
    expect(reglages.calibrationXbox).toEqual(XBOX);
    expect(ecrit(e.vue().platines?.calibration?.etat)).toBe(
      "Platine Xbox 360 : 1 unité = 0,0400 tour/s · Crossfader de −30000 à 31000 · zone morte ±2",
    );
    e.fermerCalibration();
    expect(e.vue().calibration).toBeNull();
  });

  it("calibre une platine connectée qui n'est pas active, sans changer l'active (ADR 0021)", async () => {
    const { ecran: e, reglages, appareils } = await avecXbox();
    appareils.ajouter({ ...appareil("wii", "wii", WII, false), calibration: calibrable() });
    e.choisirInputDevice("clavier");
    e.calibrer("wii");
    expect(e.vue().calibration).toBeNull();
    e.calibrer("xbox:0");
    expect(ecrite(e.vue().calibration)).toMatchObject({ appareil: "Platine Xbox 360 (manette n°1)" });
    e.commencerEtape();
    await e.validerEtape();
    expect(reglages.calibrationXbox).toEqual(XBOX);
    expect(appareils.actif.id).toBe("clavier");
  });

  it("donne la fiche de chaque Input Device (ADR 0021)", async () => {
    const { ecran: e } = await avecXbox();
    expect(e.vue().appareils?.map((f) => [f.cle, f.etat])).toEqual([
      ["clavier", "pret"],
      ["xbox", "actif"],
      ["wii", "indisponible"],
      ["ps3", "indisponible"],
    ]);
  });

  it("garde et décrit la calibration de la platine PS3 (ADR 0018)", async () => {
    const PS3 = { facteurHoraire: 0.09, facteurAntihoraire: 0.108, crossfaderMin: 12, crossfaderMax: 1010, zoneMorte: 1 };
    const reglages = await ReglagesJoueur.charger(magasin());
    const appareils = new InputDevices(appareil("clavier", "clavier", CLAVIER));
    const base = calibrable();
    const calibration = { ...base, mesurer: () => ({ ...base.mesurer(), resultat: () => PS3 }) };
    appareils.ajouter({ ...appareil("ps3", "ps3", message("platines.ps3")), calibration });
    const e = new EcranReglages(reglages, null, PERSISTANT, null, appareils);
    const etat = () => ecrit(e.vue().platines?.calibration?.etat);
    expect(etat()).toBe("Platine PS3 : réglages par défaut (pas encore calibrée)");
    e.calibrer();
    e.commencerEtape();
    await e.validerEtape();
    expect(reglages.calibrationPs3).toEqual(PS3);
    expect(etat()).toBe(
      "Platine PS3 : 1 unité = 0,0900 tour/s (horaire), 0,1080 tour/s (antihoraire) · Crossfader de 12 à 1010 · zone morte ±1",
    );
  });

  it("Échap ferme l'écran guidé sans rien garder, et reste sur les Réglages", async () => {
    const { ecran: e, reglages, calibration } = await avecXbox();
    e.calibrer();
    e.commencerEtape();
    expect(e.keydown(touche("Escape"))).toBe(true);
    expect(e.vue().calibration).toBeNull();
    expect(calibration.arretee).toBe(true);
    expect(reglages.calibrations).toEqual({});
    expect(e.keydown(touche("Escape"))).toBe(false);
  });
});
