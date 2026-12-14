// Preuve de fin du PRD M13 (CA-3) : une Partie scriptée, jouée dans un OfflineAudioContext, donne le
// score et les résultats de son golden. Le moteur tourne dans l'AudioWorklet, le Judge dans
// rro_page.wasm sur le thread principal, et la classe Partie les relie : elle est appelée toutes les
// 4096 frames, comme le Judge C# l'a été pour écrire les sorties attendues.
//
// Les entrées viennent du script de la Partie, lu par rro_script_parse. Ses commandes `euphoria` et
// `rewind`, qui tenaient lieu des commandes du Judge dans la trace, en sont retirées : c'est la
// Partie qui les envoie au moteur, et elles doivent tomber au même tick.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import * as F from "../src/moteur/format";
import type { PartieScriptee, TickJson } from "./partie";
import { messagesDuScript } from "./script";

const golden = (chemin: string) => fileURLToPath(new URL(`../../engine/tests/golden/${chemin}`, import.meta.url));
const module = new WebAssembly.Module(
  readFileSync(new URL("../../target/wasm32-unknown-unknown/release/rro_web.wasm", import.meta.url)),
);

const PARTIES = ["taps", "tenue", "scratch", "crossfade", "euphoria", "rewind"];
const DIFFICULTES: [string, number][] = [
  ["easy", 2],
  ["expert", 5],
];

/** Les messages du script, sans les commandes du Judge. */
function entrees(json: string): number[] {
  const mots = messagesDuScript(module, json);
  const gardes: number[] = [];
  for (let debut = 0; debut < mots.length; debut += F.MOTS_COMMANDE) {
    const kind = mots[debut];
    if (kind !== F.CMD_EUPHORIA && kind !== F.CMD_REWIND) {
      gardes.push(...mots.subarray(debut, debut + F.MOTS_COMMANDE));
    }
  }
  return gardes;
}

for (const partie of PARTIES) {
  for (const [nom, difficulte] of DIFFICULTES) {
    test(`la Partie ${partie} ${nom} donne le score et les résultats de son golden (CA-3)`, async ({ page }) => {
      const attendu = JSON.parse(readFileSync(golden(`judge/${partie}/expected_${nom}.json`), "utf8")) as {
        ticks: TickJson[];
      };
      const args: PartieScriptee = {
        mix: `mixes/judge/${partie}/`,
        difficulte,
        nomDifficulte: nom,
        commandes: entrees(readFileSync(golden(`judge/${partie}/script.json`), "utf8")),
        ticks: attendu.ticks.length,
      };
      await page.goto("/banc.html");

      const jouee = await page.evaluate(async (a) => {
        const chemin = "/e2e/partie.ts";
        const harnais = (await import(/* @vite-ignore */ chemin)) as typeof import("./partie");
        return harnais.jouerPartie(a);
      }, args);

      expect(jouee.refusees, "commandes refusées par la file").toBe(0);
      expect(jouee.evenementsJetes, "Engine Events jetés").toBe(0);
      expect(jouee.finie, "la Partie finit avec le Mix").toBe(true);
      expect(jouee.ticks.length).toBe(attendu.ticks.length);
      for (const [i, tick] of jouee.ticks.entries()) {
        expect(tick, `tick ${i + 1}`).toEqual(attendu.ticks[i]);
      }
    });
  }
}
