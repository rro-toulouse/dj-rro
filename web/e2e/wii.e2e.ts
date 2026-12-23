// Platine Wii par WebHID dans la page du jeu (PRD M15, ticket 3). Un faux `navigator.hid`
// (faux-hid.ts), installé avant le jeu, répond à l'init comme la Wiimote et rejoue les captures de
// engine/tests/hardware/wii/webhid/.
// - CA-2 (transport) : la page donne les Turntable States que le WiiDecoder donne aux mêmes octets.
//   Le volet natif = web est le test `nextest` de rro-web (`sur_les_captures_webhid_…`).
// - Le choix de la Wiimote depuis la section « Commandes » des Réglages.
// - CA-7 : 10 s de la capture `platine-horaire` pendant une Partie donnent un Enregistrement complet,
//   qui porte les Turntable States de la platine.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { DecodeurWii } from "../src/jeu/wii/decodeur";
import type { EtatPlatine } from "../src/moteur/commandes";
import * as F from "../src/moteur/format";
import { installerFauxHid, type LigneFauxHid } from "./faux-hid";
import { importerDossier } from "./dossier";

const module = new WebAssembly.Module(
  readFileSync(new URL("../../target/wasm32-unknown-unknown/release/rro_web.wasm", import.meta.url)),
);
const golden = (chemin: string) => fileURLToPath(new URL(`../../engine/tests/golden/${chemin}`, import.meta.url));
const CAPTURES = ["repos", "crossfader", "platine-horaire", "platine-antihoraire", "boutons", "dial"];

function capture(nom: string): LigneFauxHid[] {
  const texte = readFileSync(new URL(`../../engine/tests/hardware/wii/webhid/${nom}.jsonl`, import.meta.url), "utf8");
  return texte
    .split("\n")
    .filter((l) => l.trim() !== "")
    .map((l) => {
      const { t_us, ext } = JSON.parse(l) as { t_us: number; ext: string };
      return { tUs: t_us, ext: ext.split(" ").map((o) => parseInt(o, 16)) };
    });
}

function erreursDe(page: Page): string[] {
  const erreurs: string[] = [];
  page.on("pageerror", (e) => erreurs.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") erreurs.push(m.text());
  });
  return erreurs;
}

/** Le jeu en mode test, avec le faux `navigator.hid`. */
async function ouvrirAvecWiimote(page: Page, autorisee: boolean): Promise<void> {
  await page.addInitScript(installerFauxHid, { autorisee, installer: true });
  // Netteté basse : sans carte graphique, la haute ralentit trop une Partie jouée en temps réel.
  await page.goto("/?test&debug&nettete=basse");
}

const actifEstLaWii = (page: Page) =>
  expect.poll(() => page.evaluate(() => window.rroJeu?.appareils.actif.type), { timeout: 30_000 }).toBe("wii");

test("CA-2 : les captures WebHID rejouées par le faux navigator.hid donnent les Turntable States du WiiDecoder", async ({
  page,
}) => {
  const erreurs = erreursDe(page);
  await ouvrirAvecWiimote(page, true);
  await actifEstLaWii(page);

  const captures = CAPTURES.map(capture);
  const recus = await page.evaluate(async (lignes) => {
    const etats: EtatPlatine[][] = [];
    window.rroJeu!.appareils.brancher({ input: (e) => void etats.at(-1)!.push({ ...e }) });
    for (const l of lignes) {
      etats.push([]);
      // Comme un rebranchement de l'extension : le décodeur repart de zéro.
      window.fauxHid!.envoyerEtat();
      await window.fauxHid!.rejouer(l, "immediat");
    }
    return etats;
  }, captures);

  // Le même décodeur, dans Node, aux mêmes octets : seuls les écarts entre horodatages comptent.
  const decodeur = DecodeurWii.creer(module);
  captures.forEach((lignes, i) => {
    decodeur.pousser(0x20, new Uint8Array([0, 0, 0x02, 0, 0, 0x80]), 0);
    const attendus = lignes.map((l) => {
      const data = new Uint8Array(21);
      data.set(l.ext, 2);
      return decodeur.pousser(0x32, data, l.tUs);
    });
    expect(recus[i], CAPTURES[i]).toEqual(attendus);
  });
  expect(Math.max(...recus[2].map((e) => e.platterSpeed)), "platine-horaire").toBeGreaterThan(0.5);
  expect(erreurs).toEqual([]);
});

