// Le manifeste des Mix livrés (PRD M17, ticket 3 ; ADR 0019 amendé) : `content/manifeste.json`,
// copié dans `dist/` au build et servi avec le jeu, comme les `mix.json` et les Charts de chaque Mix
// livré, sous `content/<slug>/`. L'audio, lui, vient de l'origine du contenu (`lireConfiguration()`),
// rangé par Empreinte : `<contenu><empreinte>/<chemin>` pour chaque chemin de `audio`.
//
//   { "format": 1, "mixes": [ { "slug", "empreinte", "titre", "artiste", "licence",
//                               "charts": [{ "difficulte", "empreinteChart" }], "audio": [...], "taille", "duree" } ] }
//
// `taille` est le nombre d'octets de l'audio à télécharger, `duree` la durée du Mix en secondes. Le manifeste est régénéré par
// `tools/publish-content` (ticket 4).

import type { Licence } from "../bibliotheque/licence";
import { ErreurJoueur } from "../i18n/erreurs";
import { DIFFICULTES } from "../moteur/chargement";
import { stemDuFichier } from "../moteur/stems";
import type { ChartBibliotheque } from "../sauvegarde/stockage";

/** La version du format du manifeste. */
export const FORMAT_MANIFESTE = 1;

/** La licence d'un Mix, celle de son `mix.json` (PRD M17, ticket 2). */
export type LicenceMix = Licence;

/** Un Mix livré, tel que le manifeste le décrit. */
export interface MixLivre {
  /** Son dossier dans `content/` : `mix.json` et Charts. */
  slug: string;
  empreinte: string;
  titre: string;
  artiste: string;
  licence: LicenceMix;
  /** Ses Charts, dans l'ordre des Difficultés, avec leur Empreinte de Chart. */
  charts: ChartBibliotheque[];
  /** Les chemins de son audio, relatifs à `<contenu><empreinte>/` : Stems et samples. */
  audio: string[];
  /** Les octets de l'audio à télécharger. */
  taille: number;
  /** La durée du Mix, en secondes. */
  duree: number;
}

const SHA256 = /^[0-9a-f]{64}$/;
const SLUG = /^[a-z0-9][a-z0-9-]*$/;
const SAMPLE = /^samples\/\d{2}\.wav$/;
/** Un fichier audio d'un Mix livré : un Stem de la table des noms par Lane, ou un sample. */
const estAudio = (chemin: string) => stemDuFichier(chemin) !== undefined || SAMPLE.test(chemin);

const texte = (v: unknown): v is string => typeof v === "string";

/** Lève l'erreur d'une entrée mal formée. */
function refuser(i: number, raison: string): never {
  throw new ErreurJoueur("erreurs.manifeste.invalide", { mix: i + 1, raison });
}

function lireMix(brut: unknown, i: number): MixLivre {
  const m = (brut ?? {}) as Record<string, unknown>;
  if (!texte(m.slug) || !SLUG.test(m.slug)) refuser(i, "invalid slug");
  if (!texte(m.empreinte) || !SHA256.test(m.empreinte)) refuser(i, "invalid fingerprint");
  if (!texte(m.titre) || !texte(m.artiste)) refuser(i, "missing title or artist");
  const l = (m.licence ?? {}) as Record<string, unknown>;
  if (!texte(l.spdx) || !texte(l.auteur) || !texte(l.source)) refuser(i, "incomplete licence");
  if (!Array.isArray(m.charts) || m.charts.length === 0) refuser(i, "no Chart");
  const charts = m.charts.map((c: unknown) => {
    const { difficulte, empreinteChart } = (c ?? {}) as Record<string, unknown>;
    if (!texte(difficulte) || !(DIFFICULTES as readonly string[]).includes(difficulte)) refuser(i, "unknown Difficulty");
    if (!texte(empreinteChart) || !SHA256.test(empreinteChart)) refuser(i, "invalid Chart fingerprint");
    return { difficulte, empreinteChart };
  });
  if (!Array.isArray(m.audio) || !m.audio.every((a) => texte(a) && estAudio(a))) refuser(i, "audio outside the native format");
  if (typeof m.taille !== "number" || !Number.isSafeInteger(m.taille) || m.taille < 0) refuser(i, "invalid size");
  if (typeof m.duree !== "number" || !Number.isFinite(m.duree) || m.duree <= 0) refuser(i, "invalid duration");
  return {
    slug: m.slug,
    empreinte: m.empreinte,
    titre: m.titre,
    artiste: m.artiste,
    licence: { spdx: l.spdx, auteur: l.auteur, source: l.source },
    charts,
    audio: [...(m.audio as string[])],
    taille: m.taille,
    duree: m.duree,
  };
}

/** Les Mix livrés du manifeste `brut` (son JSON). Lève une `Error` lisible s'il est mal formé. */
export function lireManifeste(brut: unknown): MixLivre[] {
  const { format, mixes } = (brut ?? {}) as { format?: unknown; mixes?: unknown };
  if (format !== FORMAT_MANIFESTE) {
    throw new ErreurJoueur("erreurs.manifeste.format", { format: String(format) });
  }
  if (!Array.isArray(mixes)) {
    throw new ErreurJoueur("erreurs.manifeste.sansListe");
  }
  const livres = mixes.map(lireMix);
  const vues = new Set<string>();
  for (const { empreinte, titre } of livres) {
    if (vues.has(empreinte)) {
      throw new ErreurJoueur("erreurs.manifeste.doublon", { titre });
    }
    vues.add(empreinte);
  }
  return livres;
}

type Fetch = (url: string) => Promise<Response>;

/** Les Mix livrés du manifeste servi à `url` ; aucun s'il n'existe pas. */
export async function chargerManifeste(url: string, f: Fetch = (u) => fetch(u, { cache: "no-cache" })): Promise<MixLivre[]> {
  const r = await f(url);
  if (r.status === 404) {
    return [];
  }
  if (!r.ok) {
    throw new ErreurJoueur("erreurs.manifeste.indisponible", { statut: r.status });
  }
  let brut: unknown;
  try {
    brut = await r.json();
  } catch {
    throw new ErreurJoueur("erreurs.manifeste.illisible");
  }
  return lireManifeste(brut);
}
