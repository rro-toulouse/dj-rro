// Post-traitement néon (ADR 0011, PRD M14 ticket 2, #270) : bloom de three/addons sur les émissifs,
// aux réglages de NeonPostProcess dans Unity, et tonemapping Neutral. Le rendu lui-même se juge à
// l'œil (ticket 6, `manuel`) : ici, la chaîne de passes et ses paramètres.

import { NeutralToneMapping, PerspectiveCamera, Scene, Vector2, type WebGLRenderer } from "three";
import { AfterimagePass } from "three/addons/postprocessing/AfterimagePass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { EffetsEcranPass } from "../src/art/effets-ecran";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { creerPostTraitement, forceUnreal, RAYON_BLOOM, SEUIL_BLOOM } from "../src/art/bloom";
import { RenduNet, RenduTraine } from "../src/art/remanence";

/**
 * Gain total du bloom de UnrealBloomPass pour la force `force` et le rayon `rayon` : son shader de
 * composition fait 3 × force × Σ lerpBloomFactor(f) sur ses 5 niveaux de flou (three 0.187).
 */
function gainUnreal(force: number, rayon: number): number {
  const poids = [1.0, 0.8, 0.6, 0.4, 0.2].map((f) => f + (1.2 - 2 * f) * rayon);
  return 3 * force * poids.reduce((a, b) => a + b, 0);
}

/** Ce qu'EffectComposer lit d'un renderer à sa création : sa taille et sa densité de pixels. */
function faux(largeur: number, hauteur: number) {
  return {
    toneMapping: 0,
    getPixelRatio: () => 1,
    getSize: (v: Vector2) => v.set(largeur, hauteur),
  } as unknown as WebGLRenderer;
}

// AfterimagePass prend la taille de la fenêtre avant celle du composer.
beforeAll(() => vi.stubGlobal("window", { innerWidth: 1920, innerHeight: 1080 }));

describe("post-traitement néon", () => {
  it("rend la traînée et sa rémanence, puis ce qui reste net, le bloom, les effets d'écran et la sortie", () => {
    const { composer } = creerPostTraitement(faux(1920, 1080), new Scene(), new PerspectiveCamera(), 1.6);
    expect(composer.passes.map((p) => p.constructor)).toEqual([RenduTraine, AfterimagePass, RenduNet, UnrealBloomPass, EffetsEcranPass, OutputPass]);
  });

  it("sans rémanence, un seul rendu de toute la scène", () => {
    const { composer, remanence } = creerPostTraitement(faux(1920, 1080), new Scene(), new PerspectiveCamera(), 1.6);
    remanence(null);
    expect(composer.passes.filter((p) => p.enabled).map((p) => p.constructor)).toEqual([RenduNet, UnrealBloomPass, OutputPass]);
  });

  it("la rémanence s'éteint à la même vitesse à 30 comme à 60 images par seconde", () => {
    const { composer, remanence } = creerPostTraitement(faux(1920, 1080), new Scene(), new PerspectiveCamera(), 1.6);
    const passe = composer.passes[1] as AfterimagePass;
    remanence(1 / 60);
    const soixante = passe.damp;
    remanence(1 / 30);
    expect(passe.damp).toBeCloseTo(soixante ** 2, 10);
    expect(passe.enabled).toBe(true);
  });

  it("le gain du bloom est l'intensité du Thème, comme dans Unity, et non 9 fois plus", () => {
    for (const intensite of [0.6, 1.2, 1.6]) {
      expect(gainUnreal(forceUnreal(intensite, RAYON_BLOOM), RAYON_BLOOM)).toBeCloseTo(intensite, 10);
    }
  });

  it("le bloom prend l'intensité du Thème et le seuil de Unity : seul ce qui dépasse brille", () => {
    const { bloom } = creerPostTraitement(faux(1920, 1080), new Scene(), new PerspectiveCamera(), 1.6);
    expect(bloom.strength).toBe(forceUnreal(1.6, RAYON_BLOOM));
    expect(gainUnreal(bloom.strength, bloom.radius)).toBeCloseTo(1.6, 10);
    expect(bloom.threshold).toBe(SEUIL_BLOOM);
    expect(SEUIL_BLOOM).toBe(0.9);
    expect(bloom.radius).toBe(RAYON_BLOOM);
    expect(bloom.resolution.toArray()).toEqual([1920, 1080]);
  });

  it("tonemapping Neutral : il garde la teinte des Notes vives", () => {
    const rendu = faux(1280, 720);
    creerPostTraitement(rendu, new Scene(), new PerspectiveCamera(), 1);
    expect(rendu.toneMapping).toBe(NeutralToneMapping);
  });
});
