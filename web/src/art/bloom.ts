// Post-traitement du style de M8 (ADR 0011), porté de NeonPostProcess (Unity) : bloom sur les
// émissifs, et tonemapping Neutral, qui garde la teinte des Notes vives (ACES les tire vers le
// blanc). Le bloom vient de three/addons, sans la librairie `postprocessing` (PRD M14).

import { NeutralToneMapping, Vector2, type Camera, type Scene, type WebGLRenderer } from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";

/** Seuil du bloom : ce qui dépasse (Notes, marqueurs) brille. L'intensité vient du Thème (forceUnreal). */
export const SEUIL_BLOOM = 0.9;

/** Étalement du halo, le `scatter` du bloom de Unity. */
export const RAYON_BLOOM = 0.7;

/** Poids des 5 niveaux de flou de UnrealBloomPass (`bloomFactors`, three 0.187). */
const FACTEURS_UNREAL = [1.0, 0.8, 0.6, 0.4, 0.2];

/**
 * Force de UnrealBloomPass qui donne au bloom le gain `intensite`, celui de l'intensité du bloom de
 * Unity. Le shader de composition de UnrealBloomPass ajoute 3 × force × Σ lerpBloomFactor(f) fois
 * les niveaux de flou ; avec le rayon de 0,7, ses poids font 3 : passer l'intensité telle quelle en
 * force donnait un bloom 9 fois trop fort, un halo blanc sur la ligne de frappe et la platine.
 */
export function forceUnreal(intensite: number, rayon: number): number {
  const poids = FACTEURS_UNREAL.reduce((somme, f) => somme + f + (1.2 - 2 * f) * rayon, 0);
  return intensite / (3 * poids);
}

export interface PostTraitement {
  readonly composer: EffectComposer;
  readonly bloom: UnrealBloomPass;
}

/**
 * Chaîne de rendu de la scène : rendu, bloom, puis sortie (tonemapping et sRGB). La scène se dessine
 * par `composer.render()` ; `composer.setSize` suit la taille du canvas.
 */
export function creerPostTraitement(
  renderer: WebGLRenderer,
  scene: Scene,
  camera: Camera,
  intensiteBloom: number,
): PostTraitement {
  renderer.toneMapping = NeutralToneMapping;
  const composer = new EffectComposer(renderer);
  const taille = renderer.getSize(new Vector2());
  const bloom = new UnrealBloomPass(taille, forceUnreal(intensiteBloom, RAYON_BLOOM), RAYON_BLOOM, SEUIL_BLOOM);
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  return { composer, bloom };
}
