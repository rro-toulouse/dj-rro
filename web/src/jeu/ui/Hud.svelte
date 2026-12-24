<!--
  Le HUD d'une Partie (ADR 0022), dans la typographie des menus : score, série, multiplicateur,
  charges de Rewind, jauge d'Euphoria et dernier jugement. Tout tient sur les côtés du Highway, dans
  la bande centrale des menus (`--bord`), et se mesure en hauteur d'écran, de 16:9 à 32:9. En
  Euphoria, la jauge et le multiplicateur prennent sa couleur ; la jauge se vide au fil des temps, et un
  trait blanc sous un segment dit qu'il est gagné pour la suivante. Une Rewind Charge est un disque :
  éteint sans elle ; gagnée, il blanchit, fait deux tours à l'envers, puis recule d'un cran à chaque
  temps. Sous le multiplicateur, le prochain se remplit, un barreau par Note ; plein, il monte prendre sa
  place, et une série qui casse le vide en rouge. Quand une série casse, un rappel le remontre sous le jugement. En pause, les jauges, le Rewind et le
  jugement laissent leur place aux mots du menu ; le reste passe sous son voile. Les textes viennent du catalogue
  `partie`, les nombres sont écrits dans la langue du joueur (PRD M18).
-->
<script lang="ts">
  import { langue, t } from "../../i18n/i18n.svelte";
  import { nombre } from "../../i18n/traduire";
  import type { Cle } from "../../i18n/types";
  import { NOTES_PAR_PALIER, type VueHud } from "../hud";
  import "./signal.css";

  /** `total` : le total de la Playlist, score de la Partie en cours compris ; `null` hors d'une Playlist. */
  const { vue, pause = false, total = null }: { vue: VueHud; pause?: boolean; total?: number | null } = $props();
  const n = (x: number) => nombre(langue(), x);
  /** Degrés par temps : le disque du HUD recule par crans, celui du rappel tourne sans s'arrêter. */
  const CRAN = -45;
  const CRAN_RAPPEL = -90;
  /** Le chiffre n'occupe que le milieu de sa ligne : où finit sa Note `i`, en % depuis le bas. */
  const hauteur = (i: number) => 10.5 + (83.5 / NOTES_PAR_PALIER) * i;
  const x = (multiplicateur: number) => t("partie.multiplicateur.valeur", { multiplicateur });
  const RATES: Cle[] = ["partie.jugement.miss", "partie.jugement.stray", "partie.jugement.holdBroken"];
</script>

