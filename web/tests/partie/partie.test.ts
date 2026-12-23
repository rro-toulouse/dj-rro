// La boucle de Partie (PRD M13, ticket 3, CA-4) contre un faux moteur et un faux Judge : ordre des
// appels, commandes du Judge, pause, reprise, arrière-plan, fin et Engine Events jetés. Le
// jugement lui-même est testé en Rust (rro-judge, rro-page) ; le rendu hors ligne par blocs, par le
// test Playwright CA-3.

import { describe, expect, it } from "vitest";
import { lireCommande, type Snapshot } from "../../src/moteur/etat";
import * as F from "../../src/moteur/format";
import * as P from "../../src/partie/format";
import {
  type EtatJuge,
  type Juge,
  type MoteurDePartie,
  Partie,
  type Resultat,
  type SortieJuge,
} from "../../src/partie/partie";

const T = 48_000;

function snapshot(songPosition: number, state = F.STATE_PLAYING, eventsDropped = 0): Snapshot {
  return {
    songPosition,
    outputClock: 0,
    crossfaderPosition: 0,
    platterSpeed: 0,
    effectsParam: 0,
    audioOffset: 0,
    videoOffset: 0,
    greenDeckPosition: 0,
    greenDeckRate: 0,
    blueDeckPosition: 0,
    blueDeckRate: 0,
    eventsDropped,
    commandsRejected: 0,
    outputLatency: 0,
    state,
    crossfaderOverride: 0,
    crossfaderZone: 1,
    buttons: 0,
    rewinding: false,
    greenDeckMode: 0,
    blueDeckMode: 0,
    commandsPending: 0,
  };
}

/** Faux moteur : une file d'Engine Events, un snapshot, et le journal des appels. */
class FauxMoteur implements MoteurDePartie {
  readonly appels: string[] = [];
  readonly aPublier: [kind: number, arg: number, position: number][] = [];
  position = 0;
  etat = F.STATE_PLAYING;
  /** Jetés par le moteur ou la façade (snapshot), et par la file du SAB. */
  jetesMoteur = 0;
  jetesFile = 0;
  /** Le snapshot est en cours d'écriture (seqlock). */
  ecriture = false;
  /** Champs du snapshot qui changent de ceux de `snapshot()`. */
  autres: Partial<Snapshot> = {};

  snapshot(): Snapshot | null {
    this.appels.push("snapshot");
    return this.ecriture ? null : { ...snapshot(this.position, this.etat, this.jetesMoteur), ...this.autres };
  }

  viderEvenements(dest: Int32Array, max: number): number {
    this.appels.push("viderEvenements");
    const n = Math.min(max, this.aPublier.length);
    const vue = new DataView(dest.buffer, dest.byteOffset);
    for (const [i, [kind, arg, position]] of this.aPublier.splice(0, n).entries()) {
      vue.setUint32(i * 16, kind, true);
      vue.setUint32(i * 16 + 4, arg, true);
      vue.setFloat64(i * 16 + 8, position, true);
    }
    return n;
  }

  evenementsPerdus(): number {
    return this.jetesFile;
  }

  /** Commandes appliquées par le worklet, pas encore lues : `kind` et `at` seulement. */
  readonly aJournaliser: [kind: number, at: number][] = [];
  journalPerdu = 0;

  viderJournal(dest: Int32Array, max: number): number {
    const n = Math.min(max, this.aJournaliser.length);
    const vue = new DataView(dest.buffer, dest.byteOffset);
    for (const [i, [kind, at]] of this.aJournaliser.splice(0, n).entries()) {
      vue.setUint32(i * 32, kind, true);
      vue.setFloat64(i * 32 + 8, at, true);
    }
    return n;
  }

  journalPerdus(): number {
    return this.journalPerdu;
  }

  play(): void {
    this.appels.push("play");
  }

  pause(): void {
    this.appels.push("pause");
  }

  euphoria(active: boolean): void {
    this.appels.push(`euphoria ${active}`);
  }

  rewind(): void {
    this.appels.push("rewind");
  }
}