test("la Wiimote se choisit dans la section Commandes des Réglages, puis devient l'Input Device actif", async ({ page }) => {
  const erreurs = erreursDe(page);
  await ouvrirAvecWiimote(page, false);
  await page.getByRole("button", { name: "Réglages" }).click();
  await page.getByRole("button", { name: "Commandes", exact: true }).click();
  await expect(page.getByTestId("platine-wii")).toHaveText("");

  await page.getByRole("button", { name: "Choisir la platine Wii…" }).click();
  await expect(page.getByTestId("platine-wii")).toHaveText("Platine Wii connectée.");
  await expect(page.getByTestId("input-device-actif")).toContainText("Actif : Platine Wii");
  expect(erreurs).toEqual([]);
});

test("CA-7 : une Partie jouée sur 10 s de la capture platine-horaire donne un Enregistrement complet", async ({ page }) => {
  const erreurs = erreursDe(page);
  await ouvrirAvecWiimote(page, true);
  await actifEstLaWii(page);
  await importerDossier(page, golden("mixes/judge/taps"));
  await expect(page.getByRole("button", { pressed: true }).getByTestId("titre")).toHaveText("Judge Taps");
  await page.getByRole("button", { name: "Jouer" }).click();
  await expect(page.getByTestId("hud")).toBeVisible({ timeout: 30_000 });

  const envoyes = await page.evaluate((lignes) => window.fauxHid!.rejouer(lignes, "reel", 10_000), capture("platine-horaire"));
  const lire = () =>
    page.evaluate(async () => {
      const charger = (chemin: string) => import(/* @vite-ignore */ chemin);
      const { decoderEnregistrement } = (await charger("/src/partie/enregistrement.ts")) as typeof import("../src/partie/enregistrement");
      const e = decoderEnregistrement(window.rroJeu!.enregistrementEnCours()!);
      return { complet: e.complet, commandes: Array.from(e.commandes), ticks: e.positions.length };
    });
  const vitessesDe = (commandes: number[]): number[] => {
    const vitesses: number[] = [];
    const mots = Int32Array.from(commandes);
    const vue = new DataView(mots.buffer);
    for (let debut = 0; debut < mots.length; debut += F.MOTS_COMMANDE) {
      if (mots[debut] === F.CMD_INPUT) {
        vitesses.push(vue.getFloat64(debut * 4 + 16, true));
      }
    }
    return vitesses;
  };

  expect(envoyes).toBeGreaterThan(900);
  // Chaque rapport donne un Turntable State : tous sont journalisés. `rejouer` rend la main dès le
  // dernier rapport envoyé : les derniers peuvent être encore en route vers le Journal, sur une
  // machine chargée (CI de la PR #357, 986 sur 995).
  let lu = await lire();
  await expect
    .poll(async () => vitessesDe((lu = await lire()).commandes).length, { timeout: 5_000 })
    .toBeGreaterThanOrEqual(envoyes);
  expect(lu.complet, "Enregistrement complet").toBe(true);
  expect(lu.ticks).toBeGreaterThan(0);
  const vitesses = vitessesDe(lu.commandes);
  expect(Math.max(...vitesses), "la platine tourne dans le sens horaire").toBeGreaterThan(0.5);
  await expect(page.getByTestId("debug")).toContainText("Engine Events jetés : 0");
  expect(erreurs).toEqual([]);
});

declare global {
  interface Window {
    fauxHid?: import("./faux-hid").FauxHid;
  }
}
