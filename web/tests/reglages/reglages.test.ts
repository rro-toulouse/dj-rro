// Les réglages du joueur (PRD M16, ticket 4) : offsets de latence, mapping du clavier et volume
// général, lus dans le magasin des réglages avec leur valeur par défaut, et réécrits à chaque
// changement.

import { IDBFactory } from "fake-indexeddb";
import { describe, expect, it } from "vitest";
import { MAPPING_PAR_DEFAUT, remapper } from "../../src/jeu/mapping";
import { Stockage } from "../../src/sauvegarde/stockage";
import { CALIBRATION_WII_PAR_DEFAUT, COTE_GAUCHE } from "../../src/jeu/wii/decodeur";
import { CALIBRATION_PS3_PAR_DEFAUT } from "../../src/jeu/ps3/decodeur";
import { CALIBRATION_XBOX_PAR_DEFAUT } from "../../src/jeu/xbox";
import {
  calibrationsLues,
  gainDuVolume,
  inputDeviceLu,
  platineXboxLue,
  type MagasinReglages,
  ouvrirReglages,
  REGLAGES,
  ReglagesJoueur,
  VOLUME_PAR_DEFAUT,
  volumeLu,
} from "../../src/reglages/reglages";

/** Le magasin des réglages, en mémoire : la façade `Stockage` de #287 en a la même forme. */
function magasin(): MagasinReglages & { valeurs: Map<string, unknown> } {
  const valeurs = new Map<string, unknown>();
  return {
    valeurs,
    reglage: <T>(nom: string, parDefaut: T) => Promise.resolve(valeurs.has(nom) ? (valeurs.get(nom) as T) : parDefaut),
    ecrireReglage: (nom, valeur) => Promise.resolve(void valeurs.set(nom, structuredClone(valeur))),
  };
}