const ETAT: EtatJuge = {
  score: 0,
  streak: 0,
  multiplier: 1,
  euphoriaSegments: 0,
  euphoriaActive: false,
  rewindCharges: 0,
  replaying: false,
  resultatsJetes: 0,
  meilleurStreak: 0,
  euphoriaPhrase: 0,
  euphoriaTemps: 0,
};

/** Faux Judge : rend la sortie suivante, et garde ce qu'on lui a donné à juger. */
class FauxJuge implements Juge {
  readonly appels: { events: [number, number, number][]; position: number }[] = [];
  readonly sorties: Partial<SortieJuge>[] = [];

  constructor(private readonly moteur?: FauxMoteur) {}

  juger(events: Int32Array, n: number, position: number): SortieJuge {
    this.moteur?.appels.push("juger");
    const vue = new DataView(events.buffer, events.byteOffset);
    const lus: [number, number, number][] = [];
    for (let i = 0; i < n; i++) {
      lus.push([vue.getUint32(i * 16, true), vue.getUint32(i * 16 + 4, true), vue.getFloat64(i * 16 + 8, true)]);
    }
    this.appels.push({ events: lus, position });
    const sortie = this.sorties.shift() ?? {};
    return { resultats: [], commandes: [], etat: ETAT, ...sortie };
  }
}

/** Faux document : `hidden` et l'évènement `visibilitychange`. */
class FauxDocument extends EventTarget {
  hidden = false;

  cacher(hidden: boolean): void {
    this.hidden = hidden;
    this.dispatchEvent(new Event("visibilitychange"));
  }
}

const PERFECT: Resultat = { kind: P.RESULT_PERFECT, note: 0, position: T, offset: 0 };

