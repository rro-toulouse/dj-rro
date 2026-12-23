// La durée d'un Mix, lue dans l'en-tête d'un de ses Stems sans décoder l'audio, et son écriture.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { dureeDuStem, ecrireDuree } from "../../src/bibliotheque/duree";
import { dureeDuStem as dureeDesOutils } from "../../../tools/contenu/duree.mjs";
import { validerMix } from "../../src/bibliotheque/validation";

const golden = (chemin: string) => readFileSync(fileURLToPath(new URL(`../../../engine/tests/golden/mixes/${chemin}`, import.meta.url)));
const module = new WebAssembly.Module(readFileSync(new URL("../../../target/wasm32-unknown-unknown/release/rro_page.wasm", import.meta.url)));

describe("dureeDuStem", () => {
  it("lit la durée d'un Stem en FLAC : celle de la validation", async () => {
    const noms = ["mix.json", "green.flac", "blue.flac", "red.flac", "chart_expert.json"];
    const mix = new Map(noms.map((n) => [n, new Blob([golden(`judge/taps/${n}`)])]));
    const { frames } = await validerMix(module, mix);
    expect(await dureeDuStem(mix.get("red.flac")!)).toBe(Math.round(frames / 48) / 1000);
  });

  it("lit la durée d'un Stem en Opus, sans le retard de l'encodeur", async () => {
    expect(await dureeDuStem(new Blob([golden("opus/sinus-3-lanes/red.opus")]))).toBe(4);
  });

  it.each(["opus/sinus-3-lanes/green.opus", "judge/taps/red.flac"])("les outils du contenu lisent la même durée de %s", async (chemin) => {
    expect(dureeDesOutils(golden(chemin))).toBe(await dureeDuStem(new Blob([golden(chemin)])));
  });

  it.each([[new Uint8Array()], [new TextEncoder().encode("fLaC")], [new TextEncoder().encode("OggS")], [new Uint8Array(100)]])(
    "ne lit rien d'un fichier qui n'est pas un Stem",
    async (octets) => {
      expect(await dureeDuStem(new Blob([octets]))).toBeNull();
    },
  );
});

describe("ecrireDuree", () => {
  it.each([
    [0, "0:00"],
    [9.4, "0:09"],
    [59.7, "1:00"],
    [222, "3:42"],
    [3725, "62:05"],
  ])("écrit %d s : %s", (secondes, texte) => {
    expect(ecrireDuree(secondes)).toBe(texte);
  });
});
