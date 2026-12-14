// Assets du jeu (ADR 0011, PRD M14 ticket 2) : des .glb exportés de Blender par tools/build-art.ps1
// dans public/art/<Catégorie>/<Nom>.glb, servis tels quels et chargés par leur chemin, pour qu'une
// Skin puisse les remplacer Emplacement par Emplacement.
//
// Orientation : dans Three.js, la droite du joueur est +X, le haut +Y et l'horizon −Z (la caméra
// regarde vers −Z). Un point de la scène Unity (X, Y, Z) se lit donc (X, Y, −Z).

import type { Group } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

/** Sous-dossier d'un asset, comme CATEGORY dans tools/blender/assets/. */
export type Categorie = "Highway" | "Turntable" | "Booth";

/** Chemin servi d'un asset, sous la base de la page (`/` en dev). */
export function cheminAsset(categorie: Categorie, nom: string, base: string = import.meta.env.BASE_URL): string {
  return `${base}art/${categorie}/${nom}.glb`;
}

/** Scène d'un .glb déjà lu : les maillages gardent leurs noms et leurs matériaux repères (M_). */
export async function lireAsset(donnees: ArrayBuffer): Promise<Group> {
  const gltf = await new GLTFLoader().parseAsync(donnees, "");
  return gltf.scene;
}

/** Télécharge et lit l'asset `nom` de `categorie`. */
export async function chargerAsset(categorie: Categorie, nom: string): Promise<Group> {
  const gltf = await new GLTFLoader().loadAsync(cheminAsset(categorie, nom));
  return gltf.scene;
}
