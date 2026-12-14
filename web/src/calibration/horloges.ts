// Horloges de l'écran de calibration (PRD M14, ticket 5) : le métronome, joué par la page sur un
// AudioContext, et le flash, allumé dans requestAnimationFrame. Comme en M7b, le clic n'est pas joué
// par le moteur.
//
// Toutes les dates données à l'écran sont en secondes sur l'horloge de `performance.now()`, celle de
// `KeyboardEvent.timeStamp` et des frames de requestAnimationFrame :
//   - un clic est daté à l'instant où il est entendu : instant de sa sortie de l'AudioContext, plus
//     `baseLatency + outputLatency`, la latence que le moteur retire de la Song Position (commande 9).
//     L'offset audio mesuré est donc ce que cette latence annoncée ne couvre pas ;
//   - un flash est daté à l'instant du frame qui le dessine, comme le highway dessine la position du
//     frame. L'offset vidéo mesuré est le retard de l'affichage sur ce frame.

/** Ce que `instantEntendu` lit de l'AudioContext. */
export interface HorlogeAudio {
  currentTime: number;
  baseLatency?: number;
  outputLatency?: number;
}

/** Instant, en secondes sur l'horloge de `performance.now()`, où le son planifié à `t` (temps de
 * `contexte`) est entendu. `maintenantMs` : `performance.now()` lu avec `contexte.currentTime`. */
export function instantEntendu(t: number, contexte: HorlogeAudio, maintenantMs: number): number {
  const latence = (contexte.baseLatency ?? 0) + (contexte.outputLatency ?? 0);
  return maintenantMs / 1000 + (t - contexte.currentTime) + latence;
}

/** Temps réguliers à planifier un peu à l'avance : une période entre deux, à partir de `prochain`. */
export class Planificateur {
  constructor(
    private prochain: number,
    private readonly periode: number,
    private readonly horizon: number,
  ) {}

  /** Les temps pas encore rendus qui tombent avant `maintenant + horizon`. */
  aPlanifier(maintenant: number): number[] {
    const dus: number[] = [];
    while (this.prochain < maintenant + this.horizon) {
      dus.push(this.prochain);
      this.prochain += this.periode;
    }
    return dus;
  }
}

/** État du flash à un frame : allumé ou non, et l'instant du temps qu'il marque s'il s'allume à ce
 * frame. */
export interface EtatFlash {
  allume: boolean;
  temps: number | null;
}

/** Flash régulier, en secondes : il s'allume au premier frame qui suit chaque temps de la grille,
 * pour `duree`. Un frame en retard de plusieurs périodes ne donne qu'un flash. */
export class Flash {
  private readonly grille: Planificateur;
  private finAllume = Number.NEGATIVE_INFINITY;

  constructor(
    debut: number,
    periode: number,
    private readonly duree: number,
  ) {
    this.grille = new Planificateur(debut, periode, 0);
  }

  tic(maintenant: number): EtatFlash {
    if (this.grille.aPlanifier(maintenant).length > 0) {
      this.finAllume = maintenant + this.duree;
      return { allume: true, temps: maintenant };
    }
    return { allume: maintenant < this.finAllume, temps: null };
  }
}

/** Clic de 30 ms : un 1 kHz qui décroît vite, attaque franche pour un repère net (comme en M7b). */
export function clic(frequence: number): Float32Array<ArrayBuffer> {
  const n = Math.round((frequence * 3) / 100);
  const son = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / frequence;
    son[i] = 0.8 * Math.sin(2 * Math.PI * 1000 * t) * Math.exp(-t * 150);
  }
  return son;
}

/** Avance du premier clic, et horizon de planification, en secondes. */
const PREMIER_CLIC_S = 0.5;
const HORIZON_S = 0.2;
const TIC_MS = 25;

/** Métronome sur un AudioContext : les clics sont planifiés 0,2 s à l'avance, et chacun est donné
 * à `surTemps` à l'instant où il sera entendu. */
export class Metronome {
  private minuterie: ReturnType<typeof setInterval> | null = null;
  private readonly sources = new Set<AudioBufferSourceNode>();
  private readonly tampon: AudioBuffer;

  constructor(private readonly contexte: AudioContext) {
    const son = clic(contexte.sampleRate);
    this.tampon = contexte.createBuffer(1, son.length, contexte.sampleRate);
    this.tampon.copyToChannel(son, 0);
  }

  demarrer(periode: number, surTemps: (secondes: number) => void): void {
    this.arreter();
    const grille = new Planificateur(this.contexte.currentTime + PREMIER_CLIC_S, periode, HORIZON_S);
    const tic = () => {
      const maintenant = performance.now();
      for (const t of grille.aPlanifier(this.contexte.currentTime)) {
        const source = this.contexte.createBufferSource();
        source.buffer = this.tampon;
        source.connect(this.contexte.destination);
        source.onended = () => this.sources.delete(source);
        source.start(t);
        this.sources.add(source);
        surTemps(instantEntendu(t, this.contexte, maintenant));
      }
    };
    tic();
    this.minuterie = setInterval(tic, TIC_MS);
  }

  /** Arrête la planification et coupe les clics déjà planifiés. */
  arreter(): void {
    if (this.minuterie !== null) {
      clearInterval(this.minuterie);
      this.minuterie = null;
    }
    for (const source of this.sources) {
      source.stop();
      source.disconnect();
    }
    this.sources.clear();
  }
}
