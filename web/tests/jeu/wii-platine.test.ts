// Seam : PlatineWii, l'Input Device `wii` (PRD M15, ticket 3), sur un faux `navigator.hid` qui
// répond comme la Wiimote (e2e/faux-hid.ts) et le vrai décodeur de rro_web.wasm. Le transport est
// celui du prototype M10 : init de rro-adapters (0x15 compris), relance du mode 0x32 sur un rapport
// 0x20, rejet de `sendReport` traité comme une déconnexion, LED d'Euphoria en 0xA400FB.

import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { installerFauxHid } from "../../e2e/faux-hid";
import type { CiblePlatine } from "../../src/jeu/input-devices";
import { DecodeurWii } from "../../src/jeu/wii/decodeur";
import type { AppareilHid } from "../../src/jeu/wii/hid";
import { PlatineWii } from "../../src/jeu/wii/platine";
import type { EtatPlatine } from "../../src/moteur/commandes";
import { capture, donnees32, moduleRro } from "./wii-aide";
import { utiliserLangue } from "../../src/i18n/i18n.svelte";

// Les erreurs affichées se lisent en français (PRD M18).
beforeAll(() => utiliserLangue("fr"));
afterAll(() => utiliserLangue("en"));

function cible(): CiblePlatine & { etats: EtatPlatine[] } {
  const etats: EtatPlatine[] = [];
  return { etats, input: (e) => void etats.push({ ...e }) };
}

const attendre = (ms = 0) => new Promise((r) => setTimeout(r, ms));

/** Une platine ouverte sur une fausse Wiimote. */
async function ouverte() {
  const faux = installerFauxHid({ autorisee: true, installer: false });
  const platine = new PlatineWii(() => DecodeurWii.creer(moduleRro()));
  const ok = await platine.ouvrir(faux.wiimote as unknown as AppareilHid);
  return { faux, platine, ok };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("PlatineWii", () => {
  it("fait l'init de rro-adapters, 0x15 compris, puis demande le mode 0x32", async () => {
    const { faux, platine, ok } = await ouverte();
    expect(ok).toBe(true);
    expect(platine.connecte).toBe(true);
    expect(platine.type).toBe("wii");
    expect(faux.envoyes.map((r) => r.reportId)).toEqual([0x15, 0x16, 0x16, 0x17, 0x12]);
    expect(faux.envoyes[1].data.slice(0, 6)).toEqual([0x04, 0xa4, 0x00, 0xf0, 0x01, 0x55]);
    expect(faux.envoyes[2].data.slice(0, 6)).toEqual([0x04, 0xa4, 0x00, 0xfb, 0x01, 0x00]);
    expect(faux.envoyes[3].data).toEqual([0x04, 0xa4, 0x00, 0xfa, 0x00, 0x06]);
    expect(faux.mode).toBe(0x32);
  });

  it("refuse une extension qui n'est pas la platine, et le dit", async () => {
    const faux = installerFauxHid({ autorisee: true, installer: false });
    faux.identifiant = [0, 0, 0xa4, 0x20, 0, 0];
    const platine = new PlatineWii(() => DecodeurWii.creer(moduleRro()));
    expect(await platine.ouvrir(faux.wiimote as unknown as AppareilHid)).toBe(false);
    expect(platine.connecte).toBe(false);
    expect(platine.erreur).toMatch(/extension inconnue/);
  });

  it("envoie un Turntable State par rapport 0x32, ceux du WiiDecoder, une fois branchée", async () => {
    const { faux, platine } = await ouverte();
    const c = cible();
    await faux.rejouer(capture("repos").slice(0, 5), "immediat");
    expect(c.etats).toEqual([]);

    const debrancher = platine.brancher(c);
    faux.envoyerEtat();
    const lignes = capture("platine-horaire");
    await faux.rejouer(lignes, "immediat");
    // Le rapport 0x20 a remis le décodeur à zéro ; le faux horodate ses rapports à t0 + tUs, et le
    // décodeur ne lit que des écarts.
    const temoin = DecodeurWii.creer(moduleRro());
    const attendus = lignes.map((l) => temoin.pousser(0x32, donnees32(l.ext), l.tUs));
    expect(c.etats).toEqual(attendus);
    expect(c.etats.some((e) => e.platterSpeed > 0.5)).toBe(true);

    debrancher();
    await faux.rejouer(lignes.slice(0, 3), "immediat");
    expect(c.etats.length).toBe(lignes.length);
  });

  it("relance le mode 0x32 sur un rapport d'état 0x20", async () => {
    const { faux } = await ouverte();
    const avant = faux.envoyes.length;
    faux.envoyerEtat();
    await attendre();
    expect(faux.envoyes.slice(avant).map((r) => r.reportId)).toEqual([0x12]);
  });

  it("traite un rejet de sendReport comme une déconnexion", async () => {
    const { faux, platine } = await ouverte();
    const connexions: boolean[] = [];
    platine.surConnexion((c) => connexions.push(c));
    // La Wiimote s'éteint sans que `disconnect` soit encore arrivé : la LED ne s'écrit plus.
    faux.eteindre(false);
    platine.eclairer("allumee");
    await attendre();
    expect(platine.connecte).toBe(false);
    expect(connexions).toEqual([false]);
  });

  it("se déconnecte, puis se rouvre et refait l'init", async () => {
    const { faux, platine } = await ouverte();
    const connexions: boolean[] = [];
    platine.surConnexion((c) => connexions.push(c));
    faux.eteindre();
    platine.deconnecter();
    expect(platine.connecte).toBe(false);
    faux.rallumer();
    expect(await platine.ouvrir(faux.wiimote as unknown as AppareilHid)).toBe(true);
    expect(connexions).toEqual([false, true]);
  });

  it("allume la LED d'Euphoria avec 0x01 en 0xA400FB, l'éteint avec 0x00, sans réécrire un état inchangé", async () => {
    const { faux, platine } = await ouverte();
    const ecritures = () => faux.envoyes.filter((r) => r.reportId === 0x16 && r.data[3] === 0xfb).length;
    const avant = ecritures();
    platine.eclairer("allumee");
    await attendre(5);
    expect(faux.led).toBe(1);
    platine.eclairer("allumee");
    await attendre(5);
    expect(ecritures()).toBe(avant + 1);
    platine.eclairer("eteinte");
    await attendre(5);
    expect(faux.led).toBe(0);
  });

  it("fait clignoter la LED pendant l'Euphoria", async () => {
    const { faux, platine } = await ouverte();
    const valeurs: number[] = [];
    platine.eclairer("clignotante");
    for (let i = 0; i < 4; i++) {
      await attendre(PlatineWii.DEMI_PERIODE_CLIGNOTEMENT_MS + 20);
      valeurs.push(faux.led);
    }
    platine.eclairer("eteinte");
    await attendre(PlatineWii.DEMI_PERIODE_CLIGNOTEMENT_MS + 20);
    expect(new Set(valeurs)).toEqual(new Set([0, 1]));
    expect(faux.led).toBe(0);
  });

  it("rallume la LED après une reconnexion : l'init l'a éteinte", async () => {
    const { faux, platine } = await ouverte();
    platine.eclairer("allumee");
    await attendre(5);
    faux.eteindre();
    platine.deconnecter();
    faux.rallumer();
    await platine.ouvrir(faux.wiimote as unknown as AppareilHid);
    await attendre(5);
    expect(faux.led).toBe(1);
  });
});
