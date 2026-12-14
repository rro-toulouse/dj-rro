// Seam : la calibration de la platine Wii (PRD M15, ticket 4, #325), par le calibreur de Rust
// (`rro_wii_calibrator_*` de rro_web.wasm, wii/calibration.rs), comme `rro-cli wii-calibrate` : côté
// monté, bornes du Crossfader et tours par tick sur 5 tours guidés. Les captures WebHID de M10 sont
// les étapes scriptées.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { installerFauxHid } from "../../e2e/faux-hid";
import { EcranCalibration } from "../../src/jeu/ecran-calibration";
import type { CiblePlatine } from "../../src/jeu/input-devices";
import { CalibreurWii, calibrationWiiLue } from "../../src/jeu/wii/calibration";
import { CALIBRATION_WII_PAR_DEFAUT, type CalibrationWii, COTE_DROIT, COTE_GAUCHE, DecodeurWii } from "../../src/jeu/wii/decodeur";
import type { AppareilHid } from "../../src/jeu/wii/hid";
import { PlatineWii } from "../../src/jeu/wii/platine";
import type { EtatPlatine } from "../../src/moteur/commandes";
import { utiliserLangue } from "../../src/i18n/i18n.svelte";
import { ecrit } from "../i18n/ecrit";
import { capture, donnees32, moduleRro } from "./wii-aide";

// Les textes sont lus en français, la langue des tests Playwright (PRD M18).
beforeAll(() => utiliserLangue("fr"));
afterAll(() => utiliserLangue("en"));

/** Un calibreur qui a reçu la capture `nom`, rapport par rapport. */
function calibreur(nom: string): CalibreurWii {
  const c = CalibreurWii.creer(moduleRro());
  for (const l of capture(nom)) {
    c.pousser(0x32, donnees32(l.ext));
  }
  return c;
}

/** Une platine ouverte sur une fausse Wiimote, avec sa calibration lue par `calibration`. */
async function ouverte(calibration: () => CalibrationWii = () => CALIBRATION_WII_PAR_DEFAUT) {
  const faux = installerFauxHid({ autorisee: true, installer: false });
  const module = moduleRro();
  const platine = new PlatineWii((c) => DecodeurWii.creer(module, c), {
    calibration,
    creerCalibreur: () => CalibreurWii.creer(module),
  });
  expect(await platine.ouvrir(faux.wiimote as unknown as AppareilHid)).toBe(true);
  return { faux, platine };
}

function cible(): CiblePlatine & { etats: EtatPlatine[] } {
  const etats: EtatPlatine[] = [];
  return { etats, input: (e) => void etats.push({ ...e }) };
}

describe("calibrationWiiLue", () => {
  it("relit une calibration gardée, et refuse ce qui ne peut pas en être une", () => {
    const bonne: CalibrationWii = { cote: COTE_GAUCHE, crossfaderMin: 1, crossfaderMax: 14, turnsPerTick: 0.0012 };
    expect(calibrationWiiLue(bonne)).toEqual(bonne);
    expect(calibrationWiiLue(CALIBRATION_WII_PAR_DEFAUT)).toEqual(CALIBRATION_WII_PAR_DEFAUT);
    for (const mauvaise of [
      undefined,
      [],
      { ...bonne, cote: 2 },
      { ...bonne, crossfaderMin: 14 },
      { ...bonne, crossfaderMax: 16 },
      { ...bonne, crossfaderMin: 0.5 },
      { ...bonne, turnsPerTick: 0 },
      { ...bonne, turnsPerTick: "1" },
    ]) {
      expect(calibrationWiiLue(mauvaise), JSON.stringify(mauvaise)).toBeNull();
    }
  });
});

