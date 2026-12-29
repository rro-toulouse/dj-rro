// Seam : la calibration de la platine PS3 (ADR 0018) par l'écran guidé, sur le faux dongle qui rejoue
// les captures de la vraie platine : repos, Crossfader, puis 5 tours dans chaque sens. Les octets sont
// mesurés par le calibreur de Rust (`rro_ps3_calibrator_*` de rro_web.wasm).

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { installerFauxHidPs3, type LigneFauxHidPs3 } from "../../e2e/faux-hid-ps3";
import { EcranCalibration } from "../../src/jeu/ecran-calibration";
import type { AppareilHid } from "../../src/jeu/hid";
import { CalibreurPs3, calibrationPs3Lue } from "../../src/jeu/ps3/calibration";
import { CALIBRATION_PS3_PAR_DEFAUT, type CalibrationPs3, DecodeurPs3 } from "../../src/jeu/ps3/decodeur";
import { PlatinePs3 } from "../../src/jeu/ps3/platine";
import type { EtatPlatine } from "../../src/moteur/commandes";
import { utiliserLangue } from "../../src/i18n/i18n.svelte";
import { ecrit } from "../i18n/ecrit";
import { capturePs3 } from "./ps3-aide";
import { moduleRro } from "./wii-aide";

beforeAll(() => utiliserLangue("fr"));
afterAll(() => utiliserLangue("en"));

async function guidee() {
  const faux = installerFauxHidPs3({ autorise: true, installer: false });
  const module = moduleRro();
  let calibration: CalibrationPs3 = CALIBRATION_PS3_PAR_DEFAUT;
  const platine = new PlatinePs3((c) => DecodeurPs3.creer(module, c), {
    calibration: () => calibration,
    creerCalibreur: () => CalibreurPs3.creer(module),
  });
  await platine.ouvrir(faux.dongle as unknown as AppareilHid);
  const gardees: CalibrationPs3[] = [];
  const ecran = new EcranCalibration(platine.nom, platine.calibration!, async (c) => {
    calibration = c;
    gardees.push(c);
  });
  /** Une étape entière, sur une capture ; renvoie l'erreur affichée. */
  const etape = async (lignes: string | LigneFauxHidPs3[]) => {
    ecran.commencer();
    await faux.rejouer(typeof lignes === "string" ? capturePs3(lignes) : lignes, "immediat");
    await ecran.valider();
    const { erreur } = ecran.vue();
    return erreur && ecrit(erreur);
  };
  return { faux, platine, ecran, etape, gardees };
}

/** Un rapport au repos, au plateau et au Crossfader près. */
function rapports(n: number, plateau: number, crossfader = 300): LigneFauxHidPs3[] {
  return Array.from({ length: n }, (_, i) => {
    const data = new Array<number>(27).fill(0);
    data[5] = 0x80;
    data[6] = plateau;
    data[19] = 0x98;
    data[21] = crossfader & 0xff;
    data[22] = crossfader >> 8;
    return { tUs: i * 10_000, data };
  });
}

describe("calibrationPs3Lue", () => {
  it("relit une calibration gardée, et refuse ce que le décodeur refuserait", () => {
    const bonne: CalibrationPs3 = {
      facteurHoraire: 0.09,
      facteurAntihoraire: 0.108,
      crossfaderMin: 12,
      crossfaderMax: 1010,
      zoneMorte: 1,
    };
    expect(calibrationPs3Lue(bonne)).toEqual(bonne);
    for (const mauvaise of [
      undefined,
      null,
      [],
      { ...bonne, facteurHoraire: 0 },
      { ...bonne, facteurAntihoraire: "0.1" },
      { ...bonne, facteurAntihoraire: Infinity },
      { ...bonne, crossfaderMin: 1010 },
      { ...bonne, crossfaderMax: 1024 },
      { ...bonne, crossfaderMin: 0.5 },
      { ...bonne, zoneMorte: -1 },
      { ...bonne, zoneMorte: 256 },
    ]) {
      expect(calibrationPs3Lue(mauvaise), JSON.stringify(mauvaise)).toBeNull();
    }
  });
});

