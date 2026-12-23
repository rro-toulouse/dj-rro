<!--
  Le HUD d'une Partie (ADR 0022), dans la typographie des menus : score, série, multiplicateur,
  charges de Rewind, jauge d'Euphoria et dernier jugement. Tout tient sur les côtés du Highway, dans
  la bande centrale des menus (`--bord`), et se mesure en hauteur d'écran, de 16:9 à 32:9. En
  Euphoria, la jauge et le multiplicateur prennent sa couleur ; la jauge se vide au fil des temps, et un
  trait blanc sous un segment dit qu'il est gagné pour la suivante. En pause, la jauge, le Rewind et le
  jugement laissent leur place aux mots du menu ; le reste passe sous son voile. Les textes viennent du catalogue
  `partie`, les nombres sont écrits dans la langue du joueur (PRD M18).
-->
<script lang="ts">
  import { langue, t } from "../../i18n/i18n.svelte";
  import { nombre } from "../../i18n/traduire";
  import type { Cle } from "../../i18n/types";
  import type { VueHud } from "../hud";
  import "./signal.css";

  /** `total` : le total de la Playlist, score de la Partie en cours compris ; `null` hors d'une Playlist. */
  const { vue, pause = false, total = null }: { vue: VueHud; pause?: boolean; total?: number | null } = $props();
  const n = (x: number) => nombre(langue(), x);
  const RATES: Cle[] = ["partie.jugement.miss", "partie.jugement.stray", "partie.jugement.holdBroken"];
</script>

<div class="signal hud" class:en-euphoria={vue.euphoriaActive} class:en-pause={pause} data-testid="hud">
  <div class="score"><span>{t("partie.score")}</span><strong data-testid="score">{n(vue.score)}</strong></div>
  {#if total !== null}
    <div class="total"><span>{t("partie.total")}</span> <strong data-testid="total">{n(total)}</strong></div>
  {/if}
  <div class="serie"><span>{t("partie.serie")}</span><strong data-testid="serie">{n(vue.serie)}</strong></div>
  <div class="multiplicateur">
    <span class="visuellement-cache">{t("partie.multiplicateur")}</span>
    <strong data-testid="multiplicateur">{t("partie.multiplicateur.valeur", { multiplicateur: vue.multiplicateur })}</strong>
  </div>
  <div class="rewind">
    <span>{t("partie.rewind")}</span>
    {#each { length: vue.rewindMax }, i}
      <i class="charge" class:pleine={i < vue.rewind} aria-hidden="true"></i>
    {/each}
    <strong class="visuellement-cache" data-testid="rewind">{n(vue.rewind)}</strong>
  </div>
  <div class="jauge">
    <span>{t(vue.titreEuphoria)}</span>
    <div
      class="segments"
      data-testid="euphoria"
      role="meter"
      aria-label={t("partie.euphoria")}
      aria-valuemin="0"
      aria-valuemax={vue.euphoriaMax}
      aria-valuenow={vue.jauge}
    >
      {#each { length: vue.euphoriaMax }, i}
        <i class="segment" class:plein={i < vue.jauge} class:gagne={vue.euphoriaActive && i < vue.euphoria}>
          <b style:transform={`scaleX(${Math.min(1, Math.max(0, vue.jauge - i))})`}></b>
        </i>
      {/each}
    </div>
  </div>
</div>
<p class="signal jugement" class:en-pause={pause} class:rate={vue.jugement !== null && RATES.includes(vue.jugement)} data-testid="jugement">
  {vue.jugement === null ? "" : t(vue.jugement)}
</p>

<style>
  /* Tout l'écran : ses éléments se placent d'eux-mêmes. */
  .hud {
    position: fixed;
    inset: 0;
  }
  .hud,
  .jugement {
    pointer-events: none;
    font-variant-numeric: tabular-nums;
  }
  .hud > div,
  .jugement {
    position: fixed;
    text-shadow: 0 0 8px var(--fond), 0 0 8px var(--fond);
  }
  /* Le libellé se lit avant sa valeur, et s'affiche dessous. */
  .score,
  .serie {
    display: flex;
    flex-direction: column-reverse;
  }
  strong {
    display: block;
    font-weight: 800;
    line-height: 0.95;
    color: #fff;
  }
  span {
    color: var(--retrait);
  }
  .score {
    left: var(--bord);
    top: 5vh;
  }
  .score strong {
    font-size: 10vh;
  }
  /* Sous le score, à côté de son libellé : plus bas, il serait sur les ondes de l'horizon. */
  .total {
    display: flex;
    align-items: baseline;
    gap: 1vh;
    left: calc(var(--bord) + 10vh);
    top: 14.4vh;
  }
  .total strong {
    font-size: 4vh;
  }
  .serie {
    right: var(--bord);
    top: 5vh;
    text-align: right;
  }
  .serie strong {
    font-size: 6.4vh;
  }
  .jauge {
    left: var(--bord);
    top: 28vh;
    width: 24vh;
  }
  .segments {
    display: flex;
    gap: 0.6vh;
    margin-top: 0.5vh;
  }
  .segment {
    position: relative;
    flex: 1;
    height: 1vh;
    background: var(--filet);
  }
  /* Ce qui est plein : d'un temps à l'autre, il glisse au lieu de sauter (0,5 s : un temps à 120 BPM). */
  .segment b {
    position: absolute;
    inset: 0;
    background: #fff;
    transform-origin: left;
    transition: transform 0.5s linear;
  }
  .segment.gagne::after {
    content: "";
    position: absolute;
    left: 0;
    right: 0;
    top: 1.4vh;
    height: 0.4vh;
    background: #fff;
  }
  @media (prefers-reduced-motion: reduce) {
    .segment b {
      transition: none;
    }
  }
  .rewind {
    left: var(--bord);
    top: 36vh;
    display: flex;
    align-items: center;
    gap: 1vh;
  }
  .charge {
    box-sizing: border-box;
    width: 1.8vh;
    height: 1.8vh;
    border: 2px solid var(--retrait);
    border-radius: 50%;
  }
  .charge.pleine {
    border-color: #fff;
    background: #fff;
  }
  .multiplicateur {
    right: calc(var(--bord) + 3vh);
    top: 62vh;
  }
  .multiplicateur strong {
    font-size: 15vh;
    line-height: 1;
  }
  .jugement {
    left: var(--bord);
    top: 50vh;
    max-width: 40vh;
    margin: 0;
    font-size: 7vh;
    font-weight: 800;
    line-height: 1;
    color: #fff;
  }
  .jugement.rate {
    color: var(--retrait);
  }

  .en-pause :is(.jauge, .rewind),
  .jugement.en-pause {
    visibility: hidden;
  }

  .en-euphoria .multiplicateur strong,
  .en-euphoria .jauge span {
    color: var(--euphoria);
  }
  .en-euphoria .segment {
    background: color-mix(in srgb, var(--euphoria) 30%, var(--filet));
  }
  .en-euphoria .segment b {
    background: var(--euphoria);
  }
</style>
