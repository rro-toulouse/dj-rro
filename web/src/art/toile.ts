// Le tampon où la scène d'une Partie se dessine, pour des bords lissés (MSAA) : `antialias` ne lisse que le
// canvas, alors que la scène se dessine dans les tampons d'EffectComposer.
//
// Le MSAA fait la moyenne des échantillons d'un pixel. Au bord d'un trait bien plus vif que l'écran ne
// l'affiche, cette moyenne sature encore, et le bord reste crénelé. Les matériaux de la scène sortent donc
// des couleurs comprimées sous 1, décomprimées après la moyenne : le bloom et le reste de la chaîne voient
// les mêmes couleurs qu'avant. Sous GENOU, rien ne change : les surfaces translucides se mêlent pareil.

import { HalfFloatType, type Material, NoBlending, ShaderMaterial, WebGLRenderTarget, type WebGLRenderer } from "three";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";
import { ECHANTILLONS, type Nettete } from "./nettete";

/** La composante la plus vive au-dessus de laquelle une couleur est comprimée, et sa plus grande valeur
 * une fois comprimée. */
const COMPRIMER = /* glsl */ `
  const float GENOU = 0.5;
  const float PLAFOND = 0.998;
  float vif(vec3 c) { return max(c.r, max(c.g, c.b)); }
  vec3 comprimer(vec3 c) {
    float m = vif(c);
    return m <= GENOU ? c : c * min(1.0 - GENOU * GENOU / m, PLAFOND) / m;
  }
  vec3 decomprimer(vec3 c) {
    float m = vif(c);
    return m <= GENOU ? c : c * GENOU * GENOU / (1.0 - min(m, PLAFOND)) / m;
  }`;

/** Vrai le temps d'un dessin dans le tampon lissé ; partagé par tous les matériaux de la scène. */
const COMPRESSION = { value: false };

/** Fait sortir de `materiau`, un matériau de three, des couleurs comprimées dans le tampon lissé. */
export function comprimable<M extends Material>(materiau: M): M {
  materiau.onBeforeCompile = (shader) => {
    shader.uniforms.compression = COMPRESSION;
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nuniform bool compression;\n${COMPRIMER}`)
      .replace("#include <opaque_fragment>", "#include <opaque_fragment>\nif (compression) gl_FragColor.rgb = comprimer(gl_FragColor.rgb);");
  };
  return materiau;
}

/** Une copie plein écran, qui applique `fonction` à chaque couleur. */
function copie(fonction: "comprimer" | "decomprimer"): FullScreenQuad {
  return new FullScreenQuad(
    new ShaderMaterial({
      uniforms: { image: { value: null } },
      vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
      fragmentShader: /* glsl */ `
        uniform sampler2D image; varying vec2 vUv;
        ${COMPRIMER}
        void main() { gl_FragColor = vec4(${fonction}(texture2D(image, vUv).rgb), 1.0); }`,
      blending: NoBlending,
      depthTest: false,
      depthWrite: false,
    }),
  );
}

export class Toile {
  private readonly tampon = new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: 0, resolveDepthBuffer: false });
  private readonly entree = copie("comprimer");
  private readonly sortie = copie("decomprimer");

  set nettete(nettete: Nettete) {
    const echantillons = ECHANTILLONS[nettete];
    if (this.tampon.samples !== echantillons) {
      this.tampon.samples = echantillons;
      // three ne réalloue le tampon qu'après l'avoir libéré.
      this.tampon.dispose();
    }
  }

  setSize(largeur: number, hauteur: number): void {
    this.tampon.setSize(largeur, hauteur);
  }

  /** Appelle `dessin`, qui rend la scène, et en laisse l'image dans `cible` ; `reprendre` : par-dessus
   * l'image déjà dans `cible`. En netteté basse, la scène se dessine droit dans `cible`. */
  dessiner(renderer: WebGLRenderer, cible: WebGLRenderTarget, reprendre: boolean, dessin: () => void): void {
    if (this.tampon.samples === 0) {
      renderer.setRenderTarget(cible);
      dessin();
      return;
    }
    if (reprendre) {
      this.copier(renderer, this.entree, cible, this.tampon);
    }
    renderer.setRenderTarget(this.tampon);
    COMPRESSION.value = true;
    dessin();
    COMPRESSION.value = false;
    this.copier(renderer, this.sortie, this.tampon, cible);
  }

  private copier(renderer: WebGLRenderer, quad: FullScreenQuad, source: WebGLRenderTarget, cible: WebGLRenderTarget): void {
    (quad.material as ShaderMaterial).uniforms.image.value = source.texture;
    renderer.setRenderTarget(cible);
    quad.render(renderer);
  }
}