{#snippet disque(degres: number)}
  <svg viewBox="-50 -50 100 100" aria-hidden="true">
    <circle r="45" />
    <g class="gain"><path class="sillon" style:--angle={`${degres}deg`} d="M0-29A29 29 0 0 1 25.1-14.5M0 29A29 29 0 0 1-25.1 14.5" /></g>
    <circle class="centre" r="9" />
  </svg>
{/snippet}

<div class="signal hud" class:en-euphoria={vue.euphoriaActive} class:en-pause={pause} data-testid="hud">
  <div class="score"><span>{t("partie.score")}</span><strong data-testid="score">{n(vue.score)}</strong></div>
  {#if total !== null}
    <div class="total"><span>{t("partie.total")}</span> <strong data-testid="total">{n(total)}</strong></div>
  {/if}
  <div class="serie"><span>{t("partie.serie")}</span><strong data-testid="serie">{n(vue.serie)}</strong></div>
  {#key vue.palier}
    <div class="multiplicateur" class:monte={vue.monte} class:perdu={vue.perte?.multiplicateur}>
      <span class="visuellement-cache">{t("partie.multiplicateur")}</span>
      <strong data-testid="multiplicateur">{x(vue.perte?.multiplicateur ?? vue.multiplicateur)}</strong>
    </div>
    {#if vue.prochain}
      {@const chiffre = x(vue.perte?.prochain ?? vue.prochain.multiplicateur)}
      {@const niveau = vue.perte?.notes ?? vue.prochain.notes}
      <div
        class="prochain"
        class:monte={vue.monte}
        class:suspendue={vue.suspendue}
        class:perdu={vue.perte}
        data-testid="prochain-multiplicateur"
        role="meter"
        aria-label={t("partie.multiplicateur.prochain")}
        aria-valuemin="0"
        aria-valuemax={NOTES_PAR_PALIER}
        aria-valuenow={vue.prochain.notes}
      >
        <b data-chiffre={chiffre} style:--vide={`${niveau > 0 ? 100 - hauteur(niveau) : 100}%`}>{chiffre}</b>
        {#each { length: NOTES_PAR_PALIER }, i}
          <i class="barreau" class:plein={i < niveau} style:bottom={`${hauteur(i) + 1.5}%`}></i>
        {/each}
      </div>
    {/if}
  {/key}
  <div class="rewind">
    {#each { length: vue.rewindMax }, i}
      <i class="charge" class:pleine={i < vue.rewind} aria-hidden="true">{@render disque(CRAN * vue.crans)}</i>
    {/each}
    <span>{t("partie.rewind")}</span>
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
  <!-- Toujours monté, pour s'effacer en fondu ; la charge est déjà dite plus haut aux lecteurs d'écran. -->
  <div class="rappel" class:visible={vue.rappel} class:prete={vue.rewind > 0} aria-hidden="true" data-testid="rappel-rewind">
    {@render disque(CRAN_RAPPEL * vue.crans)}
    {t("partie.rewind")}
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
    top: 34.6vh;
    display: flex;
    align-items: center;
    gap: 1vh;
  }
  .charge {
    width: 4.4vh;
    height: 4.4vh;
    color: var(--filet);
    transition: color 0.3s;
  }
  .charge.pleine,
  .charge.pleine + span {
    color: #fff;
  }
  svg {
    display: block;
    width: 100%;
    height: 100%;
    fill: none;
    stroke: currentColor;
    stroke-width: 7;
    stroke-linecap: round;
  }
  .centre {
    fill: currentColor;
    stroke: none;
  }
  /* Un cran : vif, puis amorti. */
  .sillon {
    transform: rotate(var(--angle));
    transition: transform 0.4s cubic-bezier(0.1, 0.8, 0.2, 1);
  }
  .charge.pleine .gain {
    animation: gain 1.4s cubic-bezier(0.1, 0.7, 0.2, 1);
  }
  @keyframes gain {
    from {
      transform: rotate(720deg);
    }
  }
  .rappel {
    left: var(--bord);
    top: 59vh;
    display: flex;
    align-items: center;
    gap: 1vh;
    font-size: 3.4vh;
    color: #fff;
    opacity: 0;
    visibility: hidden;
  }
  .rappel svg {
    width: 3.6vh;
    height: 3.6vh;
  }
  .rappel .sillon {
    transition: transform 0.5s linear;
  }
  /* Sans charge, le Rewind est parti : le rappel disparaît sans fondu. */
  .rappel.prete {
    transition: opacity 0.25s, visibility 0.25s;
  }
  .rappel.visible {
    opacity: 1;
    visibility: visible;
  }
  @media (prefers-reduced-motion: reduce) {
    .charge,
    .rappel.prete {
      transition: none;
    }
    .sillon,
    .rappel .sillon {
      transform: none;
      transition: none;
    }
    .charge.pleine .gain {
      animation: none;
    }
  }
  .multiplicateur {
    right: calc(var(--bord) + 6vh);
    top: 51vh;
  }
  .multiplicateur strong {
    font-size: 15vh;
    line-height: 1;
  }
  .prochain {
    right: calc(var(--bord) + 1vh);
    top: 68vh;
    padding-right: 5vh;
    font-size: 15vh;
    line-height: 1;
    font-weight: 800;
  }
  .prochain.suspendue {
    opacity: 0.4;
  }
  /* Le contour attend ; le même chiffre, plein, le recouvre depuis le bas. */
  .prochain b {
    position: relative;
    display: block;
    color: transparent;
    -webkit-text-stroke: 0.28vh var(--retrait);
    text-shadow: none;
  }
  .prochain b::after {
    content: attr(data-chiffre);
    position: absolute;
    inset: 0;
    color: #fff;
    -webkit-text-stroke: 0;
    clip-path: inset(var(--vide) 0 0 0);
  }
  .barreau {
    position: absolute;
    right: 0;
    width: 3vh;
    height: 7.4%;
    background: var(--filet);
    transform-origin: left;
  }
  .barreau.plein {
    background: #fff;
    animation: note 0.25s ease-out;
  }
  .multiplicateur.monte {
    animation: montee 0.26s cubic-bezier(0.2, 0.9, 0.3, 1);
  }
  /* Le suivant paraît quand l'ancien a fini de monter. */
  .prochain.monte {
    animation: parait 0.2s 0.2s backwards;
  }
  @keyframes note {
    from {
      transform: scaleX(1.4);
    }
  }
  @keyframes montee {
    from {
      transform: translateY(17vh);
    }
  }
  @keyframes parait {
    from {
      opacity: 0;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .barreau.plein,
    .multiplicateur.monte,
    .prochain.monte {
      animation: none;
    }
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

  .en-pause :is(.jauge, .prochain, .rewind, .rappel),
  .jugement.en-pause {
    visibility: hidden;
    transition: none;
  }

  .en-euphoria .multiplicateur strong,
  .en-euphoria .prochain b::after,
  .en-euphoria .jauge span {
    color: var(--euphoria);
  }
  .en-euphoria .segment {
    background: color-mix(in srgb, var(--euphoria) 30%, var(--filet));
  }
  .en-euphoria .segment b,
  .en-euphoria .barreau.plein {
    background: var(--euphoria);
  }
  /* Après l'Euphoria : une perte est rouge, même pendant elle. */
  .hud .multiplicateur.perdu strong,
  .hud .prochain.perdu b::after {
    color: var(--danger);
  }
  .hud .prochain.perdu .barreau.plein {
    background: var(--danger);
    animation: none;
  }
</style>
