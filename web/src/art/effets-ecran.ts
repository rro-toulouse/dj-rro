// Les ondes de choc et le glitch (ADR 0022) : un déplacement de l'image entière, après le bloom.

import { Vector2, Vector4 } from "three";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";

/** Ondes affichées à la fois. */
export const ONDES = 6;

/** Une onde à l'écran : son centre en coordonnées de texture, son rayon et sa force en part de la
 * hauteur. */
export interface OndeEcran {
  u: number;
  v: number;
  rayon: number;
  force: number;
}

export class EffetsEcranPass extends ShaderPass {
  constructor() {
    super({
      name: "EffetsEcran",
      uniforms: {
        tDiffuse: { value: null },
        ondes: { value: Array.from({ length: ONDES }, () => new Vector4()) },
        glitch: { value: 0 },
        temps: { value: 0 },
        ratio: { value: new Vector2(1, 1) },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse;
        uniform vec4 ondes[${ONDES}];
        uniform float glitch, temps;
        uniform vec2 ratio;
        varying vec2 vUv;
        float hasard(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        void main() {
          vec2 dep = vec2(0.0);
          for (int i = 0; i < ${ONDES}; i++) {
            if (ondes[i].w <= 0.0) continue;
            vec2 d = (vUv - ondes[i].xy) * ratio;
            float l = length(d) + 1e-4;
            float x = (l - ondes[i].z) / 0.045;
            dep -= d / l / ratio * exp(-x * x) * ondes[i].w;
          }
          // Le glitch : des bandes décalées, et les couleurs qui se séparent.
          float bande = floor(vUv.y * 90.0);
          dep.x += (hasard(vec2(bande, floor(temps * 24.0))) - 0.5) * 0.025 * glitch * step(0.72, hasard(vec2(bande * 0.37, floor(temps * 18.0))));
          vec2 ecart = dep * 0.35;
          vec2 q = vUv + dep;
          vec4 c = texture2D(tDiffuse, q);
          gl_FragColor = vec4(texture2D(tDiffuse, q + ecart).r, c.g, texture2D(tDiffuse, q - ecart).b, c.a);
        }`,
    });
    this.enabled = false;
  }

  /** Les effets d'une frame à l'instant `temps` (secondes) ; la passe est sautée sans effet. */
  regler(ondes: readonly OndeEcran[], glitch: number, temps: number, aspect: number): void {
    const u = this.uniforms;
    (u.ondes.value as Vector4[]).forEach((v, i) => {
      const o = ondes[ondes.length - 1 - i];
      v.set(o?.u ?? 0, o?.v ?? 0, o?.rayon ?? 0, o?.force ?? 0);
    });
    u.glitch.value = glitch;
    u.temps.value = temps;
    (u.ratio.value as Vector2).set(aspect, 1);
    this.enabled = ondes.length > 0 || glitch > 0;
  }
}
