// La règle ESLint du thread audio (eslint.config.js, PRD M12, CA-3 côté JS) : dans src/temps-reel/,
// une allocation hors constructeur est une erreur.

import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

const eslint = new ESLint({ cwd: fileURLToPath(new URL("..", import.meta.url)) });

/** Messages d'erreur de `code`, linté comme s'il était dans `chemin`. */
async function erreurs(code: string, chemin = "src/temps-reel/essai.ts"): Promise<string[]> {
  const [resultat] = await eslint.lintText(code, { filePath: chemin });
  return resultat.messages.filter((m) => m.severity === 2).map((m) => m.message);
}

const classe = (corps: string) => `export class Essai {\n${corps}\n}\n`;

describe("règle du thread audio", () => {
  it("refuse un new dans process()", async () => {
    const e = await erreurs(classe("  process(): void { new Float32Array(128); }"));
    expect(e).toHaveLength(1);
    expect(e[0]).toMatch(/^new alloue/);
  });

  it("refuse littéraux, closures et subarray dans une méthode", async () => {
    const e = await erreurs(
      classe("  m(a: Int32Array): void { const o = { a }; const t = [1]; a.forEach(() => o); a.subarray(1); void t; }"),
    );
    expect(e).toHaveLength(4);
  });

  it("accepte les allocations du constructeur et des méthodes statiques", async () => {
    const e = await erreurs(
      classe("  readonly v: Int32Array;\n  constructor() { this.v = new Int32Array([1]); }\n  static creer(): SharedArrayBuffer { return new SharedArrayBuffer(8); }"),
    );
    expect(e).toEqual([]);
  });

  it("ne s'applique pas hors de src/temps-reel/", async () => {
    const e = await erreurs(classe("  m(): void { new Float32Array(1); }"), "src/moteur/essai.ts");
    expect(e).toEqual([]);
  });
});
