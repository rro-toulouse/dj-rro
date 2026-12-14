// CA-5 (PRD M16, ticket 3) : l'Enregistrement d'une Partie scriptée, rejoué hors ligne par le moteur
// et la Partie, redonne exactement son score.
//
// La Partie est celle de CA-3 (partie.e2e.ts) : un script des golden du Judge, joué dans un
// OfflineAudioContext, le Judge appelé toutes les 4096 frames. Son Enregistrement, compressé, est
// rejoué dans un moteur neuf : les commandes partent par lots à leur Output Clock, le flot d'Engine
// Events est rendu d'un trait, puis le Judge est rejoué sur les ticks enregistrés. Les Parties
// euphoria et rewind font passer par le journal les commandes du Judge.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import * as F from "../src/moteur/format";
import type { PartieScriptee } from "./partie";
import { messagesDuScript } from "./script";

const golden = (chemin: string) => fileURLToPath(new URL(`../../engine/tests/golden/${chemin}`, import.meta.url));
const module = new WebAssembly.Module(
  readFileSync(new URL("../../target/wasm32-unknown-unknown/release/rro_web.wasm", import.meta.url)),
);

/** Les messages du script, sans les commandes du Judge : la Partie les envoie. */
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

for (const partie of ["taps", "euphoria", "rewind"]) {
  test(`l'Enregistrement de la Partie ${partie} expert, rejoué hors ligne, redonne son score (CA-5)`, async ({ page }) => {
    const attendu = JSON.parse(readFileSync(golden(`judge/${partie}/expected_expert.json`), "utf8")) as {
      ticks: { score: number }[];
    };
    const args: PartieScriptee = {
      mix: `mixes/judge/${partie}/`,
      difficulte: 5,
      nomDifficulte: "expert",
      commandes: entrees(readFileSync(golden(`judge/${partie}/script.json`), "utf8")),
      ticks: attendu.ticks.length,
    };
    await page.goto("/banc.html");

    const { jouee, rejeu, commandes } = await page.evaluate(async (a) => {
      const charger = (chemin: string) => import(/* @vite-ignore */ chemin);
      const harnais = (await charger("/e2e/partie.ts")) as typeof import("./partie");
      const rejeux = (await charger("/e2e/rejeu.ts")) as typeof import("./rejeu");
      const enregistrements = (await charger("/src/partie/enregistrement.ts")) as typeof import("../src/partie/enregistrement");
      const jouee = await harnais.jouerPartie(a);
      const e = enregistrements.decoderEnregistrement(Uint8Array.from(jouee.enregistrement));
      return {
        jouee,
        rejeu: await rejeux.rejouer(a, jouee.enregistrement),
        commandes: { n: e.commandes.length / 8, complet: e.complet, ticks: e.positions.length },
      };
    }, args);

    expect(jouee.finie, "la Partie finit avec le Mix").toBe(true);
    expect(jouee.etat?.score, "le score du golden").toBe(attendu.ticks.at(-1)?.score);
    expect(commandes.complet, "Enregistrement complet").toBe(true);
    expect(commandes.ticks).toBe(attendu.ticks.length);

    expect(rejeu.refusees, "commandes refusées par la file").toBe(0);
    expect(rejeu.evenementsJetes, "Engine Events jetés").toBe(0);
    expect(rejeu.appliquees, "toutes les commandes appliquées").toBe(commandes.n);
    expect(rejeu.etat?.score).toBe(jouee.etat?.score);
    expect(rejeu.etat).toEqual(jouee.etat);
  });
}