describe("Calibration de la platine PS3", () => {
  it("sur les captures, donne une échelle par sens et des bornes en deçà du bruit des butées", async () => {
    const { ecran, etape, gardees } = await guidee();
    expect(await etape("repos")).toBeNull();
    expect(await etape("crossfader")).toBeNull();
    expect(await etape("platine-horaire")).toBeNull();
    expect(await etape("platine-antihoraire")).toBeNull();

    // 5 tours pour 55,7 et 46,3 unités·s (docs/hardware/ps3-webhid.md) ; Crossfader vu de 0 à 1022.
    const [c] = gardees;
    expect(c.facteurHoraire).toBeCloseTo(5 / 55.7, 3);
    expect(c.facteurAntihoraire).toBeCloseTo(5 / 46.3, 3);
    expect(c).toMatchObject({ crossfaderMin: 12, crossfaderMax: 1010, zoneMorte: 0 });
    expect(ecran.vue().etat).toBe("fini");
    expect(ecrit(ecran.vue().resultat)).toBe(
      "1 unité = 0,0898 tour/s (horaire), 0,1079 tour/s (antihoraire) · Crossfader de 12 à 1010 · zone morte ±0",
    );
  });

  it("s'applique à chaud : la platine compte alors 5 tours dans chaque sens, et le Crossfader tient ses butées", async () => {
    const { faux, platine, etape } = await guidee();
    for (const nom of ["repos", "crossfader", "platine-horaire", "platine-antihoraire"]) {
      await etape(nom);
    }
    const etats: EtatPlatine[] = [];
    platine.brancher({ input: (e) => void etats.push({ ...e }) });
    const tours = async (nom: string) => {
      etats.length = 0;
      const lignes = capturePs3(nom);
      await faux.rejouer(lignes, "immediat");
      return lignes.slice(1).reduce((s, l, i) => s + (etats[i + 1].platterSpeed * (l.tUs - lignes[i].tUs)) / 1e6, 0);
    };
    expect(await tours("platine-horaire")).toBeCloseTo(5, 1);
    expect(await tours("platine-antihoraire")).toBeCloseTo(-5, 1);
    // Capture au repos : le Crossfader est contre la butée de droite, qui tremble.
    etats.length = 0;
    await faux.rejouer(capturePs3("repos"), "immediat");
    expect(new Set(etats.map((e) => e.crossfader))).toEqual(new Set([1]));
  });

  it("dit pourquoi une étape est à refaire", async () => {
    const { ecran, etape } = await guidee();
    expect(await etape("eteinte")).toMatch(/ne répond pas/);
    expect(await etape(rapports(20, 0x88))).toMatch(/Le plateau a bougé/);
    expect(await etape(rapports(20, 0x81))).toBeNull();
    expect(await etape("repos")).toMatch(/n'a pas fait sa course/);
    expect(await etape("crossfader")).toBeNull();
    expect(await etape("repos")).toBe("Le plateau n'a pas tourné : fais 5 tours complets dans le sens horaire.");
    expect(await etape("platine-antihoraire")).toMatch(/dans l'autre sens/);
    expect(await etape("platine-horaire")).toBeNull();
    expect(ecrit(ecran.vue().etape)).toBe("Étape 4 sur 4 : 5 tours, sens antihoraire");
    expect(await etape("repos")).toBe("Le plateau n'a pas tourné : fais 5 tours complets dans le sens antihoraire.");
    expect(await etape("platine-horaire")).toMatch(/dans l'autre sens/);
    expect(ecran.vue().etat).toBe("consigne");
  });

  it("montre ce que la platine envoie pendant chaque étape", async () => {
    const { faux, ecran } = await guidee();
    const apercu = () => ecrit(ecran.vue().apercu);
    ecran.commencer();
    expect(apercu()).toMatch(/En attente/);
    await faux.rejouer(rapports(20, 0x81), "immediat");
    expect(apercu()).toBe("Plateau au repos : ±1");
    await ecran.valider();
    ecran.commencer();
    await faux.rejouer(capturePs3("crossfader"), "immediat");
    expect(apercu()).toBe("Crossfader : de 0 à 1022");
    await ecran.valider();
    ecran.commencer();
    await faux.rejouer(capturePs3("platine-horaire"), "immediat");
    expect(apercu()).toMatch(/^Plateau : [45]\d unités cumulées$/);
  });

  it("n'écoute plus la platine une fois annulée", async () => {
    const { faux, ecran, gardees } = await guidee();
    ecran.commencer();
    ecran.annuler();
    await faux.rejouer(capturePs3("repos").slice(0, 3), "immediat");
    expect(gardees).toEqual([]);
  });
});
