// La platine Xbox 360 par l'API Gamepad (PRD M15, ticket 1, CA-1) : les axes et les boutons d'une
// manette simulée donnent les Turntable States attendus (mapping de l'ADR 0018, PlasticBand).

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { utiliserLangue } from "../../src/i18n/i18n.svelte";
import { message, tm } from "../../src/i18n/message";
import { type CiblePlatine, type InputDevice, InputDevices } from "../../src/jeu/input-devices";
import { EcranCalibration } from "../../src/jeu/ecran-calibration";
import {
  CALIBRATION_XBOX_PAR_DEFAUT,
  type CalibrationXbox,
  calibrationXboxLue,
  DecouverteXbox,
  etatDeManette,
  FACTEUR_PLATEAU,
  type Manette,
  type ManetteLue,
  type NavigateurGamepad,
  PlatineXbox,
  type Vibreur,
} from "../../src/jeu/xbox";
import type { EtatPlatine } from "../../src/moteur/commandes";
import { ecrit } from "../i18n/ecrit";

// Les textes sont lus en français, la langue des tests Playwright (PRD M18).
beforeAll(() => utiliserLangue("fr"));
afterAll(() => utiliserLangue("en"));

/** L'axe que Chrome donne pour la valeur XInput brute `brut` (int16) : (2 (brut + 32768) / 65535) − 1. */
const axe = (brut: number) => (2 * (brut + 32768)) / 65535 - 1;

interface Brut {
  /** Plateau gauche (sThumbLX), plateau droit (sThumbLY), molette (sThumbRX), Crossfader (sThumbRY). */
  lx?: number;
  ly?: number;
  rx?: number;
  ry?: number;
  /** Indices des boutons appuyés (A 0, B 1, X 2, Y 3, Back 8, Start 9). */
  appuyes?: number[];
}

/** Une manette au mapping standard de Chrome : les axes Y sont inversés. */
function manette({ lx = 0, ly = 0, rx = 0, ry = 0, appuyes = [] }: Brut = {}): ManetteLue {
  return {
    axes: [axe(lx), axe(-ly), axe(rx), axe(-ry)],
    buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: appuyes.includes(i), value: appuyes.includes(i) ? 1 : 0 })),
  };
}

