// Le téléchargement d'un Mix livré (PRD M17, ticket 3) : `mix.json` et Charts depuis les fichiers du
// jeu, audio depuis l'origine du contenu, puis le chemin de l'Import (import/<uuid>/, validation,
// Empreinte comparée au manifeste, mixes/<empreinte>/, entrée `origine: "livre"`). CA-3 côté
// navigateur : un audio dont l'Empreinte diffère du manifeste est refusé. La suppression ne vide que
// le cache. L'OPFS est en mémoire, IndexedDB vient de fake-indexeddb, la validation du vrai
// rro_page.wasm.

import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { IDBFactory } from "fake-indexeddb";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Bibliotheque, ErreurQuota } from "../../src/bibliotheque/bibliotheque";
import { calculerEmpreintes } from "../../src/bibliotheque/empreintes";
import { validerMix } from "../../src/bibliotheque/validation";
import type { MixLivre } from "../../src/distribution/manifeste";
import { Stockage } from "../../src/sauvegarde/stockage";
import { Disque } from "./opfs-memoire";
import { utiliserLangue } from "../../src/i18n/i18n.svelte";

// Les erreurs affichées se lisent en français (PRD M18).
beforeAll(() => utiliserLangue("fr"));
afterAll(() => utiliserLangue("en"));

const WASM = new URL("../../../target/wasm32-unknown-unknown/release/rro_page.wasm", import.meta.url);
const module = new WebAssembly.Module(readFileSync(WASM));
const MIXES = fileURLToPath(new URL("../../../engine/tests/golden/mixes/", import.meta.url));

function golden(nom: string): Map<string, Blob> {
  const dossier = join(MIXES, nom);
  return new Map(
    readdirSync(dossier, { recursive: true, withFileTypes: true })
      .filter((f) => f.isFile())
      .map((f) => {
        const chemin = join(f.parentPath, f.name);
        return [relative(dossier, chemin).split(sep).join("/"), new Blob([readFileSync(chemin)])];
      }),
  );
}

const JEU = "/content/";
const CONTENU = "https://content.example/";
const AUDIO = /^(green|blue|red)\.(flac|opus)$|^samples\//;

/** Le Mix livré du golden `nom`, son entrée de manifeste et ce que les deux origines servent. */
async function livre(nom: string | Map<string, Blob>, slug = "taps"): Promise<{ livre: MixLivre; serveur: Map<string, Blob> }> {
  const fichiers = typeof nom === "string" ? golden(nom) : nom;
  const { empreinte, charts } = await calculerEmpreintes(fichiers);
  const audio = [...fichiers.keys()].filter((c) => AUDIO.test(c)).sort();
  const serveur = new Map<string, Blob>();
  for (const [chemin, blob] of fichiers) {
    serveur.set(AUDIO.test(chemin) ? `${CONTENU}${empreinte}/${chemin}` : `${JEU}${slug}/${chemin}`, blob);
  }
  return {
    livre: {
      slug,
      empreinte,
      titre: "Taps livré",
      artiste: "rro",
      licence: { spdx: "CC-BY-4.0", auteur: "rro", source: "https://example.org/" },
      charts: Object.entries(charts).map(([difficulte, empreinteChart]) => ({ difficulte, empreinteChart })),
      audio,
      taille: audio.reduce((n, c) => n + fichiers.get(c)!.size, 0),
      duree: 12.5,
    },
    serveur,
  };
}

let disque: Disque;
let stockage: Stockage;
let navigateur: ReturnType<Disque["stockage"]>;
let serveur: Map<string, Blob>;
let demandes: string[];

function bibliotheque(): Bibliotheque {
  let n = 0;
  return new Bibliotheque({
    opfs: disque.opfs,
    stockage,
    valider: (f) => validerMix(module, f),
    navigateur,
    uuid: () => `import-${++n}`,
    maintenant: () => 1_700_000_000_000,
    telecharger: async (url) => {
      demandes.push(url);
      const blob = serveur.get(url);
      return blob ? new Response(blob) : new Response("absent", { status: 404 });
    },
  });
}

const origines = { jeu: JEU, contenu: CONTENU };

beforeEach(async () => {
  disque = new Disque();
  stockage = await Stockage.ouvrir({ fabrique: new IDBFactory() });
  navigateur = disque.stockage();
  demandes = [];
});

