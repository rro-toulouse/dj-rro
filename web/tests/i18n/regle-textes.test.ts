// CA-2 du PRD M18, côté TS : la règle ESLint d'eslint.config.js refuse un littéral affiché par
// `textContent`, `innerText`, `innerHTML`, `title`, `placeholder` ou `setAttribute` d'un attribut
// visible. Le texte passe par `t()`. banc.html (src/page/) est un outil de développement : exclu.

import { readdirSync } from "node:fs";
import { relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

const WEB = fileURLToPath(new URL("../..", import.meta.url));
const eslint = new ESLint({ cwd: WEB });

/** Messages de no-restricted-syntax pour `code`, linté comme s'il était dans `chemin`. */
async function erreurs(code: string, chemin = "src/jeu/essai.ts"): Promise<string[]> {
  const [resultat] = await eslint.lintText(code, { filePath: chemin });
  return resultat.messages.filter((m) => m.ruleId === "no-restricted-syntax").map((m) => m.message);
}

const el = "declare const el: HTMLElement;\ndeclare function t(cle: string): string;\n";

describe("règle des textes affichés (CA-2)", () => {
  it.each([
    ['el.textContent = "Bonjour";'],
    ["el.innerText = 'Réglages';"],
    ["el.innerHTML = `<b>Erreur</b> ${el.id}`;"],
    ['el.title = "Fermer";'],
    ['(el as HTMLInputElement).placeholder = "Nom";'],
    ['el.setAttribute("aria-label", "Fermer");'],
  ])("refuse %s", async (ligne) => {
    const e = await erreurs(el + ligne);
    expect(e).toHaveLength(1);
    expect(e[0]).toMatch(/t\(\)/);
  });

  it.each([
    ['el.textContent = t("ecran.cle");'],
    ['el.textContent = "";'],
    ['el.textContent = "12 %";'],
    ["el.textContent = `${el.id} : ${el.id}`;"],
    ['el.setAttribute("data-testid", "fermer");'],
    ['el.className = "erreur";'],
  ])("accepte %s", async (ligne) => {
    expect(await erreurs(el + ligne)).toEqual([]);
  });

  it("ne s'applique pas au banc d'essai (src/page/)", async () => {
    expect(await erreurs(`${el}el.textContent = "Bonjour";`, "src/page/essai.ts")).toEqual([]);
  });

  it("garde la règle du thread audio dans src/temps-reel/", async () => {
    const e = await erreurs("export class E {\n  process(): void { new Float32Array(1); }\n}\n", "src/temps-reel/essai.ts");
    expect(e).toHaveLength(1);
  });

  // Ticket 7 (#354) : plus aucun écran en TS n'est en attente d'extraction. Seuls le banc d'essai et
  // le code temps réel échappent à la règle.
  it("s'applique à tout le TS de src/, hors src/page/ et src/temps-reel/", async () => {
    const fichiers = readdirSync(resolve(WEB, "src"), { recursive: true, withFileTypes: true })
      .filter((f) => f.isFile() && /\.ts$/.test(f.name) && !f.name.endsWith(".d.ts"))
      .map((f) => relative(WEB, resolve(f.parentPath, f.name)).split(sep).join("/"))
      .filter((f) => !f.startsWith("src/page/") && !f.startsWith("src/temps-reel/"));
    expect(fichiers.length).toBeGreaterThan(0);
    const sansRegle: string[] = [];
    for (const fichier of fichiers) {
      const regle = (await eslint.calculateConfigForFile(fichier)).rules?.["no-restricted-syntax"];
      if (!JSON.stringify(regle ?? []).includes("t()")) sansRegle.push(fichier);
    }
    expect(sansRegle).toEqual([]);
  });
});