describe("etatDeManette", () => {
  it("donne le Turntable State au repos pour une platine au repos", () => {
    expect(etatDeManette(manette())).toEqual({ buttons: 0, platterSpeed: 0, crossfader: 0, effectsDial: 0 });
  });

  it("lit Green, Red, Blue et Euphoria sur A, B, X et Y", () => {
    expect(etatDeManette(manette({ appuyes: [0] })).buttons).toBe(1);
    expect(etatDeManette(manette({ appuyes: [1] })).buttons).toBe(2);
    expect(etatDeManette(manette({ appuyes: [2] })).buttons).toBe(4);
    expect(etatDeManette(manette({ appuyes: [3] })).buttons).toBe(8);
    expect(etatDeManette(manette({ appuyes: [0, 2, 3] })).buttons).toBe(13);
    // Start et Back ne sont pas des boutons de Lane.
    expect(etatDeManette(manette({ appuyes: [8, 9] })).buttons).toBe(0);
  });

  it("normalise la Platter Speed depuis ±64 : positive dans le sens horaire, sur l'un ou l'autre plateau", () => {
    expect(etatDeManette(manette({ lx: 64 })).platterSpeed).toBeCloseTo(64 * FACTEUR_PLATEAU, 9);
    expect(etatDeManette(manette({ lx: -10 })).platterSpeed).toBeCloseTo(-10 * FACTEUR_PLATEAU, 9);
    expect(etatDeManette(manette({ ly: 32 })).platterSpeed).toBeCloseTo(32 * FACTEUR_PLATEAU, 9);
    expect(etatDeManette(manette({ ly: -64 })).platterSpeed).toBeCloseTo(-64 * FACTEUR_PLATEAU, 9);
  });

  it("prend le facteur de la calibration", () => {
    const calibration = { ...CALIBRATION_XBOX_PAR_DEFAUT, facteur: 0.1 };
    expect(etatDeManette(manette({ lx: 20 }), calibration).platterSpeed).toBeCloseTo(2, 9);
  });

  it("met à 0 le plateau dans la zone morte de la calibration", () => {
    const calibration = { ...CALIBRATION_XBOX_PAR_DEFAUT, zoneMorte: 2 };
    expect(etatDeManette(manette({ lx: 2 }), calibration).platterSpeed).toBe(0);
    expect(etatDeManette(manette({ ly: 2 }), calibration).platterSpeed).toBe(0);
    expect(etatDeManette(manette({ lx: 3 }), calibration).platterSpeed).toBeCloseTo(3 * FACTEUR_PLATEAU, 9);
  });

  it("ramène les bornes du Crossfader de la calibration à −1 et +1", () => {
    // Bornes en valeur lue (stick droit Y redressé) : le Crossfader ne va que de −20 000 à +24 000.
    const calibration = { ...CALIBRATION_XBOX_PAR_DEFAUT, crossfaderMin: -20_000, crossfaderMax: 24_000 };
    expect(etatDeManette(manette({ ry: 20_000 }), calibration).crossfader).toBeCloseTo(-1, 3);
    expect(etatDeManette(manette({ ry: -24_000 }), calibration).crossfader).toBeCloseTo(1, 3);
    expect(etatDeManette(manette({ ry: -2_000 }), calibration).crossfader).toBeCloseTo(0, 3);
    expect(etatDeManette(manette({ ry: 32_000 }), calibration).crossfader).toBe(-1);
  });

  it("lit le Crossfader sur le stick droit Y, inversé : la gauche est positive", () => {
    expect(etatDeManette(manette({ ry: 32767 })).crossfader).toBeCloseTo(-1, 3);
    expect(etatDeManette(manette({ ry: -32768 })).crossfader).toBeCloseTo(1, 3);
    expect(etatDeManette(manette({ ry: 16384 })).crossfader).toBeCloseTo(-0.5, 3);
  });

  it("lit la molette d'effets sur le stick droit X, qui boucle : [0 ; 1[ en non signé", () => {
    expect(etatDeManette(manette({ rx: 16384 })).effectsDial).toBeCloseTo(0.25, 4);
    expect(etatDeManette(manette({ rx: 32767 })).effectsDial).toBeCloseTo(0.5, 4);
    // −1 en int16 vaut 65535 en non signé : juste avant le tour complet.
    expect(etatDeManette(manette({ rx: -1 })).effectsDial).toBeCloseTo(1, 4);
    expect(etatDeManette(manette({ rx: -1 })).effectsDial).toBeLessThan(1);
  });

  it("supporte une manette sans tous ses axes ni boutons", () => {
    expect(etatDeManette({ axes: [], buttons: [] })).toEqual({ buttons: 0, platterSpeed: 0, crossfader: 0, effectsDial: 0 });
  });
});

/** Un navigateur simulé : des manettes, des frames et des minuteries qu'on fait avancer à la main. */
class FauxNavigateur implements NavigateurGamepad {
  readonly fenetre = new EventTarget();
  manettes: (Manette | null)[] = [null, null, null, null];
  temps = 0;
  private frames = new Map<number, () => void>();
  private minuteries = new Map<number, { rappel: () => void; ms: number; prochain: number }>();
  private suivant = 1;

  getGamepads(): readonly (Manette | null)[] {
    return this.manettes;
  }
  maintenant(): number {
    return this.temps;
  }
  frame(rappel: () => void): number {
    const h = this.suivant++;
    this.frames.set(h, rappel);
    return h;
  }
  annulerFrame(h: number): void {
    this.frames.delete(h);
  }
  minuterie(rappel: () => void, ms: number): number {
    const h = this.suivant++;
    this.minuteries.set(h, { rappel, ms, prochain: this.temps + ms });
    return h;
  }
  arreterMinuterie(h: number): void {
    this.minuteries.delete(h);
  }

