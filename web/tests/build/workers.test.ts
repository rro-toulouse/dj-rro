// Les Web Workers du jeu construit : le serveur de dev compile les fichiers `.svelte.ts` qu'ils
// importent, le build ne le fait que si les Workers ont le plugin Svelte. Sans lui, les Charts d'un
// Import échouent sur « $state is not defined », dans le jeu construit seulement.

import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import { afterAll, describe, expect, it } from "vitest";

const sortie = mkdtempSync(join(tmpdir(), "rro-build-"));
afterAll(() => rmSync(sortie, { recursive: true, force: true }));

describe("le build", () => {
  it("compile les runes Svelte jusque dans les Workers", async () => {
    const root = fileURLToPath(new URL("../..", import.meta.url));
    await build({ root, configFile: join(root, "vite.config.ts"), logLevel: "silent", build: { outDir: sortie, emptyOutDir: true } });

    const assets = join(sortie, "assets");
    // Une rune non compilée s'affecte telle quelle (`let e=$state.raw(…)`) ; les messages du runtime de
    // Svelte, eux, la nomment dans des chaînes.
    const fautifs = readdirSync(assets).filter((f) => f.endsWith(".js") && /=\$(state|derived)(\.\w+)?\(/.test(readFileSync(join(assets, f), "utf8")));
    expect(fautifs).toEqual([]);
  }, 120_000);
});
