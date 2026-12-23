// Le Signal (ADR 0021), le fond de tous les menus : trois ondes, une par Stem, dans les couleurs du
// Thème. Avec un Extrait, chaque ligne est le son de son Stem ; sans lui, elles ondulent au repos. À
// l'écran de fin, elles dessinent la montée du score. Un seul fragment shader en plein écran, rendu
// par le WebGLRenderer du jeu, sans bloom : la lueur est dans le shader.

import { DataTexture, FloatType, Mesh, NearestFilter, OrthographicCamera, PlaneGeometry, RedFormat, Scene, ShaderMaterial, Vector2, Vector3, type WebGLRenderer } from "three";
import type { Theme, ThemeColor } from "../highway/theme";
import { Cadence } from "./cadence";
import { OndesDuSignal, POINTS, type EtatOndes } from "./ondes";

/** Ce que les menus montrent : la place et l'ampleur des ondes. */
export type ModeSignal = "titre" | "liste" | "reglages" | "fin";

const MODES: Record<ModeSignal, { centre: number; amplitude: number }> = {
  titre: { centre: 0.43, amplitude: 0.2 },
  liste: { centre: 0.36, amplitude: 0.12 },
  // Sous les commandes : les ondes ne passent pas derrière un formulaire.
  reglages: { centre: 0.025, amplitude: 0.026 },
  fin: { centre: 0.3, amplitude: 0.03 },
};

const FRAGMENT = /* glsl */ `
  uniform vec2 taille;
  uniform sampler2D ondes;
  uniform float temps, amplitude, centre, courbe, son;
  uniform vec3 niveaux, c0, c1, c2;

  float lire(float x, float ligne) {
    return texture2D(ondes, vec2((x + 0.5) / ${POINTS}.0, (ligne + 0.5) / 4.0)).r;
  }
  // Catmull-Rom : 256 points font une courbe lisse, même en 32:9.
  float echantillon(float u, float ligne) {
    float x = u * ${POINTS - 1}.0;
    float i = floor(x), t = x - i;
    float a = lire(max(i - 1.0, 0.0), ligne), b = lire(i, ligne);
    float c = lire(min(i + 1.0, ${POINTS - 1}.0), ligne), d = lire(min(i + 2.0, ${POINTS - 1}.0), ligne);
    return b + 0.5 * t * (c - a + t * (2.0 * a - 5.0 * b + 4.0 * c - d + t * (3.0 * (b - c) + d - a)));
  }
  float repos(float i, float x) {
    float f = 2.6 + i * 1.7;
    return (sin(x * f + i * 2.1 + temps * 0.7) * 0.7 + sin(x * f * 2.3 - temps * 1.1 + i) * 0.2)
      * (0.4 + 0.6 * pow(0.5 + 0.5 * sin(x * 0.9 + i * 1.7 - temps * 0.3), 2.0));
  }
  void main() {
    vec2 uv = gl_FragCoord.xy / taille.y;
    float u = gl_FragCoord.x / taille.x;
    vec3 total = vec3(0.0022, 0.0018, 0.0042);
    for (int k = 0; k < 3; k++) {
      float i = float(k);
      vec3 c = k == 0 ? c0 : k == 1 ? c1 : c2;
      float niveau = k == 0 ? niveaux.x : k == 1 ? niveaux.y : niveaux.z;
      float v = echantillon(u, i) * 2.6;
      float onde = mix(repos(i, uv.x), 1.35 * v / (1.0 + 0.35 * abs(v)), son);
      float y = centre + (1.0 - i) * 0.03 + onde * amplitude;
      y = mix(y, 0.17 + (0.42 - i * 0.045) * echantillon(u, 3.0) + (1.0 - i) * 0.012, courbe);
      // Une épaisseur constante malgré la pente.
      float ecart = abs(uv.y - y);
      float pente = pow(dFdx(y) * taille.y, 2.0);
      float d = ecart / sqrt(1.0 + pente);
      float trait = 1.0 - smoothstep(0.0014, 0.0030, d);
      // La lueur suit moins la pente : une montée raide ne fait pas une colonne de lumière.
      float halo = 0.0042 / (ecart / sqrt(1.0 + min(pente, 3.0)) + 0.007) * (0.6 + 0.5 * niveau * son);
      total += c * (trait * 1.7 + halo * halo * 1.1 + pow(halo, 1.35) * 0.09);
    }
    total = total / (1.0 + total * 0.35);
    gl_FragColor = vec4(pow(total, vec3(1.0 / 2.2)), 1.0);
  }
`;

const vecteur = (c: ThemeColor) => new Vector3(c.r, c.g, c.b);
const amortir = (de: number, vers: number, vitesse: number, dt: number) => de + (vers - de) * (1 - Math.exp(-vitesse * dt));

