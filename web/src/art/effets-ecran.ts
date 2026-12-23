// Ce qui touche l'image entière, après le bloom (ADR 0022) : les ondes de choc et le glitch, le
// filtre de l'Euphoria avec son anneau et la lueur de son horizon, et la teinte du Rewind.

import { Vector2, Vector3, Vector4 } from "three";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import type { ThemeColor } from "../highway/theme";
import { rayonDeLAnneau } from "../scene/euphorie";
import { GLSL_FILTRE } from "./filtre-euphorie";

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

/** L'Euphoria et le Rewind à l'écran : leurs niveaux (0 à 1), la pulsation du temps, la ligne de
 * frappe d'où part l'anneau et l'horizon, en coordonnées de texture, et les couleurs du Thème. */
export interface AmbianceEcran {
  euphorie: number;
  rembobinage: number;
  pulsation: number;
  calme: boolean;
  foyer: { u: number; v: number };
  horizon: { u: number; v: number };
  teinteEuphorie: ThemeColor;
  teinteRewind: ThemeColor;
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
        euphorie: { value: 0 },
        rembobinage: { value: 0 },
        pulsation: { value: 0 },
        rayon: { value: 0 },
        calme: { value: 0 },
        foyer: { value: new Vector2() },
        horizon: { value: new Vector2() },
        teinteEuphorie: { value: new Vector3() },
        teinteRewind: { value: new Vector3() },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse;
        uniform vec4 ondes[${ONDES}];
        uniform float glitch, temps;
        uniform vec2 ratio, foyer, horizon;
        uniform float euphorie, rembobinage, pulsation, rayon, calme;
        uniform vec3 teinteEuphorie, teinteRewind;
        varying vec2 vUv;
        ${GLSL_FILTRE}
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
          // L'Euphoria : un disque qui s'ouvre depuis la ligne de frappe, puis s'y referme ; en
          // mouvement réduit, un fondu.
          vec2 df = (vUv - foyer) * ratio;
          float lf = length(df) + 1e-4;
          float xf = (lf - rayon) / 0.02;
          float bord = exp(-xf * xf) * min(1.0, 6.0 * euphorie * (1.0 - euphorie)) * (1.0 - calme);
          float disque = (1.0 - smoothstep(rayon - 0.3, rayon + 0.02, lf)) * smoothstep(0.0, 0.12, euphorie);
          float voile = mix(disque, euphorie, calme);
          dep -= df / lf / ratio * bord * 0.012;
          vec2 ecart = dep * 0.35;
          vec2 q = vUv + dep;
          vec4 c = texture2D(tDiffuse, q);
          vec3 image = vec3(texture2D(tDiffuse, q + ecart).r, c.g, texture2D(tDiffuse, q - ecart).b);
          image = teinterRewind(image, teinteRewind, rembobinage);
          image = filtrerEuphorie(image, teinteEuphorie, voile, pulsation);
          // La lueur de l'horizon respire sur le temps.
          vec2 h = (vUv - horizon) * ratio * vec2(0.75, 2.6);
          image += teinteEuphorie * exp(-dot(h, h) * 3.2) * voile * (0.034 + pulsation * 0.03);
          image += teinteEuphorie * bord * 0.6;
          gl_FragColor = vec4(image, c.a);
        }`,
    });
    this.enabled = false;
  }

  /** Les effets d'une frame à l'instant `temps` (secondes) ; la passe est sautée sans effet. */
  regler(ondes: readonly OndeEcran[], glitch: number, temps: number, aspect: number, ambiance: AmbianceEcran): void {
    const u = this.uniforms;
    (u.ondes.value as Vector4[]).forEach((v, i) => {
      const o = ondes[ondes.length - 1 - i];
      v.set(o?.u ?? 0, o?.v ?? 0, o?.rayon ?? 0, o?.force ?? 0);
    });
    u.glitch.value = glitch;
    u.temps.value = temps;
    (u.ratio.value as Vector2).set(aspect, 1);
    const { euphorie, rembobinage, pulsation, calme, foyer, horizon, teinteEuphorie, teinteRewind } = ambiance;
    u.euphorie.value = euphorie;
    u.rembobinage.value = rembobinage;
    u.pulsation.value = pulsation;
    u.rayon.value = rayonDeLAnneau(euphorie);
    u.calme.value = calme ? 1 : 0;
    (u.foyer.value as Vector2).set(foyer.u, foyer.v);
    (u.horizon.value as Vector2).set(horizon.u, horizon.v);
    (u.teinteEuphorie.value as Vector3).set(teinteEuphorie.r, teinteEuphorie.g, teinteEuphorie.b);
    (u.teinteRewind.value as Vector3).set(teinteRewind.r, teinteRewind.g, teinteRewind.b);
    this.enabled = ondes.length > 0 || glitch > 0 || euphorie > 0 || rembobinage > 0;
  }
}
