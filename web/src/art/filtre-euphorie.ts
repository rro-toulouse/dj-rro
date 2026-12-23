// Le filtre de l'Euphoria et la teinte du Rewind (ADR 0022), sur les couleurs linéaires de l'image,
// avant le tonemapping. La même formule, des mêmes constantes, en TypeScript (les tests sur les
// couleurs des Thèmes) et en GLSL (effets-ecran.ts).

import { ThemeColor } from "../highway/theme";

/** Poids de la luminance d'une couleur. */
const LUMINANCE = [0.3, 0.5, 0.2] as const;
/** Part de la couleur d'Euphoria dans la teinte que prennent les gris. */
const TEINTE_GRIS = 0.5;
/** Part de cette teinte mêlée à une couleur sans saturation. */
const MELANGE = 0.5;
/** Saturations entre lesquelles une couleur devient « franche » et garde la sienne. */
const FRANC_DE = 0.12;
const FRANC_A = 0.45;
/** Ajouté à la saturation : le presque noir n'est pas franc. */
const PLANCHER = 0.02;
/** Ce que le filtre ajoute aux noirs, en part de la couleur d'Euphoria, et de plus sur le temps. */
const NOIRS = 0.015;
const SOUFFLE = 0.4;
/** Ce qu'un Rewind plein tire vers sa couleur. */
const PART_REWIND = 0.6;

const luminance = (c: ThemeColor) => c.r * LUMINANCE[0] + c.g * LUMINANCE[1] + c.b * LUMINANCE[2];
const melange = (a: number, b: number, t: number) => a + (b - a) * t;
const adouci = (de: number, vers: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - de) / (vers - de)));
  return t * t * (3 - 2 * t);
};

/** La couleur `c` sous le filtre de couleur `teinte`, ouvert de `voile` (0 à 1) : les noirs et les
 * gris prennent la teinte, une couleur franche garde la sienne. */
export function filtrerEuphorie(c: ThemeColor, teinte: ThemeColor, voile: number, pulsation = 0): ThemeColor {
  const haut = Math.max(c.r, c.g, c.b);
  const franc = (haut - Math.min(c.r, c.g, c.b)) / (haut + PLANCHER);
  const part = MELANGE * (1 - adouci(FRANC_DE, FRANC_A, franc));
  const gris = luminance(c);
  const noirs = NOIRS * (1 + SOUFFLE * pulsation);
  const canal = (v: number, t: number) => {
    const teinteGris = gris * melange(1, t / luminance(teinte), TEINTE_GRIS);
    return melange(v, melange(v, teinteGris, part) + t * noirs, voile);
  };
  return new ThemeColor(canal(c.r, teinte.r), canal(c.g, teinte.g), canal(c.b, teinte.b));
}

/** La couleur `c` pendant un Rewind, tirée vers la couleur `teinte` à la mesure de `niveau`. */
export function teinterRewind(c: ThemeColor, teinte: ThemeColor, niveau: number): ThemeColor {
  const gris = luminance(c) / luminance(teinte);
  const k = PART_REWIND * niveau;
  return new ThemeColor(melange(c.r, gris * teinte.r, k), melange(c.g, gris * teinte.g, k), melange(c.b, gris * teinte.b, k));
}

/** Un nombre écrit comme un `float` de GLSL. */
const f = (n: number) => (Number.isInteger(n) ? `${n}.0` : `${n}`);

/** `filtrerEuphorie` et `teinterRewind` pour le shader. */
export const GLSL_FILTRE = /* glsl */ `
  const vec3 LUMINANCE = vec3(${LUMINANCE.map(f).join(", ")});
  vec3 filtrerEuphorie(vec3 c, vec3 teinte, float voile, float pulsation) {
    float haut = max(c.r, max(c.g, c.b));
    float franc = (haut - min(c.r, min(c.g, c.b))) / (haut + ${f(PLANCHER)});
    float part = ${f(MELANGE)} * (1.0 - smoothstep(${f(FRANC_DE)}, ${f(FRANC_A)}, franc));
    vec3 gris = dot(c, LUMINANCE) * mix(vec3(1.0), teinte / dot(teinte, LUMINANCE), ${f(TEINTE_GRIS)});
    vec3 filtree = mix(c, gris, part) + teinte * ${f(NOIRS)} * (1.0 + ${f(SOUFFLE)} * pulsation);
    return mix(c, filtree, voile);
  }
  vec3 teinterRewind(vec3 c, vec3 teinte, float niveau) {
    return mix(c, teinte * dot(c, LUMINANCE) / dot(teinte, LUMINANCE), ${f(PART_REWIND)} * niveau);
  }`;
