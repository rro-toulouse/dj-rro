// Seam : SourcePs3, la découverte du dongle de la platine PS3 par `navigator.hid` (ADR 0018) :
// réouverture sans sélecteur après un rechargement, clavier qui prend le relais quand la platine
// s'éteint, sélecteur à rouvrir une fois le dongle débranché.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { utiliserLangue } from "../../src/i18n/i18n.svelte";
import { message } from "../../src/i18n/message";
import { ecrit } from "../i18n/ecrit";
import { installerFauxHidPs3 } from "../../e2e/faux-hid-ps3";
import type { Hid } from "../../src/jeu/hid";
import { type InputDevice, InputDevices } from "../../src/jeu/input-devices";
import { SourcePs3 } from "../../src/jeu/ps3/source";
import { capturePs3 } from "./ps3-aide";
import { moduleRro } from "./wii-aide";

const clavier: InputDevice = {
  type: "clavier",
  id: "clavier",
  nom: message("platines.clavier"),
  connecte: true,
  surConnexion: () => () => {},
  brancher: () => () => {},
};

beforeAll(() => utiliserLangue("fr"));
afterAll(() => utiliserLangue("en"));

async function avecSource(autorise: boolean) {
  const faux = installerFauxHidPs3({ autorise, installer: false });
  const registre = new InputDevices(clavier);
  const source = new SourcePs3(faux.hid as unknown as Hid, async () => moduleRro());
  const arreter = registre.ajouterSource(source.source);
  await source.pret;
  const allumer = () => faux.rejouer(capturePs3("repos"), "immediat");
  const eteindre = () => faux.rejouer(capturePs3("eteinte"), "immediat");
  return { faux, registre, source, arreter, allumer, eteindre };
}

describe("SourcePs3", () => {
  it("rouvre au chargement un dongle déjà autorisé ; la platine allumée devient l'Input Device actif", async () => {
    const { faux, registre, source, allumer } = await avecSource(true);
    expect(source.ouvert).toBe(true);
    expect(registre.actif.type).toBe("clavier");
    expect(ecrit(source.etat)).toMatch(/éteinte/);
    await allumer();
    expect(registre.actif.type).toBe("ps3");
    expect(ecrit(source.etat)).toBe("Platine PS3 connectée.");
    expect(faux.selecteurs).toBe(0);
  });

  it("sans dongle autorisé, n'ajoute rien avant le choix dans les Réglages", async () => {
    const { registre, source, allumer } = await avecSource(false);
    expect(registre.appareils.map((a) => a.type)).toEqual(["clavier"]);
    expect(source.etat).toBeNull();
    expect(await source.choisir()).toBe(true);
    await allumer();
    expect(registre.actif.type).toBe("ps3");
  });

  it("un sélecteur fermé sans choix ne change rien", async () => {
    const { faux, registre, source } = await avecSource(false);
    faux.annulerSelecteur = true;
    expect(await source.choisir()).toBe(false);
    expect(registre.appareils).toHaveLength(1);
  });

  it("rend la main au clavier quand la platine s'éteint, et la reprend quand elle se rallume", async () => {
    const { registre, allumer, eteindre, faux } = await avecSource(true);
    await allumer();
    await eteindre();
    expect(registre.actif.type).toBe("clavier");
    await allumer();
    expect(registre.actif.type).toBe("ps3");
    expect(faux.selecteurs).toBe(0);
  });

  it("dongle débranché puis rebranché : il faut le choisir à nouveau", async () => {
    const { faux, registre, source, allumer } = await avecSource(true);
    await allumer();
    faux.debrancher();
    expect(registre.actif.type).toBe("clavier");
    expect(source.ouvert).toBe(false);
    expect(ecrit(source.etat)).toMatch(/déconnectée/);
    faux.rebrancher();
    await allumer();
    expect(registre.actif.type).toBe("clavier");
    expect(await source.choisir()).toBe(true);
    await allumer();
    expect(registre.actif.type).toBe("ps3");
    expect(registre.appareils.map((a) => a.type)).toEqual(["clavier", "ps3"]);
  });

  it("s'arrête : plus d'écoute de `disconnect`", async () => {
    const { faux, registre, arreter, allumer } = await avecSource(true);
    await allumer();
    arreter();
    faux.debrancher();
    expect(registre.actif.type).toBe("ps3");
  });
});
