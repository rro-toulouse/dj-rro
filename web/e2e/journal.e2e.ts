// Journal des commandes appliquées (PRD M16, #288) dans le vrai AudioWorklet : chaque commande y
// revient avec l'Output Clock du bloc qui l'a appliquée. Deux oracles :
// - l'Input envoyé pendant un arrêt du rendu hors ligne est journalisé à l'Output Clock de l'arrêt ;
// - le Play fixe la Song Position : à toute Output Clock T après lui, Song Position =
//   T − Pré-roll − latence de sortie − Output Clock du Play. L'Output Clock journalisée du Play
//   doit vérifier cette relation, hors ligne comme en temps réel.

import { expect, test } from "@playwright/test";
import * as F from "../src/moteur/format";
import type { Releve } from "./journal";

const PRE_ROLL = 2 * 48_000;

function verifierPlay(releve: Releve): void {
  const plays = releve.journal.filter((c) => c.kind === F.CMD_PLAY);
  expect(plays.length, "un Play journalisé").toBe(1);
  const snap = releve.snapshot;
  expect(snap.state).toBe(F.STATE_PLAYING);
  expect(plays[0].at).toBe(snap.outputClock - PRE_ROLL - snap.outputLatency - snap.songPosition);
}

test("hors ligne, un Input à at = 0 est journalisé à l'Output Clock du bloc qui l'applique", async ({ page }) => {
  await page.goto("/banc.html");

  const releve = await page.evaluate(async () => {
    const chemin = "/e2e/journal.ts";
    const harnais = (await import(/* @vite-ignore */ chemin)) as typeof import("./journal");
    return harnais.journalHorsLigne(100 * 128);
  });

  expect(releve.avant).toBe(100 * 128);
  const inputs = releve.journal.filter((c) => c.kind === F.CMD_INPUT);
  expect(inputs).toEqual([{ kind: F.CMD_INPUT, word: 0b101, at: 100 * 128, x: 0.5, y: -0.75, z: 0.25 }]);
  verifierPlay(releve);
  expect(releve.perdues).toBe(0);
});

test("en temps réel, l'Output Clock journalisée est celle du bloc qui a appliqué la commande", async ({ page }) => {
  await page.goto("/banc.html");
  // Un geste de l'utilisateur, pour que l'AudioContext démarre.
  await page.mouse.click(1, 1);

  const releve = await page.evaluate(async () => {
    const chemin = "/e2e/journal.ts";
    const harnais = (await import(/* @vite-ignore */ chemin)) as typeof import("./journal");
    return harnais.journalTempsReel();
  });

  const inputs = releve.journal.filter((c) => c.kind === F.CMD_INPUT);
  expect(inputs.length).toBe(1);
  expect(inputs[0].at % F.BLOC_WORKLET).toBe(0);
  expect(inputs[0].at).toBeGreaterThanOrEqual(releve.avant);
  expect(inputs[0].at).toBeLessThan(releve.snapshot.outputClock);
  expect(releve.snapshot.buttons).toBe(0b101);
  verifierPlay(releve);
  expect(releve.perdues).toBe(0);
});
