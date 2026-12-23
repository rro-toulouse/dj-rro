// Le Judge et la Timeline d'une Partie, par rro_page.wasm (PRD M13, ticket 3 ; docs/web/page.md).
// Une instance du module par Partie, sur le thread principal.
//
// Le Judge alloue dans la mémoire du WASM, qui peut grandir à chaque jugement : les vues sont donc
// refaites à chaque lecture, sur `memory.buffer` tel qu'il est.

import { ErreurAffichable, type CleErreur } from "../i18n/erreurs";
import * as P from "./format";
import type { CommandeJuge, EtatJuge, Juge, Resultat, SortieJuge } from "./partie";

/** Exports de rro_page.wasm (engine/rro-page/src/lib.rs). Les pointeurs sont des octets dans `memory`. */
export interface ExportsPage {
  memory: WebAssembly.Memory;
  rro_page_new(): number;
  rro_page_free(page: number): void;
  rro_page_chart_alloc(page: number, len: number): number;
  rro_page_create(page: number, difficulty: number, mixFrames: number): number;
  rro_page_last_error(page: number): number;
  rro_page_last_error_len(page: number): number;
  rro_page_notes(page: number): number;
  rro_page_note_count(page: number): number;
  rro_page_zones(page: number): number;
  rro_page_zone_count(page: number): number;
  rro_page_markers(page: number): number;
  rro_page_marker_count(page: number): number;
  rro_page_events(page: number): number;
  rro_page_update(page: number, count: number, position: number): number;
  rro_page_results(page: number): number;
  rro_page_commands(page: number): number;
  rro_page_state(page: number): number;
  rro_page_mix_alloc(page: number, len: number): number;
  rro_page_mix_add(page: number, slot: number): number;
  rro_page_mix_validate(page: number): number;
  rro_page_mix_frames(page: number): number;
}

/** La dernière erreur de rro_page.wasm (docs/web/page.md, « Errors ») : un code stable, ses
 * paramètres, et un message de secours. */
export interface ErreurWasm {
  code: string;
  params: Record<string, unknown>;
  message: string;
}

/** Lit la dernière erreur de la façade `page`, écrite en JSON par rro_page.wasm. */
export function lireErreur(ex: ExportsPage, page: number): ErreurWasm {
  const octets = new Uint8Array(ex.memory.buffer, ex.rro_page_last_error(page), ex.rro_page_last_error_len(page));
  const { code, params, message } = JSON.parse(new TextDecoder().decode(octets)) as Partial<ErreurWasm>;
  if (typeof code !== "string" || typeof message !== "string" || typeof params !== "object" || params === null) {
    throw new Error("rro_page_last_error: unexpected format");
  }
  return { code, params, message };
}

/** Le code dont un nombre choisit la forme du texte : il passe en `n`, le paramètre des pluriels. */
const PLURIELS: Readonly<Record<string, string>> = { PasStereo: "canaux" };

/**
 * Une erreur de rro_page.wasm (PRD M18) : son `code` stable et ses `params`, tels que le Rust les
 * donne, traduits à l'affichage par la clé `erreurs.mix.<code>`. Un Chart refusé à un élément près a
 * sa clé `erreurs.mix.ChartInvalide.element` ; sans fichier (`rro_page_create`), c'est « chart ».
 * Le message de secours du Rust n'est pas affiché.
 */
export class ErreurPage extends ErreurAffichable {
  readonly code: string;
  readonly params: Readonly<Record<string, unknown>>;

  constructor({ code, params }: ErreurWasm) {
    const element = code === "ChartInvalide" && params.element != null ? ".element" : "";
    const pluriel = PLURIELS[code];
    const n = pluriel === undefined ? {} : { n: params[pluriel] };
    super(`erreurs.mix.${code}${element}` as CleErreur, { fichier: "chart", ...params, ...n });
    this.name = "ErreurPage";
    this.code = code;
    this.params = params;
  }
}

/** Note jugée : son index est celui des jugements. Les champs qui ne valent pas pour son `kind`
 * sont à 0. Positions en frames. */
export interface NotePage {
  /** NOTE_* */
  kind: number;
  /** Tap, scratch : LANE_* */
  lane: number;
  /** Scratch : DIRECTION_* */
  direction: number;
  /** Crossfade, spike, repère freestyle : TARGET_* */
  target: number;
  start: number;
  end: number;
}

/** Zone du Chart. `zone` est codé comme l'`arg` de ZoneEnter (docs/web/files-moteur.md). */
export interface ZonePage {
  zone: number;
  /** 0 Scratch, 1 Forced Center, 2 Euphoria, 3 effets, 4 sample, 5 Freestyle Crossfade. */
  type: number;
  lane: number;
  /** Effet : 0 Filter, 1 BeatRoll, 2 Delay, + 0x80 pour `all` ; sample : son numéro. */
  parametre: number;
  start: number;
  end: number;
}

/** Marker : tempo (`beatFrames` entre deux temps) ou Section (`index`). */
export interface MarkerPage {
  /** MARKER_* */
  kind: number;
  index: number;
  start: number;
  beatFrames: number;
}