describe("telechargerLivre", () => {
  it("télécharge le Mix livré dans mixes/<empreinte>/, avec une entrée `origine: \"livre\"`", async () => {
    const t = await livre("judge/taps");
    serveur = t.serveur;
    const progression: [number, number][] = [];

    const { entree, persistant } = await bibliotheque().telechargerLivre(t.livre, origines, (recus, total) => progression.push([recus, total]));

    expect(entree).toEqual({
      empreinte: t.livre.empreinte,
      titre: "Taps livré",
      artiste: "rro",
      licence: t.livre.licence,
      charts: t.livre.charts,
      duree: 12.5,
      importeLe: 1_700_000_000_000,
      origine: "livre",
    });
    expect(await stockage.mix(t.livre.empreinte)).toEqual(entree);
    expect(disque.racine.chemins()).toEqual(
      ["blue.flac", "chart_easy.json", "chart_expert.json", "green.flac", "mix.json", "red.flac"].map((c) => `mixes/${t.livre.empreinte}/${c}`),
    );
    expect(demandes.filter((u) => u.startsWith(CONTENU)).sort()).toEqual(t.livre.audio.map((c) => `${CONTENU}${t.livre.empreinte}/${c}`).sort());
    expect(progression.at(-1)).toEqual([t.livre.taille, t.livre.taille]);
    expect(persistant).toBe(true);
    expect(navigateur.etat.demandes).toBe(1);
  });

  it("télécharge un Mix livré en Opus (PRD M17, ticket 1)", async () => {
    // Les Stems Opus du golden sinus-3-lanes (4 s), avec un petit Chart.
    const fichiers = golden("opus/sinus-3-lanes");
    const chart = { format: 1, markers: [{ type: "tempo", start_us: 0, beat_us: 500000 }], notes: [{ type: "crossfade", target: "green", start_us: 1000000 }], zones: [] };
    fichiers.set("chart_expert.json", new Blob([JSON.stringify(chart)]));
    const t = await livre(fichiers, "sinus-opus");
    serveur = t.serveur;
    expect(t.livre.audio).toEqual(["blue.opus", "green.opus", "red.opus"]);

    const { entree } = await bibliotheque().telechargerLivre(t.livre, origines);

    expect(entree.origine).toBe("livre");
    expect([...(await bibliotheque().fichiers(entree.empreinte)).keys()].sort()).toEqual(["blue.opus", "chart_expert.json", "green.opus", "mix.json", "red.opus"]);
  });

  it("télécharge aussi les samples", async () => {
    const t = await livre("fx", "fx");
    serveur = t.serveur;
    const { entree } = await bibliotheque().telechargerLivre(t.livre, origines);
    expect([...(await bibliotheque().fichiers(entree.empreinte)).keys()].sort()).toEqual([...golden("fx").keys()].sort());
  });

  it("CA-3 : refuse un audio dont l'Empreinte diffère du manifeste, sans rien laisser", async () => {
    const t = await livre("judge/taps");
    serveur = t.serveur;
    // Un Stem ré-encodé : d'autres octets sous la même Empreinte.
    const url = `${CONTENU}${t.livre.empreinte}/green.flac`;
    const octets = new Uint8Array(await serveur.get(url)!.arrayBuffer());
    octets[octets.length - 1] ^= 0xff;
    serveur.set(url, new Blob([octets]));

    await expect(bibliotheque().telechargerLivre(t.livre, origines)).rejects.toThrow(/Empreinte du manifeste/);
    expect(disque.racine.chemins()).toEqual([]);
    expect(await stockage.mixes()).toEqual([]);
  });

  it("CA-3 : refuse un Chart dont l'Empreinte de Chart diffère du manifeste", async () => {
    const t = await livre("judge/taps");
    serveur = t.serveur;
    const charts = t.livre.charts.map((c) => (c.difficulte === "easy" ? { ...c, empreinteChart: "0".repeat(64) } : c));

    await expect(bibliotheque().telechargerLivre({ ...t.livre, charts }, origines)).rejects.toThrow(/Empreinte du manifeste/);
    expect(await stockage.mixes()).toEqual([]);
  });

  it("refuse un audio introuvable, avec son URL", async () => {
    const t = await livre("judge/taps");
    serveur = t.serveur;
    serveur.delete(`${CONTENU}${t.livre.empreinte}/red.flac`);

    await expect(bibliotheque().telechargerLivre(t.livre, origines)).rejects.toThrow(/red\.flac.*404/);
    expect(disque.racine.chemins()).toEqual([]);
  });

  it("ne retélécharge pas un Mix livré déjà en cache", async () => {
    const t = await livre("judge/taps");
    serveur = t.serveur;
    const premier = await bibliotheque().telechargerLivre(t.livre, origines);
    demandes = [];

    const second = await bibliotheque().telechargerLivre(t.livre, origines);

    expect(second.entree).toEqual(premier.entree);
    expect(demandes).toEqual([]);
  });

  it("un quota dépassé annule le téléchargement, comme à l'Import", async () => {
    const t = await livre("judge/taps");
    serveur = t.serveur;
    disque.quota = 1000;

    const erreur = await bibliotheque().telechargerLivre(t.livre, origines).catch((e: unknown) => e);

    expect(erreur).toBeInstanceOf(ErreurQuota);
    expect(disque.racine.chemins()).toEqual([]);
    expect(await stockage.mixes()).toEqual([]);
  });

  it("supprimé, il ne vide que le cache et se retélécharge", async () => {
    const t = await livre("judge/taps");
    serveur = t.serveur;
    const { entree } = await bibliotheque().telechargerLivre(t.livre, origines);
    await bibliotheque().supprimer(entree.empreinte);
    expect(disque.racine.chemins()).toEqual([]);

    const de_nouveau = await bibliotheque().telechargerLivre(t.livre, origines);

    expect(de_nouveau.entree).toEqual(entree);
  });

  it("le nettoyage retire sans message l'entrée d'un Mix livré dont le cache a disparu", async () => {
    const t = await livre("judge/taps");
    serveur = t.serveur;
    await bibliotheque().telechargerLivre(t.livre, origines);
    await disque.opfs.removeEntry("mixes", { recursive: true });

    expect(await bibliotheque().nettoyer()).toEqual([]);
    expect(await stockage.mixes()).toEqual([]);
  });
});
