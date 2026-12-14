// Calibration de la latence par taps (engine.md §2, PRD M7b, PRD M14 ticket 5), sans DOM
// ni Web Audio : testé par Vitest.
//
// Chaque tap se mesure sur le temps (clic ou flash) le plus proche : écart = tap − temps. Un tap en
// retard donne un écart positif. Règle des valeurs aberrantes, en deux temps :
//   1. un tap à plus d'une demi-période (médiane des intervalles entre temps) de tout temps est
//      écarté : il tombe hors du métronome ;
//   2. parmi les autres, on garde les écarts à moins de max(3 × MAD, 5 ms) de la médiane, où MAD
//      est la médiane des écarts absolus à la médiane.
// L'offset est la moyenne des écarts gardés, arrondie à la µs (demi : loin de zéro). Il faut au
// moins deux temps et MINIMUM_TAPS taps gardés, sinon il n'y a pas de résultat.
//
// Sens : un offset positif veut dire que le joueur perçoit le temps en retard. C'est le sens de la
// commande SetOffsets : l'offset audio est retiré de la Song Position, l'offset vidéo avance la
// position affichée.

export const MINIMUM_TAPS = 4;
export const FACTEUR_MAD = 3;
export const TOLERANCE_MINIMALE_S = 0.005;

/** Résultat d'une mesure : l'offset en µs et le nombre de taps gardés et écartés. */
export interface MesureTaps {
  offsetUs: number;
  tapsGardes: number;
  tapsEcartes: number;
}

/** Mesure l'offset des `taps` sur les `temps`, en secondes sur une même horloge quelconque, dans
 * n'importe quel ordre. `null` : moins de deux temps, ou trop peu de taps réguliers. */
export function mesurerTaps(temps: readonly number[], taps: readonly number[]): MesureTaps | null {
  if (temps.length < 2) {
    return null;
  }
  const tries = [...temps].sort((a, b) => a - b);
  const intervalles = tries.slice(1).map((t, i) => t - tries[i]);
  const demiPeriode = mediane(intervalles) / 2;

  const ecarts = taps.map((tap) => tap - plusProche(tries, tap)).filter((e) => Math.abs(e) <= demiPeriode);
  if (ecarts.length < MINIMUM_TAPS) {
    return null;
  }

  const m = mediane(ecarts);
  const tolerance = Math.max(FACTEUR_MAD * mediane(ecarts.map((e) => Math.abs(e - m))), TOLERANCE_MINIMALE_S);
  const gardes = ecarts.filter((e) => Math.abs(e - m) <= tolerance);
  if (gardes.length < MINIMUM_TAPS) {
    return null;
  }

  const moyenneUs = (gardes.reduce((s, e) => s + e, 0) / gardes.length) * 1_000_000;
  return {
    offsetUs: arrondiLoinDeZero(moyenneUs),
    tapsGardes: gardes.length,
    tapsEcartes: taps.length - gardes.length,
  };
}

/** Temps le plus proche de `t` dans `tries` (trié, non vide) ; à égale distance, le premier. */
function plusProche(tries: readonly number[], t: number): number {
  let bas = 0;
  let haut = tries.length;
  while (bas < haut) {
    const milieu = (bas + haut) >> 1;
    if (tries[milieu] < t) {
      bas = milieu + 1;
    } else {
      haut = milieu;
    }
  }
  if (bas === 0) {
    return tries[0];
  }
  if (bas === tries.length) {
    return tries[bas - 1];
  }
  return t - tries[bas - 1] <= tries[bas] - t ? tries[bas - 1] : tries[bas];
}

function mediane(valeurs: readonly number[]): number {
  const tries = [...valeurs].sort((a, b) => a - b);
  const n = tries.length;
  return n % 2 === 1 ? tries[n >> 1] : (tries[n / 2 - 1] + tries[n / 2]) / 2;
}

/** `Math.round` arrondit les demis vers +∞ ; C# (`MidpointRounding.AwayFromZero`) loin de zéro. */
function arrondiLoinDeZero(x: number): number {
  return Math.sign(x) * Math.round(Math.abs(x)) || 0;
}