  /** Avance de `ms` puis joue une frame. */
  tick(ms = 16): void {
    this.avancer(ms);
    const frames = [...this.frames.values()];
    this.frames.clear();
    for (const f of frames) f();
  }

  /** Avance le temps de `ms`, en jouant les minuteries échues. */
  avancer(ms: number): void {
    const fin = this.temps + ms;
    for (;;) {
      const echue = [...this.minuteries.values()].filter((m) => m.prochain <= fin).sort((a, b) => a.prochain - b.prochain)[0];
      if (!echue) break;
      this.temps = echue.prochain;
      echue.prochain += echue.ms;
      echue.rappel();
    }
    this.temps = fin;
  }

  get framesEnAttente(): number {
    return this.frames.size;
  }

  brancherManette(index: number, brut: Brut = {}, timestamp = this.temps, vibreur: Vibreur | null = null): void {
    const m: Manette = { ...manette(brut), index, id: "Xbox 360 Controller (XInput STANDARD GAMEPAD)", timestamp, vibrationActuator: vibreur };
    const nouvelle = this.manettes[index] === null;
    this.manettes[index] = m;
    if (nouvelle) {
      this.fenetre.dispatchEvent(Object.assign(new Event("gamepadconnected"), { gamepad: m }));
    }
  }

  debrancherManette(index: number): void {
    const m = this.manettes[index];
    this.manettes[index] = null;
    this.fenetre.dispatchEvent(Object.assign(new Event("gamepaddisconnected"), { gamepad: m }));
  }
}

function cible(): CiblePlatine & { etats: EtatPlatine[] } {
  const etats: EtatPlatine[] = [];
  return { etats, input: (e) => void etats.push({ ...e }) };
}

describe("PlatineXbox", () => {
  it("lit la manette à chaque frame et n'envoie le Turntable State que s'il change", () => {
    const nav = new FauxNavigateur();
    nav.brancherManette(1);
    const platine = new PlatineXbox(1, nav);
    const c = cible();
    platine.brancher(c);
    nav.tick();
    nav.tick();
    expect(c.etats).toEqual([]);
    nav.brancherManette(1, { appuyes: [0], lx: 8 });
    nav.tick();
    nav.tick();
    expect(c.etats).toEqual([{ buttons: 1, platterSpeed: 8 * FACTEUR_PLATEAU, crossfader: 0, effectsDial: 0 }]);
    nav.brancherManette(1, {});
    nav.tick();
    expect(c.etats.at(-1)).toEqual({ buttons: 0, platterSpeed: 0, crossfader: 0, effectsDial: 0 });
    expect(c.etats).toHaveLength(2);
  });

  it("prend la calibration à chaque lecture : elle s'applique à chaud", () => {
    const nav = new FauxNavigateur();
    nav.brancherManette(0, { lx: 10 });
    let calibration: CalibrationXbox = { ...CALIBRATION_XBOX_PAR_DEFAUT, facteur: 0.1 };
    const c = cible();
    new PlatineXbox(0, nav, () => calibration).brancher(c);
    nav.tick();
    calibration = { ...calibration, facteur: 0.2 };
    nav.tick();
    expect(c.etats.map((e) => e.platterSpeed)).toEqual([1, 2]);
  });

  it("arrête sa boucle au débranchement", () => {
    const nav = new FauxNavigateur();
    nav.brancherManette(0);
    const c = cible();
    const debrancher = new PlatineXbox(0, nav).brancher(c);
    nav.tick();
    debrancher();
    expect(nav.framesEnAttente).toBe(0);
    nav.brancherManette(0, { appuyes: [1] });
    nav.tick();
    expect(c.etats).toEqual([]);
  });

  it("n'envoie rien tant que la manette manque, et continue de la guetter", () => {
    const nav = new FauxNavigateur();
    const c = cible();
    new PlatineXbox(2, nav).brancher(c);
    nav.tick();
    expect(c.etats).toEqual([]);
    nav.brancherManette(2, { appuyes: [3] });
    nav.tick();
    expect(c.etats).toEqual([{ buttons: 8, platterSpeed: 0, crossfader: 0, effectsDial: 0 }]);
  });

  it("mesure l'âge des échantillons et la cadence réelle des mises à jour, sans les compenser", () => {
    const nav = new FauxNavigateur();
    nav.brancherManette(0);
    const platine = new PlatineXbox(0, nav);
    platine.brancher(cible());
    expect(platine.mesures()).toBe("Xbox : aucun échantillon");
    // Un nouvel échantillon toutes les 8 ms, vu 4 ms après son horodatage.
    for (let i = 0; i < 10; i++) {
      nav.avancer(4);
      nav.brancherManette(0, { lx: i % 2 }, nav.temps);
      nav.tick(4);
    }
    expect(platine.mesures()).toBe("Xbox : âge p50 4,0 ms · p99 4,0 ms · 125 Hz");
  });
});

