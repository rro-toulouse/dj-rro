// CA-2 du PRD M18, côté composants : aucun texte visible n'est écrit en dur dans un `.svelte`. Le
// compilateur de Svelte lit chaque composant ; un nœud texte, un `{"littéral"}` ou un attribut
// visible (`title`, `aria-label`, `placeholder`, `alt`) qui contient une lettre est signalé. Les
// textes passent par `t()`. Côté TS, la règle ESLint d'eslint.config.js s'en charge.

import { readdirSync, readFileSync } from "node:fs";
import { relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "svelte/compiler";
import { describe, expect, it } from "vitest";
import { EN_ATTENTE, OUTILS } from "./exclusions";

const WEB = fileURLToPath(new URL("../..", import.meta.url));

const ATTRIBUTS_VISIBLES = new Set(["title", "aria-label", "placeholder", "alt", "aria-description"]);
const LETTRE = /\p{L}/u;

type Noeud = { type?: string; [champ: string]: unknown };

/** Les textes visibles écrits en dur dans le composant `source`, avec leur ligne. */
export function textesEnDur(source: string): string[] {
  const trouves: string[] = [];
  const ligne = (debut: unknown) => source.slice(0, Number(debut)).split("\n").length;
  const signaler = (texte: string, debut: unknown) => trouves.push(`${ligne(debut)} : ${texte.trim()}`);

  function visiter(noeud: unknown): void {
    if (Array.isArray(noeud)) {
      noeud.forEach(visiter);
      return;
    }
    if (typeof noeud !== "object" || noeud === null) {
      return;
    }
    const n = noeud as Noeud;
    if (n.type === "Text" && LETTRE.test(String(n.data))) {
      signaler(String(n.data), n.start);
      return;
    }
    if (n.type === "ExpressionTag") {
      const e = n.expression as Noeud;
      if (e.type === "Literal" && typeof e.value === "string" && LETTRE.test(e.value)) {
        signaler(e.value, n.start);
      }
      return;
    }
    if (n.type === "Attribute") {
      // Un attribut non visible (classe, data-testid, valeur d'option…) n'est pas lu.
      if (ATTRIBUTS_VISIBLES.has(String(n.name).toLowerCase())) {
        visiter(n.value);
      }
      return;
    }
    for (const [champ, valeur] of Object.entries(n)) {
      if (champ !== "metadata") {
        visiter(valeur);
      }
    }
  }

  visiter(parse(source, { modern: true }).fragment);
  return trouves;
}

/** Les composants de src/, par chemin relatif à web/ (`src/jeu/ui/Hud.svelte`). */
function composants(): string[] {
  return readdirSync(resolve(WEB, "src"), { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile() && f.name.endsWith(".svelte"))
    .map((f) => relative(WEB, resolve(f.parentPath, f.name)).split(sep).join("/"))
    .sort();
}

describe("balayage des composants (CA-2)", () => {
  it("signale les nœuds texte, les littéraux et les attributs visibles écrits en dur", () => {
    const source = `<script lang="ts">
  const titre = "Pas affiché : dans le script";
</script>
<h2>Réglages</h2>
<p>{t("ecran.cle")} : {n} %</p>
<button title="Fermer" aria-label={t("ecran.fermer")} class="large" data-testid="fermer">{"Annuler"}</button>
<input placeholder="Nom de la Playlist" value="ne compte pas" />
{#if a}<span>Oui</span>{:else}<span>{t("ecran.non")}</span>{/if}
{#each l as x (x)}<li>{x} — {x}</li>{/each}
<style>
  p::after { content: "pas affiché non plus"; }
</style>`;
    expect(textesEnDur(source)).toEqual([
      "4 : Réglages",
      "6 : Fermer",
      "6 : Annuler",
      "7 : Nom de la Playlist",
      "8 : Oui",
    ]);
  });

  it.each(composants().filter((c) => !EN_ATTENTE.includes(c) && !OUTILS.includes(c)).map((c) => [c]))(
    "%s n'a aucun texte en dur",
    (composant) => {
      expect(textesEnDur(readFileSync(resolve(WEB, composant), "utf8"))).toEqual([]);
    },
  );

  it("chaque exclusion est un composant qui existe", () => {
    const tous = composants();
    for (const exclu of [...EN_ATTENTE, ...OUTILS]) {
      expect(tous, exclu).toContain(exclu);
    }
  });

  it("ne laisse aucun écran en attente : la liste d'exclusions ne garde que les outils de développement (#354)", () => {
    expect(EN_ATTENTE).toEqual([]);
    expect(OUTILS).toEqual(["src/jeu/ui/Debug.svelte"]);
  });

  it("un écran en attente qui n'a plus de texte en dur sort de la liste", () => {
    const extraits = EN_ATTENTE.filter((c) => textesEnDur(readFileSync(resolve(WEB, c), "utf8")).length === 0);
    expect(extraits).toEqual([]);
  });
});
