// Seam : PlatinePs3, l'Input Device `ps3` (ADR 0018), sur un faux dongle (e2e/faux-hid-ps3.ts) qui
// rejoue les captures de la vraie platine, et le vrai décodeur de rro_web.wasm. Le dongle envoie des
// rapports même platine éteinte : c'est le décodeur qui dit si elle est connectée.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { installerFauxHidPs3 } from "../../e2e/faux-hid-ps3";
import type { AppareilHid } from "../../src/jeu/hid";
import { DecodeurPs3 } from "../../src/jeu/ps3/decodeur";
import { PlatinePs3 } from "../../src/jeu/ps3/platine";
import type { EtatPlatine } from "../../src/moteur/commandes";
import { utiliserLangue } from "../../src/i18n/i18n.svelte";
import { capturePs3 } from "./ps3-aide";
import { moduleRro } from "./wii-aide";

beforeAll(() => utiliserLangue("fr"));
afterAll(() => utiliserLangue("en"));

async function ouverte() {
  const faux = installerFauxHidPs3({ autorise: true, installer: false });
  const platine = new PlatinePs3(() => DecodeurPs3.creer(moduleRro()));
  const connexions: boolean[] = [];
  platine.surConnexion((c) => connexions.push(c));
  const etats: EtatPlatine[] = [];
  const ok = await platine.ouvrir(faux.dongle as unknown as AppareilHid);
  const debrancher = platine.brancher({ input: (e) => void etats.push({ ...e }) });
  return { faux, platine, ok, connexions, etats, debrancher };
}

describe("PlatinePs3", () => {
  it("n'est connectée qu'au premier rapport d'une platine allumée", async () => {
    const { faux, platine, ok, connexions, etats } = await ouverte();
    expect(ok).toBe(true);
    expect(platine.type).toBe("ps3");
    expect(platine.ouvert).toBe(true);
    await faux.rejouer(capturePs3("eteinte"), "immediat");
    expect(platine.connecte).toBe(false);
    expect(etats).toEqual([]);
    await faux.rejouer(capturePs3("repos").slice(0, 3), "immediat");
    expect(connexions).toEqual([true]);
    expect(etats).toHaveLength(3);
  });

  it("pousse un Turntable State par rapport : sens du plateau, course du Crossfader, boutons", async () => {
    const { faux, etats, debrancher } = await ouverte();
    const horaire = capturePs3("platine-horaire");
    await faux.rejouer(horaire, "immediat");
    expect(etats).toHaveLength(horaire.length);
    expect(Math.max(...etats.map((e) => e.platterSpeed))).toBeGreaterThan(0.5);
    etats.length = 0;
    await faux.rejouer(capturePs3("platine-antihoraire"), "immediat");
    expect(Math.min(...etats.map((e) => e.platterSpeed))).toBeLessThan(-0.5);
    etats.length = 0;
    await faux.rejouer(capturePs3("crossfader"), "immediat");
    expect(Math.min(...etats.map((e) => e.crossfader))).toBe(-1);
    expect(Math.max(...etats.map((e) => e.crossfader))).toBe(1);
    etats.length = 0;
    await faux.rejouer(capturePs3("boutons"), "immediat");
    // Vert, bleu, Euphoria, plus, moins : le rouge n'est jamais envoyé par cette platine.
    const vus = new Set(etats.map((e) => e.buttons));
    for (const bit of [1, 4, 8, 16, 32]) {
      expect(vus.has(bit), `bit ${bit}`).toBe(true);
    }

    debrancher();
    etats.length = 0;
    await faux.rejouer(horaire.slice(0, 3), "immediat");
    expect(etats).toEqual([]);
  });

  it("se déconnecte quand la platine s'éteint, puis revient seule quand elle se rallume", async () => {
    const { faux, platine, connexions } = await ouverte();
    await faux.rejouer(capturePs3("repos"), "immediat");
    await faux.rejouer(capturePs3("eteinte"), "immediat");
    expect(platine.connecte).toBe(false);
    expect(platine.ouvert).toBe(true);
    await faux.rejouer(capturePs3("repos"), "immediat");
    expect(connexions).toEqual([true, false, true]);
  });

  it("se déconnecte quand le dongle part, et n'en lit plus rien", async () => {
    const { faux, platine, connexions } = await ouverte();
    await faux.rejouer(capturePs3("repos").slice(0, 3), "immediat");
    platine.deconnecter();
    await faux.rejouer(capturePs3("repos").slice(0, 3), "immediat");
    expect(platine.ouvert).toBe(false);
    expect(connexions).toEqual([true, false]);
  });

  it("dit pourquoi le dongle ne s'ouvre pas", async () => {
    const faux = installerFauxHidPs3({ autorise: true, installer: false });
    faux.refuserOuverture = true;
    const platine = new PlatinePs3(() => DecodeurPs3.creer(moduleRro()));
    expect(await platine.ouvrir(faux.dongle as unknown as AppareilHid)).toBe(false);
    expect(platine.ouvert).toBe(false);
    expect(platine.erreur).toMatch(/Failed to open/);
  });
});
