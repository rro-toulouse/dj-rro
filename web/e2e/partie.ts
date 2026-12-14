// Harnais du test CA-3 (PRD M13, ticket 3), importé dans la page par le serveur de dev : une Partie
// scriptée jouée dans un OfflineAudioContext à 48 kHz. Le rendu s'interrompt toutes les 4096 frames
// (`suspend()`), et `Partie.tick()` est appelé à chaque arrêt : c'est le tick des traces golden du
// Judge, et les commandes du Judge partent au moteur au début du tick suivant.

import { fichiersDuMix } from "../src/jeu/mix-golden";
import { MoteurWeb } from "../src/moteur/moteur-web";
import { encoderEnregistrement } from "../src/partie/enregistrement";
import * as P from "../src/partie/format";
import { JugePage } from "../src/partie/juge-page";
import { type CommandeJuge, type EtatJuge, Partie, type Resultat } from "../src/partie/partie";

/** Frames entre deux ticks, celles des traces (`tick_frames`). */
export const FRAMES_PAR_TICK = 4096;

export interface PartieScriptee {
  /** Dossier du Mix sous /golden/, terminé par `/`. */
  mix: string;
  /** 1 à 5 : Beginner à Expert. */
  difficulte: number;
  /** Nom de la Difficulté, celui du Chart (`chart_<nom>.json`). */
  nomDifficulte: string;
  /** Messages des commandes du script, 8 mots chacun, sans celles du Judge. */
  commandes: number[];
  /** Nombre de ticks à jouer. */
  ticks: number;
}

/** Un tick, au format des sorties attendues (`expected_<difficulté>.json`). */
export interface TickJson {
  clock: number;
  results: { kind: string; note: number; position: number; offset: number }[];
  commands: ({ kind: "set_euphoria"; on: boolean } | { kind: "trigger_rewind" })[];
  score: number;
  streak: number;
  multiplier: number;
  euphoria_segments: number;
  rewind_charges: number;
}

export interface PartieJouee {
  ticks: TickJson[];
  /** Commandes du script que la file a refusées. */
  refusees: number;
  evenementsJetes: number;
  finie: boolean;
  /** L'état du Judge au dernier tick. */
  etat: EtatJuge | null;
  /** L'Enregistrement de la Partie, compressé (PRD M16). */
  enregistrement: number[];
}

const RESULTATS = ["", "perfect", "good", "miss", "stray", "hold_complete", "hold_broken"];

const resultat = (r: Resultat) => ({ kind: RESULTATS[r.kind], note: r.note, position: r.position, offset: r.offset });

const commande = (c: CommandeJuge): TickJson["commands"][number] =>
  c.kind === P.CMD_EUPHORIA ? { kind: "set_euphoria", on: c.word !== 0 } : { kind: "trigger_rewind" };

/** Un onglet qui reste au premier plan. */
const visible = { hidden: false, addEventListener: () => {}, removeEventListener: () => {} };

export async function jouerPartie(s: PartieScriptee): Promise<PartieJouee> {
  // Un bloc de plus que le dernier tick : suspend() n'accepte qu'un instant avant la fin.
  const frames = s.ticks * FRAMES_PAR_TICK + 128;
  const contexte = new OfflineAudioContext({ numberOfChannels: 2, length: frames, sampleRate: 48_000 });
  const moteur = await MoteurWeb.creer("/rro_web.wasm", contexte);
  const framesMix = await moteur.loadMix(await fichiersDuMix(s.mix), s.difficulte);
  const chart = await (await fetch(`/golden/${s.mix}chart_${s.nomDifficulte}.json`)).arrayBuffer();
  const juge = JugePage.creer(await JugePage.compiler("/rro_page.wasm"), new Uint8Array(chart), s.difficulte, framesMix);
  const partie = new Partie(moteur, juge, { document: visible });
  const refusees = moteur.envoyerMessages(Int32Array.from(s.commandes));

  const ticks: TickJson[] = [];
  for (let k = 1; k <= s.ticks; k++) {
    void contexte.suspend((k * FRAMES_PAR_TICK) / 48_000).then(() => {
      const tick = partie.tick();
      const etat = partie.etat;
      ticks.push({
        clock: tick.snapshot?.outputClock ?? -1,
        results: tick.resultats.map(resultat),
        commands: tick.commandes.map(commande),
        score: etat?.score ?? -1,
        streak: etat?.streak ?? -1,
        multiplier: etat?.multiplier ?? -1,
        euphoria_segments: etat?.euphoriaSegments ?? -1,
        rewind_charges: etat?.rewindCharges ?? -1,
      });
      return contexte.resume();
    });
  }
  await contexte.startRendering();
  partie.detruire();
  juge.liberer();
  const enregistrement = Array.from(encoderEnregistrement(partie.enregistrement()));
  return { ticks, refusees, evenementsJetes: partie.evenementsJetes, finie: partie.finie, etat: partie.etat, enregistrement };
}