describe("Lumière d'Euphoria de la platine Xbox", () => {
  function vibreur() {
    const appels: string[] = [];
    const v: Vibreur = {
      playEffect: (type, p) => {
        appels.push(`${type} ${p.duration} ${p.strongMagnitude} ${p.weakMagnitude}`);
        return Promise.resolve("complete");
      },
      reset: () => {
        appels.push("reset");
        return Promise.resolve("complete");
      },
    };
    return { v, appels };
  }

  it("s'allume par le moteur droit (faible) et reste allumée", () => {
    const nav = new FauxNavigateur();
    const { v, appels } = vibreur();
    nav.brancherManette(0, {}, 0, v);
    const platine = new PlatineXbox(0, nav);
    platine.eclairer("allumee");
    nav.avancer(2_000);
    expect(appels[0]).toBe("dual-rumble 1000 0 1");
    expect(appels.every((a) => a === "dual-rumble 1000 0 1")).toBe(true);
    // Rafraîchie avant la fin de chaque effet.
    expect(appels.length).toBeGreaterThanOrEqual(3);
  });

  it("clignote pendant l'Euphoria, puis s'éteint et ne rappelle plus rien", () => {
    const nav = new FauxNavigateur();
    const { v, appels } = vibreur();
    nav.brancherManette(0, {}, 0, v);
    const platine = new PlatineXbox(0, nav);
    platine.eclairer("clignotante");
    nav.avancer(1_000);
    expect(appels.slice(0, 4)).toEqual(["dual-rumble 250 0 1", "reset", "dual-rumble 250 0 1", "reset"]);
    platine.eclairer("eteinte");
    const n = appels.length;
    expect(appels.at(-1)).toBe("reset");
    nav.avancer(2_000);
    expect(appels).toHaveLength(n);
  });

  it("est abandonnée sans bruit si l'API manque ou refuse", () => {
    const nav = new FauxNavigateur();
    nav.brancherManette(0);
    const sans = new PlatineXbox(0, nav);
    expect(() => sans.eclairer("allumee")).not.toThrow();
    nav.avancer(1_000);
    const refus: Vibreur = {
      playEffect: () => {
        throw new DOMException("non", "NotSupportedError");
      },
      reset: () => Promise.reject(new Error("non")),
    };
    nav.brancherManette(1, {}, 0, refus);
    const refusee = new PlatineXbox(1, nav);
    expect(() => refusee.eclairer("clignotante")).not.toThrow();
    expect(() => nav.avancer(1_000)).not.toThrow();
    expect(() => refusee.eclairer("eteinte")).not.toThrow();
  });
});

