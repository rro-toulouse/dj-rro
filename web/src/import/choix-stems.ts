// Les trois fichiers d'un Import de Stems séparés (#11) : la Lane proposée pour chacun d'après son
// nom, et le titre du Mix. Le joueur corrige les Lanes à l'écran.

/** Les mots qui désignent une Lane, par ordre de confiance, dans l'ordre des Lanes. */
const MOTS = [
  ["vocals", "vocal", "voix", "voice", "green"],
  ["other", "autre", "instrumental", "melody", "accompaniment", "blue"],
  ["drums", "drum", "batterie", "percussion", "red", "bass", "basse"],
] as const;

const sansExtension = (nom: string) => nom.replace(/\.[^.]*$/, "");

/** `mot` comme un mot entier : ni précédé ni suivi d'une lettre. */
const entier = (mot: string) => new RegExp(`(?<!\\p{L})${mot}(?!\\p{L})`, "giu");

/**
 * La Lane (0 à 2 : green, blue, red) proposée pour chacun des trois noms : une permutation. Les noms
 * qui ne disent rien reçoivent les Lanes libres, dans l'ordre.
 */
export function attribuerLanes(noms: readonly string[]): number[] {
  const lanes: (number | undefined)[] = noms.map(() => undefined);
  // Du mot le plus sûr au moins sûr : « drums » prend red avant « bass ».
  for (let rang = 0; rang < Math.max(...MOTS.map((m) => m.length)); rang++) {
    MOTS.forEach((mots, lane) => {
      const mot = mots[rang];
      if (mot === undefined || lanes.includes(lane)) return;
      const i = noms.findIndex((n, i) => lanes[i] === undefined && entier(mot).test(sansExtension(n)));
      if (i >= 0) lanes[i] = lane;
    });
  }
  const libres = [0, 1, 2].filter((l) => !lanes.includes(l));
  return lanes.map((l) => l ?? libres.shift()!);
}

/** Le nom, sans son dernier mot de Lane ni les parenthèses et séparateurs qu'il laisse. */
function sansLane(nom: string): string {
  const base = sansExtension(nom);
  const trouves = MOTS.flat().flatMap((mot) => [...base.matchAll(entier(mot))]);
  const dernier = trouves.sort((a, b) => b.index - a.index)[0];
  if (!dernier) return "";
  return (base.slice(0, dernier.index) + base.slice(dernier.index + dernier[0].length))
    .replace(/\(\s*\)|\[\s*\]/g, "")
    .replace(/^[\s_.-]+|[\s_.-]+$/g, "");
}

/** Le titre tiré du premier nom qui porte autre chose que sa Lane ; vide sinon. */
export function titreDesStems(noms: readonly string[]): string {
  return noms.map(sansLane).find((t) => t !== "") ?? "";
}
