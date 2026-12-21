// L'écoute de la vérification d'un Import (#12) : un extrait du Mix, avec un clic sur chaque temps de
// la Beat Grid du Chart, pour juger le BPM.

const FREQUENCE = 48_000;

/** Un passage du Mix, les trois Stems mêlés, à partir de `debut` secondes. */
export interface Extrait {
  debut: number;
  gauche: Float32Array<ArrayBuffer>;
  droite: Float32Array<ArrayBuffer>;
}

export interface Clic {
  /** En secondes depuis le début de l'extrait. */
  t: number;
  /** Le premier temps d'une mesure. */
  fort: boolean;
}

/**
 * Les clics des `duree` secondes à partir de `debut` : les temps de la Beat Grid du Chart `chart`, à
 * tempo constant (un Chart généré). Comme dans le moteur, elle se prolonge avant le premier Marker.
 */
export function instantsDesClics(chart: string, debut: number, duree: number): Clic[] {
  const { markers } = JSON.parse(chart) as { markers: { type: string; start_us: number; beat_us?: number }[] };
  const tempo = markers.find((m) => m.type === "tempo");
  if (!tempo?.beat_us) return [];
  const phase = tempo.start_us / 1e6;
  const temps = tempo.beat_us / 1e6;
  const clics: Clic[] = [];
  for (let n = Math.ceil((debut - phase) / temps); phase + n * temps < debut + duree; n++) {
    clics.push({ t: phase + n * temps - debut, fort: ((n % 4) + 4) % 4 === 0 });
  }
  return clics;
}

/** Joue l'extrait et ses clics sur la même horloge ; rend de quoi les arrêter. */
export function jouerExtrait(contexte: AudioContext, extrait: Extrait, chart: string): () => void {
  const tampon = contexte.createBuffer(2, extrait.gauche.length, FREQUENCE);
  tampon.copyToChannel(extrait.gauche, 0);
  tampon.copyToChannel(extrait.droite, 1);
  const source = contexte.createBufferSource();
  source.buffer = tampon;
  source.connect(contexte.destination);
  // Une marge, pour que le premier clic ne soit pas déjà passé.
  const depart = contexte.currentTime + 0.1;
  source.start(depart);
  const clics = instantsDesClics(chart, extrait.debut, extrait.gauche.length / FREQUENCE).map(({ t, fort }) => {
    const clic = contexte.createOscillator();
    const gain = contexte.createGain();
    clic.frequency.value = fort ? 1_600 : 1_000;
    gain.gain.setValueAtTime(0.5, depart + t);
    gain.gain.exponentialRampToValueAtTime(0.001, depart + t + 0.04);
    clic.connect(gain).connect(contexte.destination);
    clic.start(depart + t);
    clic.stop(depart + t + 0.05);
    return clic;
  });
  return () => {
    source.stop();
    for (const clic of clics) clic.stop();
  };
}
