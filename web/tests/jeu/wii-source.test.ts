// Seam : SourceWii, la découverte de la platine Wii par `navigator.hid` (PRD M15, ticket 3) :
// réouverture sans sélecteur par `getDevices` au chargement, reconnexion sur `connect`, et choix de
// l'appareil par `requestDevice` depuis les Réglages.

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { utiliserLangue } from "../../src/i18n/i18n.svelte";
import { message } from "../../src/i18n/message";
import { ecrit } from "../i18n/ecrit";
import { installerFauxHid } from "../../e2e/faux-hid";
import { type InputDevice, InputDevices } from "../../src/jeu/input-devices";
import type { Hid } from "../../src/jeu/wii/hid";
import { SourceWii } from "../../src/jeu/wii/source";
import { moduleRro } from "./wii-aide";

const clavier: InputDevice = {
  type: "clavier",
  id: "clavier",
  nom: message("platines.clavier"),
  connecte: true,
  surConnexion: () => () => {},
  brancher: () => () => {},
};

// Les textes sont lus en français, la langue des tests Playwright (PRD M18).
beforeAll(() => utiliserLangue("fr"));
afterAll(() => utiliserLangue("en"));

const attendre = (ms = 0) => new Promise((r) => setTimeout(r, ms));

function avecSource(autorisee: boolean) {
  const faux = installerFauxHid({ autorisee, installer: false });
  const registre = new InputDevices(clavier);
  const source = new SourceWii(faux.hid as unknown as Hid, async () => moduleRro());
  const arreter = registre.ajouterSource(source.source);
  return { faux, registre, source, arreter };
}

describe("SourceWii", () => {
  it("rouvre au chargement une Wiimote déjà autorisée, qui devient l'Input Device actif", async () => {
    const { registre, source } = avecSource(true);
    await source.pret;
    expect(registre.actif.type).toBe("wii");
    expect(ecrit(source.etat)).toBe("Platine Wii connectée.");
  });

  it("sans Wiimote autorisée, n'ajoute rien avant le choix dans les Réglages", async () => {
    const { registre, source } = avecSource(false);
    await source.pret;
    expect(registre.appareils.map((a) => a.type)).toEqual(["clavier"]);
    expect(await source.choisir()).toBe(true);
    expect(registre.actif.type).toBe("wii");
  });

  it("garde la platine débranchée dans le registre, puis la rouvre sur `connect`", async () => {
    const { faux, registre, source } = avecSource(true);
    await source.pret;
    faux.eteindre();
    expect(registre.actif.type).toBe("clavier");
    expect(registre.appareils.map((a) => a.type)).toEqual(["clavier", "wii"]);
    expect(ecrit(source.etat)).toMatch(/déconnectée/);
    faux.rallumer();
    await vi.waitFor(() => expect(registre.actif.type).toBe("wii"));
  });

  it("s'arrête : plus d'écoute de `connect`", async () => {
    const { faux, registre, source, arreter } = avecSource(true);
    await source.pret;
    faux.eteindre();
    arreter();
    faux.rallumer();
    await attendre(200);
    expect(registre.actif.type).toBe("clavier");
  });
});
