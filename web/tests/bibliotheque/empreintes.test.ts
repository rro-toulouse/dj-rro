// CA-1 (PRD M16) : l'Empreinte d'un Mix et ses Empreintes de Chart, SHA-256 des octets des fichiers
// dans l'ordre des chemins, chacun précédé de son chemin et de sa taille.

import { describe, expect, it } from "vitest";
import { calculerEmpreintes, cheminsCouverts } from "../../src/bibliotheque/empreintes";

const texte = (t: string) => new Blob([t]);

function mix(changements: Record<string, string> = {}): Map<string, Blob> {
  const fichiers: Record<string, string> = {
    "mix.json": '{"format": 1, "title": "Titre", "artist": "Artiste"}',
    "green.flac": "vert",
    "blue.flac": "bleu",
    "red.flac": "rouge",
    "chart_easy.json": "facile",
    "chart_expert.json": "expert",
    "samples/01.wav": "sample",
    ...changements,
  };
  return new Map(Object.entries(fichiers).map(([chemin, t]) => [chemin, texte(t)]));
}

describe("cheminsCouverts", () => {
  it("met les Stems, puis les Charts par Difficulté, puis les samples, sans mix.json", () => {
    const chemins = ["samples/02.wav", "chart_expert.json", "mix.json", "red.flac", "samples/01.wav", "green.flac", "chart_beginner.json", "blue.flac", "lisez-moi.txt"];
    expect(cheminsCouverts(chemins)).toEqual([
      "green.flac",
      "blue.flac",
      "red.flac",
      "chart_beginner.json",
      "chart_expert.json",
      "samples/01.wav",
      "samples/02.wav",
    ]);
  });
});

describe("calculerEmpreintes", () => {
  it("est stable et en hexadécimal", async () => {
    const a = await calculerEmpreintes(mix());
    const b = await calculerEmpreintes(mix());
    expect(a).toEqual(b);
    expect(a.empreinte).toMatch(/^[0-9a-f]{64}$/);
    expect(Object.keys(a.charts)).toEqual(["easy", "expert"]);
  });

  it("vaut le SHA-256 des fichiers couverts, chacun précédé de son chemin et de sa taille", async () => {
    const fichiers = new Map([
      ["green.flac", texte("g")],
      ["blue.flac", texte("b")],
      ["red.flac", texte("rr")],
    ]);
    const attendu = new TextEncoder().encode("green.flac\u00001\u0000gblue.flac\u00001\u0000bred.flac\u00002\u0000rr");
    const hache = new Uint8Array(await crypto.subtle.digest("SHA-256", attendu));
    const hex = [...hache].map((o) => o.toString(16).padStart(2, "0")).join("");
    expect((await calculerEmpreintes(fichiers)).empreinte).toBe(hex);
  });

  it("ne dépend pas du titre ni de l'artiste", async () => {
    const autre = await calculerEmpreintes(mix({ "mix.json": '{"format": 1, "title": "Autre", "artist": "X"}' }));
    expect(autre).toEqual(await calculerEmpreintes(mix()));
  });

  it("change avec chaque fichier couvert", async () => {
    const reference = (await calculerEmpreintes(mix())).empreinte;
    for (const chemin of ["green.flac", "blue.flac", "red.flac", "chart_easy.json", "chart_expert.json", "samples/01.wav"]) {
      expect((await calculerEmpreintes(mix({ [chemin]: "retouché" }))).empreinte, chemin).not.toBe(reference);
    }
  });

  it("ne confond pas deux découpages des mêmes octets", async () => {
    const a = await calculerEmpreintes(mix({ "green.flac": "ab", "blue.flac": "c" }));
    const b = await calculerEmpreintes(mix({ "green.flac": "a", "blue.flac": "bc" }));
    expect(a.empreinte).not.toBe(b.empreinte);
  });

  it("retoucher le Chart Easy ne change pas l'Empreinte de Chart Expert", async () => {
    const avant = await calculerEmpreintes(mix());
    const apres = await calculerEmpreintes(mix({ "chart_easy.json": "facile, retouché" }));
    expect(apres.charts.expert).toBe(avant.charts.expert);
    expect(apres.charts.easy).not.toBe(avant.charts.easy);
  });

  it("l'Empreinte de Chart couvre les trois Stems, pas les samples", async () => {
    const avant = await calculerEmpreintes(mix());
    expect((await calculerEmpreintes(mix({ "red.flac": "autre" }))).charts.expert).not.toBe(avant.charts.expert);
    expect((await calculerEmpreintes(mix({ "samples/01.wav": "autre" }))).charts.expert).toBe(avant.charts.expert);
  });
});

describe("cheminsCouverts d'un Mix en Opus (PRD M17)", () => {
  it("couvre les Stems .opus, à la place des .flac", () => {
    const chemins = ["red.opus", "mix.json", "chart_easy.json", "green.opus", "blue.opus"];
    expect(cheminsCouverts(chemins)).toEqual(["green.opus", "blue.opus", "red.opus", "chart_easy.json"]);
  });

  it("donne aux Charts une Empreinte qui dépend des Stems .opus", async () => {
    const opus = (vert: string) =>
      new Map([
        ["green.opus", texte(vert)],
        ["blue.opus", texte("bleu")],
        ["red.opus", texte("rouge")],
        ["chart_easy.json", texte("facile")],
      ]);
    const a = await calculerEmpreintes(opus("vert"));
    const b = await calculerEmpreintes(opus("autre"));
    expect(a.charts.easy).toBeDefined();
    expect(a.charts.easy).not.toBe(b.charts.easy);
  });
});