/** Ce que le jeu donne à chaque frame. */
export interface EtatSignal {
  mode: ModeSignal;
  /** Les derniers échantillons de chaque Stem de l'Extrait. */
  echantillons: readonly Float32Array[];
  /** Un Extrait joue. */
  son: boolean;
  /** La montée du score de la Partie finie, de 0 à son score final. */
  courbe: readonly number[];
}

export class SceneSignal {
  private readonly scene = new Scene();
  private readonly camera = new OrthographicCamera();
  private readonly ondes = new OndesDuSignal();
  private readonly donnees = new Float32Array(4 * POINTS);
  private readonly texture = new DataTexture(this.donnees, POINTS, 4, RedFormat, FloatType);
  private readonly uniforms;
  private courbe: readonly number[] = [];
  private readonly cadence = new Cadence();
  /** Passe au GPU après le dessin chronométré. */
  private borne: WebGLSync | null = null;

  /** `calme` : le joueur préfère moins d'animations ; les ondes ne montrent plus que les niveaux. */
  constructor(
    theme: Theme,
    private readonly calme: () => boolean = () => matchMedia("(prefers-reduced-motion: reduce)").matches,
  ) {
    this.texture.minFilter = this.texture.magFilter = NearestFilter;
    this.uniforms = {
      taille: { value: new Vector2() },
      ondes: { value: this.texture },
      temps: { value: 0 },
      amplitude: { value: MODES.liste.amplitude },
      centre: { value: MODES.liste.centre },
      courbe: { value: 0 },
      son: { value: 0 },
      niveaux: { value: new Vector3() },
      c0: { value: vecteur(theme.green) },
      c1: { value: vecteur(theme.blue) },
      c2: { value: vecteur(theme.red) },
    };
    const materiau = new ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: "void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }",
      fragmentShader: FRAGMENT,
      depthTest: false,
      depthWrite: false,
    });
    const plan = new Mesh(new PlaneGeometry(2, 2), materiau);
    plan.frustumCulled = false;
    this.scene.add(plan);
  }

  frame(renderer: WebGLRenderer, etat: EtatSignal, dt: number): void {
    const u = this.uniforms;
    const calme = this.calme();
    this.ondes.maj(etat.echantillons, dt);
    if (!calme) {
      this.donnees.set(this.ondes.points);
      u.temps.value += dt;
    }
    if (etat.courbe !== this.courbe) {
      this.courbe = etat.courbe;
      this.donnees.set(courbeEnPoints(etat.courbe), 3 * POINTS);
    }
    this.texture.needsUpdate = true;
    const [vert, bleu, rouge] = this.ondes.niveaux;
    u.niveaux.value.set(vert, bleu, rouge);
    const but = MODES[etat.mode];
    u.centre.value = amortir(u.centre.value, but.centre, 5, dt);
    u.amplitude.value = amortir(u.amplitude.value, but.amplitude, 6, dt);
    u.son.value = amortir(u.son.value, etat.son && !calme ? 1 : 0, 5, dt);
    u.courbe.value = amortir(u.courbe.value, etat.mode === "fin" ? 1 : 0, 3, dt);
    this.dessiner(renderer, performance.now());
  }

  /** Les ondes telles qu'elles sont à l'écran : la Partie qui commence en repart. */
  instantane(): EtatOndes {
    const { temps, centre, amplitude, son } = this.uniforms;
    return { temps: temps.value, centre: centre.value, amplitude: amplitude.value, son: son.value, points: this.donnees.slice(0, 3 * POINTS) };
  }

  /** Les menus laissent l'écran à la Partie. */
  interrompre(): void {
    this.cadence.interrompre();
  }

  /** Dessine, si la cadence le permet ; sinon, l'image d'avant reste. */
  private dessiner(renderer: WebGLRenderer, t: number): void {
    const gl = renderer.getContext() as WebGL2RenderingContext;
    const fini = this.borne === null || gl.getSyncParameter(this.borne, gl.SYNC_STATUS) !== gl.UNSIGNALED;
    if (!this.cadence.prete(t, fini)) {
      return;
    }
    renderer.getDrawingBufferSize(this.uniforms.taille.value);
    renderer.render(this.scene, this.camera);
    if (this.cadence.dessinee(t)) {
      gl.deleteSync(this.borne);
      this.borne = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
    }
  }
}

/** La courbe `scores` ramenée à {@link POINTS} points, de 0 à 1. */
export function courbeEnPoints(scores: readonly number[]): Float32Array {
  const points = new Float32Array(POINTS);
  const haut = Math.max(0, ...scores);
  if (haut > 0) {
    for (let i = 0; i < POINTS; i++) {
      const x = (i / (POINTS - 1)) * (scores.length - 1);
      const a = scores[Math.floor(x)];
      points[i] = (a + (scores[Math.ceil(x)] - a) * (x % 1)) / haut;
    }
  }
  return points;
}