describe("DecouverteXbox", () => {
  function registre() {
    const appareils = new Map<string, InputDevice>();
    return {
      appareils,
      ajouter: (a: InputDevice) => void appareils.set(a.id, a),
      retirer: (id: string) => void appareils.delete(id),
    };
  }

  it("n'ajoute que les manettes déclarées comme platines, branchées ou non", () => {
    const nav = new FauxNavigateur();
    nav.brancherManette(0);
    const r = registre();
    const decouverte = new DecouverteXbox(nav, [1]);
    decouverte.source(r);
    expect([...r.appareils.keys()]).toEqual(["xbox:1"]);
    const platine = r.appareils.get("xbox:1")!;
    expect(platine.type).toBe("xbox");
    expect(tm(platine.nom)).toBe("Platine Xbox 360 (manette n°2)");
    expect(platine.connecte).toBe(false);
  });

  it("suit les connexions et les déconnexions de la manette déclarée", () => {
    const nav = new FauxNavigateur();
    const r = registre();
    new DecouverteXbox(nav, [0]).source(r);
    const platine = r.appareils.get("xbox:0")!;
    const vus: boolean[] = [];
    platine.surConnexion((c) => vus.push(c));
    nav.brancherManette(0);
    expect(platine.connecte).toBe(true);
    nav.debrancherManette(0);
    expect(platine.connecte).toBe(false);
    expect(vus).toEqual([true, false]);
  });

  it("liste les manettes connectées, déclarées ou non, pour les Réglages", () => {
    const nav = new FauxNavigateur();
    nav.brancherManette(0);
    nav.brancherManette(2);
    const decouverte = new DecouverteXbox(nav, [2]);
    expect(decouverte.manettes()).toEqual([
      { index: 0, id: "Xbox 360 Controller (XInput STANDARD GAMEPAD)", platine: false },
      { index: 2, id: "Xbox 360 Controller (XInput STANDARD GAMEPAD)", platine: true },
    ]);
  });

  it("ajoute et retire les platines quand la déclaration change, et s'arrête", () => {
    const nav = new FauxNavigateur();
    nav.brancherManette(0);
    const r = registre();
    const decouverte = new DecouverteXbox(nav, []);
    const arreter = decouverte.source(r);
    decouverte.declarer([0]);
    expect(r.appareils.get("xbox:0")?.connecte).toBe(true);
    decouverte.declarer([]);
    expect(r.appareils.size).toBe(0);
    arreter();
    decouverte.declarer([3]);
    nav.brancherManette(3);
    expect(r.appareils.size).toBe(0);
  });

  it("branche une platine déclarée dans le registre : elle devient l'Input Device actif", () => {
    const nav = new FauxNavigateur();
    nav.brancherManette(0);
    const clavier: InputDevice = {
      type: "clavier",
      id: "clavier",
      nom: message("platines.clavier"),
      connecte: true,
      surConnexion: () => () => {},
      brancher: () => () => {},
    };
    const appareils = new InputDevices(clavier);
    appareils.ajouterSource(new DecouverteXbox(nav, [0]).source);
    expect(appareils.actif.id).toBe("xbox:0");
  });
});

