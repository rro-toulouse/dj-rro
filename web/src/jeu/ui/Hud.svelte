<!--
  Le HUD (PRD M14, ticket 4), repris de HudView (Unity) : score, série, multiplicateur, charges de
  Rewind, jauge d'Euphoria et dernier jugement, transparent sur la scène. Les textes viennent du
  catalogue `partie`, les nombres sont écrits dans la langue du joueur (PRD M18).
-->
<script lang="ts">
  import { langue, t } from "../../i18n/i18n.svelte";
  import { nombre } from "../../i18n/traduire";
  import type { VueHud } from "../hud";

  const { vue }: { vue: VueHud } = $props();
  const n = (x: number) => nombre(langue(), x);
</script>

<div class="hud" data-testid="hud">
  <div><span>{t("partie.score")}</span><strong data-testid="score">{n(vue.score)}</strong></div>
  <div><span>{t("partie.serie")}</span><strong data-testid="serie">{n(vue.serie)}</strong></div>
  <div>
    <span>{t("partie.multiplicateur")}</span>
    <strong data-testid="multiplicateur">{t("partie.multiplicateur.valeur", { multiplicateur: vue.multiplicateur })}</strong>
  </div>
  <div><span>{t("partie.rewind")}</span><strong data-testid="rewind">{n(vue.rewind)}</strong></div>
  <div class="euphoria">
    <span>{t(vue.titreEuphoria)}</span>
    <progress data-testid="euphoria" max={vue.euphoriaMax} value={vue.euphoria}></progress>
  </div>
</div>
<p class="jugement" data-testid="jugement">{vue.jugement === null ? "" : t(vue.jugement)}</p>

<style>
  .hud {
    position: fixed;
    inset: 0 0 auto;
    display: flex;
    justify-content: space-between;
    padding: 16px 24px 0;
    pointer-events: none;
  }
  .hud div {
    display: flex;
    flex-direction: column;
  }
  strong {
    font-size: 32px;
  }
  .euphoria progress {
    width: 240px;
    max-width: 30vw;
  }
  .jugement {
    position: fixed;
    inset: 120px 0 auto;
    margin: 0;
    text-align: center;
    font-size: 40px;
    pointer-events: none;
  }
</style>