describe("ReglagesJoueur", () => {
  it("prend les valeurs par défaut dans un magasin vide", async () => {
    const r = await ReglagesJoueur.charger(magasin());
    expect(r.offsets).toEqual({ audioUs: 0, videoUs: 0 });
    expect(r.mapping).toEqual(MAPPING_PAR_DEFAUT);
    expect(r.volume).toBe(VOLUME_PAR_DEFAUT);
    expect(VOLUME_PAR_DEFAUT).toBe(100);
  });

  it("garde chaque changement dans le magasin, et le relit au chargement suivant", async () => {
    const m = magasin();
    const r = await ReglagesJoueur.charger(m);
    const mapping = remapper(MAPPING_PAR_DEFAUT, "green", "KeyJ");
    await r.changerOffsets({ audioUs: 7_800, videoUs: -79_900 });
    await r.changerMapping(mapping);
    await r.changerVolume(35);

    expect([...m.valeurs.keys()].sort()).toEqual([REGLAGES.clavier, REGLAGES.offsets, REGLAGES.volume].sort());
    const relu = await ReglagesJoueur.charger(m);
    expect(relu.offsets).toEqual({ audioUs: 7_800, videoUs: -79_900 });
    expect(relu.mapping).toEqual(mapping);
    expect(relu.volume).toBe(35);
  });

  it("garde l'Input Device choisi (PRD M15, ticket 0), automatique par défaut", async () => {
    const m = magasin();
    const r = await ReglagesJoueur.charger(m);
    expect(r.inputDevice).toBeNull();
    await r.changerInputDevice("wii");
    expect(m.valeurs.get(REGLAGES.inputDevice)).toBe("wii");
    expect((await ReglagesJoueur.charger(m)).inputDevice).toBe("wii");
    await r.changerInputDevice(null);
    expect((await ReglagesJoueur.charger(m)).inputDevice).toBeNull();
  });

  it.each([[42], [""], [{ id: "wii" }]])("relit un Input Device illisible (%j) comme automatique", async (brut) => {
    const m = magasin();
    m.valeurs.set(REGLAGES.inputDevice, brut);
    expect((await ReglagesJoueur.charger(m)).inputDevice).toBeNull();
    expect(inputDeviceLu(brut)).toBeNull();
  });

  it("garde la langue (PRD M18), « auto » par défaut et sans migration", async () => {
    const m = magasin();
    const r = await ReglagesJoueur.charger(m);
    expect(r.langue).toBe("auto");
    expect((await ReglagesJoueur.charger(null)).langue).toBe("auto");
    await r.changerLangue("fr");
    expect(m.valeurs.get(REGLAGES.langue)).toBe("fr");
    expect((await ReglagesJoueur.charger(m)).langue).toBe("fr");
    m.valeurs.set(REGLAGES.langue, "klingon");
    expect((await ReglagesJoueur.charger(m)).langue).toBe("auto");
  });

  it("garde la netteté choisie, « auto » par défaut et pour une valeur illisible", async () => {
    const m = magasin();
    const r = await ReglagesJoueur.charger(m);
    expect(r.nettete).toBe("auto");
    expect((await ReglagesJoueur.charger(null)).nettete).toBe("auto");
    await r.changerNettete("moyenne");
    expect(m.valeurs.get(REGLAGES.nettete)).toBe("moyenne");
    expect((await ReglagesJoueur.charger(m)).nettete).toBe("moyenne");
    for (const illisible of ["ultra", 4, null, {}]) {
      m.valeurs.set(REGLAGES.nettete, illisible);
      await r.recharger();
      expect(r.nettete).toBe("auto");
    }
  });

  it("garde la manette déclarée platine Xbox 360 (ADR 0021), aucune par défaut", async () => {
    const m = magasin();
    const r = await ReglagesJoueur.charger(m);
    expect(r.platineXbox).toBeNull();
    await r.changerPlatineXbox(2);
    expect(m.valeurs.get(REGLAGES.platinesXbox)).toEqual([2]);
    expect((await ReglagesJoueur.charger(m)).platineXbox).toBe(2);
    await r.changerPlatineXbox(null);
    expect((await ReglagesJoueur.charger(m)).platineXbox).toBeNull();
  });

  it("de plusieurs manettes déclarées avant l'ADR 0021, garde celle choisie comme Input Device, sinon la première", async () => {
    const m = magasin();
    m.valeurs.set(REGLAGES.platinesXbox, [3, 1]);
    expect((await ReglagesJoueur.charger(m)).platineXbox).toBe(1);
    m.valeurs.set(REGLAGES.inputDevice, "xbox:3");
    expect((await ReglagesJoueur.charger(m)).platineXbox).toBe(3);
    m.valeurs.set(REGLAGES.inputDevice, "xbox:7");
    expect((await ReglagesJoueur.charger(m)).platineXbox).toBe(1);
  });

  it("retient que le joueur a déjà utilisé une platine PS3 (ADR 0018), non par défaut", async () => {
    const m = magasin();
    const r = await ReglagesJoueur.charger(m);
    expect(r.platinePs3Connue).toBe(false);
    await r.retenirPlatinePs3();
    expect((await ReglagesJoueur.charger(m)).platinePs3Connue).toBe(true);
    m.valeurs.set(REGLAGES.platinePs3Connue, "oui");
    expect((await ReglagesJoueur.charger(m)).platinePs3Connue).toBe(false);
  });

  it.each([["0"], [[-1]], [[1.5]], [null], [[0, 0, "1"]]])("relit %j en ne gardant qu'un index de manette", (brut) => {
    expect(platineXboxLue(brut, null)).toBe(Array.isArray(brut) && brut.length === 3 ? 0 : null);
  });

  it("garde la calibration de chaque type de platine (PRD M15, ticket 4), par défaut sans calibration", async () => {
    const m = magasin();
    const r = await ReglagesJoueur.charger(m);
    expect(r.calibrations).toEqual({});
    expect(r.calibrationXbox).toEqual(CALIBRATION_XBOX_PAR_DEFAUT);
    expect(r.calibrationWii).toEqual(CALIBRATION_WII_PAR_DEFAUT);
    expect(r.calibrationPs3).toEqual(CALIBRATION_PS3_PAR_DEFAUT);

    const xbox = { facteur: 0.04, crossfaderMin: -30_000, crossfaderMax: 30_000, zoneMorte: 1 };
    await r.changerCalibration("xbox", xbox);
    expect(r.calibrationXbox).toEqual(xbox);
    const wii = { ...CALIBRATION_WII_PAR_DEFAUT, cote: COTE_GAUCHE };
    await r.changerCalibration("wii", wii);
    const ps3 = { ...CALIBRATION_PS3_PAR_DEFAUT, facteurAntihoraire: 0.108 };
    await r.changerCalibration("ps3", ps3);
    expect(m.valeurs.get(REGLAGES.calibrations)).toEqual({ xbox, wii, ps3 });

    const relu = await ReglagesJoueur.charger(m);
    expect(relu.calibrationXbox).toEqual(xbox);
    expect(relu.calibrationWii).toEqual(wii);
    expect(relu.calibrationPs3).toEqual(ps3);
  });

  it("refuse une calibration qui n'en est pas une, sans toucher à celle gardée", async () => {
    const m = magasin();
    const r = await ReglagesJoueur.charger(m);
    await expect(r.changerCalibration("xbox", { facteur: -1 })).rejects.toThrow(/calibration/);
    expect(r.calibrations).toEqual({});
    expect(m.valeurs.has(REGLAGES.calibrations)).toBe(false);
  });

  it.each([[null], ["x"], [[1]], [{ xbox: { facteur: 0 }, wii: 3, ps3: { zoneMorte: 0 }, midi: {} }]])(
    "relit des calibrations illisibles (%j) sans elles : chaque type reprend sa valeur par défaut",
    (brut) => {
      expect(calibrationsLues(brut)).toEqual({});
    },
  );

  it("relit chaque type de calibration à part : une illisible n'efface pas l'autre", () => {
    const xbox = { facteur: 0.04, crossfaderMin: -30_000, crossfaderMax: 30_000, zoneMorte: 1 };
    expect(calibrationsLues({ xbox, wii: { cote: 9 } })).toEqual({ xbox });
  });

  it("garde la dernière Difficulté choisie, Medium par défaut et sans migration", async () => {
    const m = magasin();
    const r = await ReglagesJoueur.charger(m);
    expect(r.difficulte).toBe(3);
    expect((await ReglagesJoueur.charger(null)).difficulte).toBe(3);
    await r.changerDifficulte(5);
    expect((await ReglagesJoueur.charger(m)).difficulte).toBe(5);
    m.valeurs.set(REGLAGES.difficulte, "expert");
    await r.recharger();
    expect(r.difficulte).toBe(3);
  });

  it("rend les valeurs par défaut pour des valeurs gardées illisibles", async () => {
    const m = magasin();
    m.valeurs.set(REGLAGES.offsets, { audioUs: 1.5, videoUs: 2 });
    m.valeurs.set(REGLAGES.clavier, { green: "Escape" });
    m.valeurs.set(REGLAGES.volume, "fort");
    const r = await ReglagesJoueur.charger(m);
    expect(r.offsets).toEqual({ audioUs: 0, videoUs: 0 });
    expect(r.mapping).toEqual(MAPPING_PAR_DEFAUT);
    expect(r.volume).toBe(VOLUME_PAR_DEFAUT);
  });

  it("fonctionne en mémoire sans magasin (IndexedDB refusée)", async () => {
    const r = await ReglagesJoueur.charger(null);
    await r.changerVolume(10);
    expect(r.volume).toBe(10);
    expect(r.persistants).toBe(false);
  });

  it("garde la valeur en mémoire si le magasin refuse l'écriture", async () => {
    const m = magasin();
    m.ecrireReglage = () => Promise.reject(new DOMException("plein", "QuotaExceededError"));
    const r = await ReglagesJoueur.charger(m);
    await expect(r.changerVolume(20)).rejects.toThrow("plein");
    expect(r.volume).toBe(20);
  });

  it("prévient ses abonnés de chaque changement", async () => {
    const r = await ReglagesJoueur.charger(magasin());
    const vus: number[] = [];
    const desabonner = r.abonner(() => vus.push(r.volume));
    await r.changerVolume(50);
    desabonner();
    await r.changerVolume(60);
    expect(vus).toEqual([50]);
  });
});