describe("Partie", () => {
  it("un tick vide la file des Engine Events, lit la Song Position du snapshot, juge puis envoie les commandes", () => {
    const moteur = new FauxMoteur();
    moteur.position = T;
    moteur.aPublier.push([F.EVT_BUTTON_DOWN, 2, T]);
    const juge = new FauxJuge(moteur);
    juge.sorties.push({ resultats: [PERFECT], commandes: [{ kind: P.CMD_EUPHORIA, word: 1 }] });
    const partie = new Partie(moteur, juge);

    const tick = partie.tick();

    expect(moteur.appels).toEqual(["viderEvenements", "snapshot", "juger", "euphoria true"]);
    expect(juge.appels).toEqual([{ events: [[F.EVT_BUTTON_DOWN, 2, T]], position: T }]);
    expect(tick.resultats).toEqual([PERFECT]);
    expect(tick.snapshot?.songPosition).toBe(T);
  });

  it("transmet au moteur les commandes du Judge dans l'ordre (ADR 0008)", () => {
    const moteur = new FauxMoteur();
    const juge = new FauxJuge();
    juge.sorties.push({
      commandes: [
        { kind: P.CMD_REWIND, word: 0 },
        { kind: P.CMD_EUPHORIA, word: 0 },
      ],
    });
    const partie = new Partie(moteur, juge);

    partie.tick();

    expect(moteur.appels.filter((a) => a !== "snapshot" && a !== "viderEvenements")).toEqual([
      "rewind",
      "euphoria false",
    ]);
  });

  it("garde l'état du Judge du dernier tick", () => {
    const juge = new FauxJuge();
    juge.sorties.push({ etat: { ...ETAT, score: 300, streak: 3 } });
    const partie = new Partie(new FauxMoteur(), juge);

    partie.tick();

    expect(partie.etat?.score).toBe(300);
    expect(partie.etat?.streak).toBe(3);
  });

  it("garde la dernière Song Position quand le snapshot est en cours d'écriture", () => {
    const moteur = new FauxMoteur();
    const juge = new FauxJuge();
    const partie = new Partie(moteur, juge);
    moteur.position = T;
    partie.tick();
    moteur.position = 2 * T;
    moteur.ecriture = true;

    const tick = partie.tick();

    expect(juge.appels.map((a) => a.position)).toEqual([T, T]);
    expect(tick.snapshot?.songPosition).toBe(T);
  });

  it("finit quand le transport est fini, et une Partie finie ne lit plus le moteur", () => {
    const moteur = new FauxMoteur();
    moteur.etat = F.STATE_ENDED;
    const partie = new Partie(moteur, new FauxJuge());
    expect(partie.tick().vientDeFinir).toBe(true);
    expect(partie.finie).toBe(true);
    moteur.appels.length = 0;

    const tick = partie.tick();

    expect(moteur.appels).toEqual([]);
    expect(tick.vientDeFinir).toBe(false);
    expect(tick.resultats).toEqual([]);
  });

  it("la pause arrête et relance le transport", () => {
    const moteur = new FauxMoteur();
    const partie = new Partie(moteur, new FauxJuge());

    partie.basculerPause();
    expect(partie.enPause).toBe(true);
    partie.basculerPause();

    expect(partie.enPause).toBe(false);
    expect(moteur.appels).toEqual(["pause", "play"]);
  });

  it("se met en pause quand l'onglet passe en arrière-plan, et reprend à la demande", () => {
    const moteur = new FauxMoteur();
    const document = new FauxDocument();
    const partie = new Partie(moteur, new FauxJuge(), { document });

    document.cacher(true);
    expect(partie.enPause).toBe(true);
    // Revenir sur l'onglet ne relance pas le Mix : le joueur reprend quand il est prêt.
    document.cacher(false);
    expect(partie.enPause).toBe(true);
    partie.reprendre();

    expect(partie.enPause).toBe(false);
    expect(moteur.appels).toEqual(["pause", "play"]);
  });

  it("une Partie déjà en pause ou finie ne repasse pas en pause en arrière-plan", () => {
    const moteur = new FauxMoteur();
    const document = new FauxDocument();
    const partie = new Partie(moteur, new FauxJuge(), { document });
    partie.pause();

    document.cacher(true);

    expect(moteur.appels).toEqual(["pause"]);
  });

  it("une Partie détruite n'écoute plus l'onglet", () => {
    const moteur = new FauxMoteur();
    const document = new FauxDocument();
    const partie = new Partie(moteur, new FauxJuge(), { document });

    partie.detruire();
    document.cacher(true);

    expect(partie.enPause).toBe(false);
    expect(moteur.appels).toEqual([]);
  });

  it("compte les Engine Events jetés, et signale les nouveaux une seule fois", () => {
    const moteur = new FauxMoteur();
    moteur.jetesMoteur = 2;
    moteur.jetesFile = 1;
    const partie = new Partie(moteur, new FauxJuge());

    expect(partie.tick().nouveauxJetes).toBe(3);
    expect(partie.tick().nouveauxJetes).toBe(0);
    moteur.jetesFile = 3;

    expect(partie.tick().nouveauxJetes).toBe(2);
    expect(partie.evenementsJetes).toBe(5);
    // Le Judge continue sans eux : la Partie reste valide.
    expect(partie.finie).toBe(false);
  });

  it("un tick recueille le journal des commandes appliquées, horodatées en Output Clock (PRD M16)", () => {
    const moteur = new FauxMoteur();
    moteur.aJournaliser.push([F.CMD_PLAY, 128], [F.CMD_INPUT, 384]);
    const partie = new Partie(moteur, new FauxJuge());

    partie.tick();
    moteur.aJournaliser.push([F.CMD_EUPHORIA, 4_096]);
    partie.tick();

    const journal = partie.journal;
    expect(journal.length).toBe(3 * F.MOTS_COMMANDE);
    expect([0, 1, 2].map((i) => lireCommande(journal, i * F.MOTS_COMMANDE))).toMatchObject([
      { kind: F.CMD_PLAY, at: 128 },
      { kind: F.CMD_INPUT, at: 384 },
      { kind: F.CMD_EUPHORIA, at: 4_096 },
    ]);
    expect(partie.rejouable).toBe(true);
  });

  it("une Partie dont le journal a perdu une entrée n'est plus rejouable", () => {
    const moteur = new FauxMoteur();
    const partie = new Partie(moteur, new FauxJuge());
    partie.tick();
    moteur.journalPerdu = 1;

    partie.tick();

    expect(partie.rejouable).toBe(false);
  });

  it("enregistre, à chaque tick, les Engine Events lus et la Song Position passée au Judge (PRD M16)", () => {
    const moteur = new FauxMoteur();
    moteur.ecriture = true;
    const partie = new Partie(moteur, new FauxJuge());
    partie.tick();
    moteur.ecriture = false;
    moteur.position = T;
    moteur.aPublier.push([F.EVT_BEAT, 0, T / 2], [F.EVT_BUTTON_DOWN, 0, T / 2]);
    partie.tick();
    moteur.ecriture = true;
    moteur.aPublier.push([F.EVT_BEAT, 0, T]);
    partie.tick();

    const e = partie.enregistrement();
    expect([...e.evenements]).toEqual([0, 2, 1]);
    // Snapshot illisible : la Song Position du dernier lu, ou la plus petite avant le premier.
    expect([...e.positions]).toEqual([Number.MIN_SAFE_INTEGER, T, T]);
  });

  it("l'Enregistrement porte le journal, les offsets, la latence de sortie et l'Output Clock de fin", () => {
    const moteur = new FauxMoteur();
    moteur.autres = { audioOffset: 48, videoOffset: -96, outputLatency: 1_536, outputClock: 12_800 };
    moteur.aJournaliser.push([F.CMD_OFFSETS, 0], [F.CMD_PLAY, 128]);
    const partie = new Partie(moteur, new FauxJuge());
    partie.tick();
    moteur.etat = F.STATE_ENDED;
    moteur.autres = { ...moteur.autres, outputClock: 20_480 };
    partie.tick();
    // Après la fin, plus rien n'est enregistré.
    partie.tick();

    const e = partie.enregistrement();
    expect(e.commandes).toEqual(partie.journal);
    expect(e.commandes).not.toBe(partie.journal);
    expect(e.evenements.length).toBe(2);
    expect(e.offsets).toEqual({ audio: 48, video: -96 });
    expect(e.latence).toBe(1_536);
    expect(e.fin).toBe(20_480);
    expect(e.complet).toBe(true);
  });

  it("un Enregistrement est incomplet si le journal ou des Engine Events ont été perdus", () => {
    const journal = new FauxMoteur();
    journal.journalPerdu = 1;
    const partieJournal = new Partie(journal, new FauxJuge());
    partieJournal.tick();
    const evenements = new FauxMoteur();
    evenements.jetesFile = 1;
    const partieEvenements = new Partie(evenements, new FauxJuge());
    partieEvenements.tick();

    expect(partieJournal.enregistrement().complet).toBe(false);
    expect(partieEvenements.enregistrement().complet).toBe(false);
  });

  it("un tick compte les temps franchis", () => {
    const moteur = new FauxMoteur();
    moteur.position = T;
    moteur.aPublier.push([F.EVT_BEAT, 0, T / 2], [F.EVT_BUTTON_DOWN, 0, T / 2], [F.EVT_BEAT, 0, T]);
    const partie = new Partie(moteur, new FauxJuge());

    expect(partie.tick().temps).toBe(2);
    expect(partie.tick().temps).toBe(0);
  });

  it("en jeu, elle lance le transport et se fait appeler à chaque requestAnimationFrame jusqu'à la fin", () => {
    const moteur = new FauxMoteur();
    const frames: FrameRequestCallback[] = [];
    const ticks: boolean[] = [];
    const partie = new Partie(moteur, new FauxJuge(), {
      requestAnimationFrame: (f) => frames.push(f),
      cancelAnimationFrame: () => {},
      surTick: (tick) => ticks.push(tick.vientDeFinir),
    });

    partie.lancer();
    expect(moteur.appels).toEqual(["play"]);
    frames.shift()?.(0);
    moteur.etat = F.STATE_ENDED;
    frames.shift()?.(16);

    expect(ticks).toEqual([false, true]);
    expect(frames).toEqual([]);
  });

  it("une Partie détruite n'est plus appelée par requestAnimationFrame", () => {
    const annules: number[] = [];
    const partie = new Partie(new FauxMoteur(), new FauxJuge(), {
      requestAnimationFrame: () => 42,
      cancelAnimationFrame: (id) => annules.push(id),
    });
    partie.lancer();

    partie.detruire();

    expect(annules).toEqual([42]);
  });
});