export class JugePage implements Juge {
  private constructor(
    private readonly ex: ExportsPage,
    private readonly page: number,
  ) {}

  /** Compile rro_page.wasm. */
  static async compiler(url: string): Promise<WebAssembly.Module> {
    return WebAssembly.compile(await (await fetch(url)).arrayBuffer());
  }

  /**
   * Le Judge du Chart `chart` (ses octets), pour la Difficulté `difficulte` (1 à 5 : Beginner à
   * Expert) et un Mix de `framesMix` frames. Un Chart refusé lève une `Error` avec le message de
   * secours de rro_page.wasm : le Chart a déjà été validé à l'import, le joueur ne le voit pas.
   */
  static creer(module: WebAssembly.Module, chart: Uint8Array, difficulte: number, framesMix: number): JugePage {
    const ex = new WebAssembly.Instance(module, {}).exports as unknown as ExportsPage;
    const page = ex.rro_page_new();
    const ptr = ex.rro_page_chart_alloc(page, chart.length);
    new Uint8Array(ex.memory.buffer, ptr, chart.length).set(chart);
    if (ex.rro_page_create(page, difficulte, framesMix) !== 0) {
      const erreur = new ErreurPage(lireErreur(ex, page));
      ex.rro_page_free(page);
      throw erreur;
    }
    return new JugePage(ex, page);
  }

  notes(): NotePage[] {
    return this.lire(this.ex.rro_page_notes(this.page), this.ex.rro_page_note_count(this.page), P.OCTETS_NOTE, (v) => ({
      kind: v.getUint32(0, true),
      lane: v.getUint32(4, true),
      direction: v.getUint32(8, true),
      target: v.getUint32(12, true),
      start: v.getFloat64(16, true),
      end: v.getFloat64(24, true),
    }));
  }

  zones(): ZonePage[] {
    return this.lire(this.ex.rro_page_zones(this.page), this.ex.rro_page_zone_count(this.page), P.OCTETS_ZONE, (v) => {
      const zone = v.getUint32(0, true);
      return {
        zone,
        type: zone & 0xff,
        lane: (zone >> 8) & 0xff,
        parametre: (zone >> 16) & 0xff,
        start: v.getFloat64(8, true),
        end: v.getFloat64(16, true),
      };
    });
  }

  markers(): MarkerPage[] {
    return this.lire(
      this.ex.rro_page_markers(this.page),
      this.ex.rro_page_marker_count(this.page),
      P.OCTETS_MARKER,
      (v) => ({
        kind: v.getUint32(0, true),
        index: v.getUint32(4, true),
        start: v.getFloat64(8, true),
        beatFrames: v.getFloat64(16, true),
      }),
    );
  }

  juger(events: Int32Array, n: number, position: number): SortieJuge {
    const count = Math.min(n, P.EVENT_CAPACITY);
    const mots = (count * P.OCTETS_EVENT) / 4;
    new Int32Array(this.ex.memory.buffer, this.ex.rro_page_events(this.page), mots).set(events.subarray(0, mots));
    const resultats = this.ex.rro_page_update(this.page, count, position);
    const etat = this.etat();
    const lus: Resultat[] = this.lire(this.ex.rro_page_results(this.page), resultats, P.OCTETS_RESULTAT, (v) => ({
      kind: v.getUint32(0, true),
      note: v.getInt32(4, true),
      position: v.getFloat64(8, true),
      offset: v.getFloat64(16, true),
    }));
    const commandes: CommandeJuge[] = this.lire(
      this.ex.rro_page_commands(this.page),
      new DataView(this.ex.memory.buffer, this.ex.rro_page_state(this.page), P.OCTETS_ETAT).getUint32(36, true),
      P.OCTETS_COMMANDE,
      (v) => ({ kind: v.getUint32(0, true), word: v.getUint32(4, true) }),
    );
    return { resultats: lus, commandes, etat };
  }

  /** Libère le Judge ; l'objet n'est plus utilisable ensuite. */
  liberer(): void {
    this.ex.rro_page_free(this.page);
  }

  private etat(): EtatJuge {
    const v = new DataView(this.ex.memory.buffer, this.ex.rro_page_state(this.page), P.OCTETS_ETAT);
    return {
      score: v.getFloat64(0, true),
      streak: v.getUint32(8, true),
      multiplier: v.getUint32(12, true),
      euphoriaSegments: v.getUint32(16, true),
      euphoriaActive: v.getUint32(20, true) !== 0,
      rewindCharges: v.getUint32(24, true),
      replaying: v.getUint32(28, true) !== 0,
      resultatsJetes: v.getUint32(40, true),
      meilleurStreak: v.getUint32(44, true),
      euphoriaPhrase: v.getUint32(48, true),
      euphoriaTemps: v.getUint32(52, true),
    };
  }

  /** Les `n` éléments de `octets` octets à partir de `ptr`, lus par `lire`. */
  private lire<T>(ptr: number, n: number, octets: number, lire: (v: DataView) => T): T[] {
    const elements: T[] = [];
    for (let i = 0; i < n; i++) {
      elements.push(lire(new DataView(this.ex.memory.buffer, ptr + i * octets, octets)));
    }
    return elements;
  }
}