describe("ouvrirReglages", () => {
  it("garde les réglages dans IndexedDB : ils survivent à la fermeture de la base", async () => {
    const fabrique = new IDBFactory();
    const r = await ouvrirReglages({ fabrique });
    expect(r.persistants).toBe(true);
    await r.changerVolume(35);
    await r.changerMapping(remapper(MAPPING_PAR_DEFAUT, "euphoria", "KeyK"));
    r.fermer();

    const stockage = await Stockage.ouvrir({ fabrique });
    expect(await stockage.reglage(REGLAGES.volume, null)).toBe(35);
    stockage.fermer();
    const relu = await ouvrirReglages({ fabrique });
    expect(relu.volume).toBe(35);
    expect(relu.mapping.euphoria).toBe("KeyK");
    relu.fermer();
  });

  it("se replie sur des réglages en mémoire si la base ne s'ouvre pas", async () => {
    const refusee = {
      open: () => {
        throw new DOMException("refusé", "SecurityError");
      },
    } as unknown as IDBFactory;
    const r = await ouvrirReglages({ fabrique: refusee });
    expect(r.persistants).toBe(false);
    expect(r.volume).toBe(VOLUME_PAR_DEFAUT);
  });
});

describe("volumeLu", () => {
  it.each([
    [0, 0],
    [100, 100],
    [42, 42],
    [42.6, 43],
    [-5, 0],
    [180, 100],
  ])("%d donne %d %%", (brut, volume) => {
    expect(volumeLu(brut)).toBe(volume);
  });

  it.each([undefined, null, "50", Number.NaN, Number.POSITIVE_INFINITY])("%j donne le volume par défaut", (brut) => {
    expect(volumeLu(brut)).toBe(VOLUME_PAR_DEFAUT);
  });
});

describe("gainDuVolume", () => {
  it("est le gain du GainNode : 0 à 100 % donnent 0 à 1", () => {
    expect(gainDuVolume(0)).toBe(0);
    expect(gainDuVolume(50)).toBe(0.5);
    expect(gainDuVolume(100)).toBe(1);
  });
});

describe("ReglagesJoueur.recharger", () => {
  it("relit le magasin après un import de sauvegarde, et prévient les abonnés", async () => {
    const m = magasin();
    const r = await ReglagesJoueur.charger(m);
    let appels = 0;
    r.abonner(() => appels++);
    m.valeurs.set(REGLAGES.volume, 30);
    m.valeurs.set(REGLAGES.clavier, remapper(MAPPING_PAR_DEFAUT, "green", "KeyJ"));

    await r.recharger();

    expect(r.volume).toBe(30);
    expect(r.mapping).toEqual(remapper(MAPPING_PAR_DEFAUT, "green", "KeyJ"));
    expect(r.offsets).toEqual({ audioUs: 0, videoUs: 0 });
    expect(appels).toBe(1);
  });
});
