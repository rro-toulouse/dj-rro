// Les Charts générés d'un Mix, par rro_page.wasm (ADR 0016 ; docs/web/page.md, « Generating
// Charts »). L'analyse bloque son thread plusieurs secondes : le jeu passe par `AtelierCharts`, qui
// le fait dans un Web Worker.

import { DIFFICULTES } from "../moteur/chargement";
import { ErreurPage, lireErreur, type ExportsPage } from "../partie/juge-page";

interface ExportsGenerateur extends ExportsPage {
  rro_page_stem_alloc(page: number, frames: number): number;
  rro_page_stem_add(page: number, lane: number): number;
  rro_page_analyse(page: number, bpm: number): number;
  rro_page_analyse_set_bpm(page: number, bpm: number): number;
  rro_page_analyse_bpm(page: number): number;
  rro_page_analyse_unstable(page: number): number;
  rro_page_chart_generate(page: number, difficulty: number): number;
  rro_page_chart_text(page: number): number;
  rro_page_chart_text_len(page: number): number;
}

/** Le texte de `chart_<difficulté>.json` de chaque Difficulté. */
export type Charts = Record<(typeof DIFFICULTES)[number], string>;

/** Les refus de rro_page.wasm lèvent une `ErreurPage`. Une instance du module par Import. */
export class GenerateurCharts {
  private constructor(
    private readonly ex: ExportsGenerateur,
    private readonly page: number,
  ) {}

  static creer(module: WebAssembly.Module): GenerateurCharts {
    const ex = new WebAssembly.Instance(module, {}).exports as unknown as ExportsGenerateur;
    return new GenerateurCharts(ex, ex.rro_page_new());
  }

  /** Le Stem stéréo à 48 kHz de la Lane `lane` (0 à 2 : green, blue, red). Les canaux sont copiés. */
  ajouterStem(lane: number, gauche: Float32Array, droite: Float32Array): void {
    const frames = Math.max(gauche.length, droite.length);
    const ptr = this.ex.rro_page_stem_alloc(this.page, frames);
    const pcm = new Float32Array(this.ex.memory.buffer, ptr, 2 * frames);
    for (let i = 0; i < frames; i++) {
      pcm[2 * i] = gauche[i] ?? 0;
      pcm[2 * i + 1] = droite[i] ?? 0;
    }
    this.verifier(this.ex.rro_page_stem_add(this.page, lane));
  }

  /** Analyse les trois Stems, au tempo `bpm` ou à celui détecté dans red. Après un refus, les Stems
   * restent : l'analyse peut être redemandée avec un BPM. */
  analyser(bpm?: number): void {
    // 0 demande la détection à rro_page.wasm : un BPM de 0 imposé doit rester refusé.
    this.verifier(this.ex.rro_page_analyse(this.page, bpm === undefined ? 0 : bpm || Number.NaN));
  }

  changerBpm(bpm: number): void {
    this.verifier(this.ex.rro_page_analyse_set_bpm(this.page, bpm));
  }

  /** Le BPM de l'analyse, détecté ou imposé ; 0 sans analyse. */
  get bpm(): number {
    return this.ex.rro_page_analyse_bpm(this.page);
  }

  /** Les temps détectés s'écartent d'un tempo constant : le BPM est à vérifier. */
  get tempoInstable(): boolean {
    return this.ex.rro_page_analyse_unstable(this.page) === 1;
  }

  charts(): Charts {
    return Object.fromEntries(
      DIFFICULTES.map((nom, i) => {
        this.verifier(this.ex.rro_page_chart_generate(this.page, i + 1));
        const ptr = this.ex.rro_page_chart_text(this.page);
        const octets = new Uint8Array(this.ex.memory.buffer, ptr, this.ex.rro_page_chart_text_len(this.page));
        return [nom, new TextDecoder().decode(octets)];
      }),
    ) as Charts;
  }

  private verifier(retour: number): void {
    if (retour !== 0) {
      throw new ErreurPage(lireErreur(this.ex, this.page));
    }
  }
}