describe("Calibration de la platine Xbox 360 (PRD M15, ticket 4)", () => {
  it("relit une calibration gardée, et refuse ce qui ne peut pas en être une", () => {
    const bonne = { facteur: 0.03, crossfaderMin: -30_000, crossfaderMax: 31_000, zoneMorte: 2 };
    expect(calibrationXboxLue(bonne)).toEqual(bonne);
    expect(calibrationXboxLue({ ...bonne, autre: 1 })).toEqual(bonne);
    for (const mauvaise of [
      null,
      "x",
      { ...bonne, facteur: 0 },
      { ...bonne, facteur: Number.NaN },
      { ...bonne, crossfaderMin: 31_000 },
      { ...bonne, crossfaderMax: 40_000 },
      { ...bonne, zoneMorte: -1 },
      { ...bonne, zoneMorte: 65 },
    ]) {
      expect(calibrationXboxLue(mauvaise), JSON.stringify(mauvaise)).toBeNull();
    }
    expect(calibrationXboxLue(CALIBRATION_XBOX_PAR_DEFAUT)).toEqual(CALIBRATION_XBOX_PAR_DEFAUT);
  });

  it("la calibration par défaut ne change rien au mapping", () => {
    expect(CALIBRATION_XBOX_PAR_DEFAUT.facteur).toBe(FACTEUR_PLATEAU);
    const m = manette({ lx: 12, ry: 16384, rx: 5 });
    expect(etatDeManette(m, CALIBRATION_XBOX_PAR_DEFAUT)).toEqual(etatDeManette(m));
  });

  it("déclare ses étapes : repos, Crossfader, 5 tours", () => {
    const nav = new FauxNavigateur();
    const platine = new PlatineXbox(0, nav);
    expect(platine.calibration.etapes.map((e) => e.id)).toEqual(["repos", "crossfader", "tours"]);
  });

  /** Joue `n` frames de 10 ms, la manette donnant `brut(i)` à la i-ième. */
  function frames(nav: FauxNavigateur, n: number, brut: (i: number) => Brut): void {
    for (let i = 0; i < n; i++) {
      nav.brancherManette(0, brut(i), nav.temps);
      nav.tick(10);
    }
  }

  it("CA-8 : l'écran produit la calibration attendue sur des étapes scriptées", async () => {
    const nav = new FauxNavigateur();
    nav.brancherManette(0);
    const platine = new PlatineXbox(0, nav);
    const gardees: unknown[] = [];
    const ecran = new EcranCalibration(platine.nom, platine.calibration, async (c) => void gardees.push(c));

    // Repos : le plateau tremble de ±2 sans qu'on y touche.
    ecran.commencer();
    frames(nav, 50, (i) => ({ lx: [0, 2, -1, -2][i % 4] }));
    expect(ecrit(ecran.vue().apercu)).toBe("Plateau au repos : ±2");
    ecran.valider();

    // Crossfader : d'un bout à l'autre, une course qui ne va pas jusqu'aux bornes de l'axe.
    ecran.commencer();
    frames(nav, 60, (i) => ({ ry: -30_000 + i * 1_000 }));
    ecran.valider();

    // 5 tours dans le sens horaire : 50 unités pendant 4 s, après une frame au repos.
    ecran.commencer();
    frames(nav, 1, () => ({}));
    frames(nav, 400, () => ({ lx: 50 }));
    await ecran.valider();

    expect(ecran.vue().etat).toBe("fini");
    expect(gardees).toHaveLength(1);
    const c = gardees[0] as CalibrationXbox;
    expect(c.zoneMorte).toBe(2);
    expect(c.crossfaderMin).toBe(-29_000);
    expect(c.crossfaderMax).toBe(30_000);
    expect(c.facteur).toBeCloseTo(5 / 200, 6);
    expect(ecrit(ecran.vue().resultat)).toBe("1 unité = 0,0250 tour/s · Crossfader de −29000 à 30000 · zone morte ±2");
    // La mesure ne lit plus la manette.
    expect(nav.framesEnAttente).toBe(0);
  });

  it("fait refaire une étape dont la mesure ne suffit pas", () => {
    const nav = new FauxNavigateur();
    nav.brancherManette(0);
    const ecran = new EcranCalibration(message("platines.xbox", { n: 1 }), new PlatineXbox(0, nav).calibration, async () => {});

    ecran.commencer();
    ecran.valider();
    expect(ecrit(ecran.vue().erreur)).toBe("La platine ne répond pas : vérifie qu'elle est allumée, puis recommence.");
    ecran.commencer();
    frames(nav, 20, (i) => ({ lx: i === 5 ? 30 : 0 }));
    ecran.valider();
    expect(ecrit(ecran.vue().erreur)).toBe("Le plateau a bougé : n'y touche pas pendant cette étape.");
    ecran.commencer();
    frames(nav, 20, () => ({}));
    ecran.valider();

    ecran.commencer();
    frames(nav, 20, (i) => ({ ry: i * 100 }));
    ecran.valider();
    expect(ecrit(ecran.vue().erreur)).toBe("Le Crossfader n'a pas fait sa course : pousse-le d'un bout à l'autre.");
    ecran.commencer();
    frames(nav, 20, (i) => ({ ry: i % 2 ? 30_000 : -30_000 }));
    ecran.valider();

    ecran.commencer();
    frames(nav, 20, () => ({}));
    ecran.valider();
    expect(ecrit(ecran.vue().erreur)).toBe("Le plateau n'a pas tourné : fais 5 tours complets dans le sens horaire.");
    expect(ecran.vue().etat).toBe("consigne");
  });
});
