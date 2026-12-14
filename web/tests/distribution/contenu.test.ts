// Le contenu des Mix livrés (PRD M17, ticket 3) : `content/manifeste.json` se lit, et la fixture
// servie en dev sous /content/ (`e2e/contenu/`, sur les Mix golden) décrit exactement ses golden :
// Empreintes, Empreintes de Chart, audio et taille. Une fixture fausse ferait refuser son Mix au
// téléchargement (CA-3), et le test Playwright du CA-7 échouerait sans dire pourquoi.

import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { calculerEmpreintes } from "../../src/bibliotheque/empreintes";
import { lireManifeste } from "../../src/distribution/manifeste";

const GOLDEN = fileURLToPath(new URL("../../../engine/tests/golden/", import.meta.url));
const json = (url: URL) => JSON.parse(readFileSync(url, "utf8")) as unknown;

function fichiers(dossier: string): Map<string, Blob> {
  return new Map(
    readdirSync(dossier, { recursive: true, withFileTypes: true })
      .filter((f) => f.isFile())
      .map((f) => {
        const chemin = join(f.parentPath, f.name);
        return [relative(dossier, chemin).split(sep).join("/"), new Blob([readFileSync(chemin)])];
      }),
  );
}

describe("content/manifeste.json", () => {
  it("se lit", () => {
    expect(() => lireManifeste(json(new URL("../../../content/manifeste.json", import.meta.url)))).not.toThrow();
  });
});

describe("la fixture du contenu servie en dev", () => {
  const livres = lireManifeste(json(new URL("../../e2e/contenu/manifeste.json", import.meta.url)));
  const golden = json(new URL("../../e2e/contenu/golden.json", import.meta.url)) as Record<string, string>;

  it("a au moins deux Mix livrés, chacun sur un golden", () => {
    expect(livres.length).toBeGreaterThanOrEqual(2);
    expect(livres.map((l) => l.slug).sort()).toEqual(Object.keys(golden).sort());
  });

  it.each(livres.map((l) => [l.slug, l] as const))("%s a les Empreintes, l'audio et la taille de son golden", async (slug, livre) => {
    const mix = fichiers(join(GOLDEN, golden[slug]));
    const { empreinte, charts } = await calculerEmpreintes(mix);

    expect(livre.empreinte).toBe(empreinte);
    expect(livre.charts).toEqual(Object.entries(charts).map(([difficulte, empreinteChart]) => ({ difficulte, empreinteChart })));
    expect([...livre.audio].sort()).toEqual([...mix.keys()].filter((c) => !c.endsWith(".json")).sort());
    expect(livre.taille).toBe(livre.audio.reduce((n, c) => n + mix.get(c)!.size, 0));
  });
});
