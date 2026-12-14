// Mix de test servis par la route /golden/ du serveur de dev (vite.config.ts) : la page du jeu les
// fait jouer par le moteur (PRD M14, ticket 3), les tests du navigateur aussi (PRD M12, ticket 5).

/** Les fichiers du Mix `dossier` (chemin sous /golden/, terminé par `/`), par leur chemin dans le Mix. */
export async function fichiersDuMix(dossier: string): Promise<Map<string, Blob>> {
  const liste = (await (await fetch("/golden/index.json")).json()) as string[];
  const fichiers = new Map<string, Blob>();
  for (const chemin of liste.filter((c) => c.startsWith(dossier))) {
    fichiers.set(chemin.slice(dossier.length), await (await fetch(`/golden/${chemin}`)).blob());
  }
  if (fichiers.size === 0) {
    throw new Error(`no file under /golden/${dossier}: the route only exists on the dev server`);
  }
  return fichiers;
}
