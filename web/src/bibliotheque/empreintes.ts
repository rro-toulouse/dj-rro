// Les Empreintes d'un Mix importé (PRD M16, ticket 2 ; ADR 0017 amendé ; CONTEXT.md) : SHA-256
// (`crypto.subtle`) des octets des fichiers, dans l'ordre des chemins (Stems green, blue, red, Charts
// par Difficulté, samples), chacun précédé de son chemin et de sa taille : `<chemin>\0<taille>\0`,
// puis ses octets. Le titre et l'artiste (`mix.json`) n'en font pas partie.
//
// - Empreinte du Mix : Stems, Charts et samples.
// - Empreinte de Chart, une par Difficulté : les trois Stems et ce Chart. C'est la clé des scores.
//
// `crypto.subtle.digest` ne hache pas en flux : les octets couverts sont mis bout à bout dans un seul
// tampon, le temps du calcul.

import { DIFFICULTES } from "../moteur/chargement";
import { NOMS_DES_STEMS } from "../moteur/stems";

/** Les chemins des Stems, dans l'ordre de leur table : un Mix n'en a qu'un par Lane (PRD M17). */
const STEMS = NOMS_DES_STEMS.map((s) => s.chemin);

const chart = (difficulte: string) => `chart_${difficulte}.json`;
const SAMPLE = /^samples\/\d{2}\.wav$/;

/** Les chemins de `chemins` que l'Empreinte du Mix couvre, dans leur ordre. */
export function cheminsCouverts(chemins: Iterable<string>): string[] {
  const presents = new Set(chemins);
  return [
    ...STEMS.filter((s) => presents.has(s)),
    ...DIFFICULTES.map(chart).filter((c) => presents.has(c)),
    ...[...presents].filter((c) => SAMPLE.test(c)).sort(),
  ];
}

export interface Empreintes {
  /** L'Empreinte du Mix, en hexadécimal. */
  empreinte: string;
  /** L'Empreinte de Chart de chaque Difficulté du Mix (`easy`, `expert`…), dans l'ordre. */
  charts: Record<string, string>;
}

/** Un fichier couvert : son en-tête (chemin et taille) et ses octets. */
interface Bloc {
  entete: Uint8Array;
  octets: Uint8Array;
}

async function blocs(fichiers: Map<string, Blob>, chemins: string[]): Promise<Bloc[]> {
  const encodeur = new TextEncoder();
  return Promise.all(
    chemins.map(async (chemin) => {
      const blob = fichiers.get(chemin)!;
      return {
        entete: encodeur.encode(`${chemin}\0${blob.size}\0`),
        octets: new Uint8Array(await blob.arrayBuffer()),
      };
    }),
  );
}

async function sha256(blocs: Bloc[]): Promise<string> {
  const total = blocs.reduce((n, b) => n + b.entete.length + b.octets.length, 0);
  const tampon = new Uint8Array(total);
  let i = 0;
  for (const { entete, octets } of blocs) {
    tampon.set(entete, i);
    i += entete.length;
    tampon.set(octets, i);
    i += octets.length;
  }
  const hache = new Uint8Array(await crypto.subtle.digest("SHA-256", tampon));
  return Array.from(hache, (o) => o.toString(16).padStart(2, "0")).join("");
}

/** Les Empreintes du Mix dont `fichiers` donne les fichiers, par chemin relatif au Mix. */
export async function calculerEmpreintes(fichiers: Map<string, Blob>): Promise<Empreintes> {
  const chemins = cheminsCouverts(fichiers.keys());
  const lus = await blocs(fichiers, chemins);
  const parChemin = new Map(chemins.map((c, i) => [c, lus[i]]));
  const stems = STEMS.flatMap((s) => parChemin.get(s) ?? []);
  const charts: Record<string, string> = {};
  for (const difficulte of DIFFICULTES) {
    const bloc = parChemin.get(chart(difficulte));
    if (bloc) {
      charts[difficulte] = await sha256([...stems, bloc]);
    }
  }
  return { empreinte: await sha256(lus), charts };
}
