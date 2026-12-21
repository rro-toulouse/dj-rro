// La Séparation d'un morceau en trois Lanes avec Spleeter 4 stems (#14, ADR 0016) : la STFT, les masques
// et la recomposition, que le graphe ONNX ne contient pas. Les réglages sont ceux de Deezer : 44,1 kHz,
// trames de 4096 échantillons tous les 1024, fenêtre de Hann périodique, blocs de 512 trames et 1024
// bandes modélisées (jusqu'à 11 kHz) ; au-delà, chaque masque prend sa moyenne sur la trame.

import type { Canaux } from "../import/importer-stems";

const NFFT = 4096;
const PAS = 1024;
const BINS = NFFT / 2 + 1;
const F = 1024;
const T = 512;

/** La Lane de chaque sortie du modèle : vocals (green), drums et bass (red), other (blue). */
const LANE = [0, 2, 2, 1];

/** Le modèle : pour les magnitudes `[2, blocs, 512, 1024]`, les estimations vocals, drums, bass, other. */
export type Inferer = (x: Float32Array<ArrayBuffer>, blocs: number) => Promise<Float32Array[]>;

const HANN = Float64Array.from({ length: NFFT }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / NFFT));
const COS = Float64Array.from({ length: NFFT / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / NFFT));
const SIN = Float64Array.from({ length: NFFT / 2 }, (_, i) => Math.sin((2 * Math.PI * i) / NFFT));
const RENVERSE = Uint16Array.from({ length: NFFT }, (_, i) => {
  let r = 0;
  for (let b = 0; 1 << b < NFFT; b++) r = (r << 1) | ((i >> b) & 1);
  return r;
});

/** FFT radix 2 de `NFFT` points, en place ; `signe` vaut -1 à l'aller, 1 au retour (sans division). */
function fft(re: Float64Array, im: Float64Array, signe: 1 | -1): void {
  for (let i = 0; i < NFFT; i++) {
    const j = RENVERSE[i];
    if (j > i) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let taille = 2; taille <= NFFT; taille *= 2) {
    const saut = NFFT / taille;
    for (let i = 0; i < NFFT; i += taille) {
      for (let j = 0; j < taille / 2; j++) {
        const wr = COS[j * saut];
        const wi = signe * SIN[j * saut];
        const a = i + j;
        const b = a + taille / 2;
        const tr = re[b] * wr - im[b] * wi;
        const ti = re[b] * wi + im[b] * wr;
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
      }
    }
  }
}

/** Sépare `morceau`, à 44,1 kHz, en ses Lanes green, blue et red, de même longueur. */
export async function separer(morceau: Canaux, inferer: Inferer, progres: (fait: number, total: number) => void = () => {}): Promise<Canaux[]> {
  const canaux = [morceau.gauche, morceau.droite];
  const n = canaux[0].length;
  const lanes: Canaux[] = [0, 1, 2].map(() => ({ gauche: new Float32Array(n), droite: new Float32Array(n) }));
  const enveloppe = new Float32Array(n);
  // Un silence de NFFT échantillons devant le morceau : chaque échantillon a ses quatre trames.
  const total = Math.ceil(Math.ceil((n + NFFT) / PAS) / T);
  const re = new Float64Array(NFFT);
  const im = new Float64Array(NFFT);
  const masque = new Float64Array(BINS);
  for (let bloc = 0; bloc < total; bloc++) {
    const spectre = new Float32Array(2 * T * BINS * 2);
    const x = new Float32Array(2 * T * F);
    for (let c = 0; c < 2; c++) {
      for (let t = 0; t < T; t++) {
        const debut = (bloc * T + t) * PAS - NFFT;
        for (let i = 0; i < NFFT; i++) {
          const j = debut + i;
          re[i] = j >= 0 && j < n ? canaux[c][j] * HANN[i] : 0;
          im[i] = 0;
        }
        fft(re, im, -1);
        for (let f = 0; f < BINS; f++) {
          spectre[((c * T + t) * BINS + f) * 2] = re[f];
          spectre[((c * T + t) * BINS + f) * 2 + 1] = im[f];
          if (f < F) x[(c * T + t) * F + f] = Math.hypot(re[f], im[f]);
        }
      }
    }
    const estimations = await inferer(x, 1);
    const somme = new Float32Array(2 * T * F);
    for (const y of estimations) {
      for (let i = 0; i < y.length; i++) somme[i] += y[i] * y[i];
    }
    for (let c = 0; c < 2; c++) {
      for (let t = 0; t < T; t++) {
        const debut = (bloc * T + t) * PAS - NFFT;
        const base = (c * T + t) * F;
        for (const [l, lane] of lanes.entries()) {
          masque.fill(0);
          for (const [s, y] of estimations.entries()) {
            if (LANE[s] !== l) continue;
            let moyenne = 0;
            for (let f = 0; f < F; f++) {
              const m = (y[base + f] ** 2 + 0.25e-10) / (somme[base + f] + 1e-10);
              masque[f] += m;
              moyenne += m;
            }
            for (let f = F; f < BINS; f++) masque[f] += moyenne / F;
          }
          for (let f = 0; f < BINS; f++) {
            re[f] = spectre[((c * T + t) * BINS + f) * 2] * masque[f];
            im[f] = spectre[((c * T + t) * BINS + f) * 2 + 1] * masque[f];
          }
          for (let f = 1; f < NFFT / 2; f++) {
            re[NFFT - f] = re[f];
            im[NFFT - f] = -im[f];
          }
          fft(re, im, 1);
          const sortie = c === 0 ? lane.gauche : lane.droite;
          for (let i = Math.max(0, -debut); i < NFFT && debut + i < n; i++) sortie[debut + i] += (re[i] / NFFT) * HANN[i];
        }
        if (c === 0) {
          for (let i = Math.max(0, -debut); i < NFFT && debut + i < n; i++) enveloppe[debut + i] += HANN[i] ** 2;
        }
      }
    }
    progres(bloc + 1, total);
  }
  for (const { gauche, droite } of lanes) {
    for (let i = 0; i < n; i++) {
      gauche[i] /= enveloppe[i];
      droite[i] /= enveloppe[i];
    }
  }
  return lanes;
}