describe("CalibreurWii", () => {
  it("donne le côté qui tourne, ou rien au repos", () => {
    expect(calibreur("platine-horaire").cote()).toBe(COTE_DROIT);
    expect(calibreur("repos").cote()).toBeNull();
  });

  it("donne les bornes du Crossfader, ou rien s'il n'a pas bougé", () => {
    expect(calibreur("crossfader").crossfader()).toEqual({ min: 0, max: 15 });
    expect(calibreur("repos").crossfader()).toBeNull();
  });

  it("donne les tours par tick pour 5 tours du côté monté", () => {
    const c = calibreur("platine-antihoraire");
    const tpt = c.toursParTick(COTE_DROIT, 5);
    expect(tpt).toBeGreaterThan(0);
    expect(c.toursParTick(COTE_GAUCHE, 5)).toBeNull();
  });

  it("oublie ses rapports quand une étape recommence, et ignore les rapports sans extension", () => {
    const c = calibreur("platine-horaire");
    c.vider();
    expect(c.cote()).toBeNull();
    c.pousser(0x20, new Uint8Array([0, 0, 0x02, 0, 0, 0x80]));
    expect(c.crossfader()).toBeNull();
    c.liberer();
    c.liberer();
  });
});

describe("Calibration de la platine Wii", () => {
  it("déclare ses étapes : Crossfader, puis 5 tours", async () => {
    const { platine } = await ouverte();
    expect(platine.calibration?.etapes.map((e) => e.id)).toEqual(["crossfader", "tours"]);
  });

  it("CA-8 : l'écran produit la calibration attendue sur les captures, étape par étape", async () => {
    const { faux, platine } = await ouverte();
    const gardees: unknown[] = [];
    const ecran = new EcranCalibration(platine.nom, platine.calibration!, async (c) => void gardees.push(c));

    // Ce qui arrive avant « Commencer » ne compte pas.
    await faux.rejouer(capture("platine-antihoraire"), "immediat");
    ecran.commencer();
    await faux.rejouer(capture("crossfader"), "immediat");
    expect(ecrit(ecran.vue().apercu)).toBe("Crossfader : de 0 à 15");
    ecran.valider();
    expect(ecran.vue().erreur).toBeNull();

    ecran.commencer();
    await faux.rejouer(capture("platine-horaire"), "immediat");
    await ecran.valider();

    const attendu = calibreur("platine-horaire").toursParTick(COTE_DROIT, 5)!;
    expect(gardees).toEqual([{ cote: COTE_DROIT, crossfaderMin: 0, crossfaderMax: 15, turnsPerTick: attendu }]);
    expect(ecran.vue().etat).toBe("fini");
    expect(ecrit(ecran.vue().resultat)).toMatch(/^Platine à droite · Crossfader de 0 à 15 · \d+ crans par tour$/);
  });

  it("fait refaire une étape dont la mesure ne suffit pas", async () => {
    const { faux, platine } = await ouverte();
    const ecran = new EcranCalibration(platine.nom, platine.calibration!, async () => {});
    ecran.commencer();
    await faux.rejouer(capture("repos"), "immediat");
    ecran.valider();
    expect(ecrit(ecran.vue().erreur)).toBe("Le Crossfader n'a pas bougé : pousse-le d'un bout à l'autre.");
    ecran.commencer();
    await faux.rejouer(capture("crossfader"), "immediat");
    ecran.valider();
    ecran.commencer();
    await faux.rejouer(capture("repos"), "immediat");
    ecran.valider();
    expect(ecrit(ecran.vue().erreur)).toBe("Le plateau n'a pas tourné : fais 5 tours complets dans le sens horaire.");
  });

  it("applique une nouvelle calibration à chaud, sans rouvrir la Wiimote", async () => {
    let calibration = CALIBRATION_WII_PAR_DEFAUT;
    const { faux, platine } = await ouverte(() => calibration);
    const c = cible();
    platine.brancher(c);
    const lignes = capture("platine-horaire");
    await faux.rejouer(lignes, "immediat");
    const avant = Math.max(...c.etats.map((e) => e.platterSpeed));
    c.etats.length = 0;

    calibration = { ...CALIBRATION_WII_PAR_DEFAUT, turnsPerTick: CALIBRATION_WII_PAR_DEFAUT.turnsPerTick * 2 };
    const envoyes = faux.envoyes.length;
    await faux.rejouer(lignes, "immediat");
    const apres = Math.max(...c.etats.map((e) => e.platterSpeed));
    expect(apres).toBeCloseTo(avant * 2, 3);
    expect(faux.envoyes.length).toBe(envoyes);
  });
});
