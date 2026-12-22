<!--
  La pause (PRD M14, ticket 4) : Échap ouvre ce menu, Échap ou Reprendre le ferme. Des mots géants
  sur la Partie figée (ADR 0021). Textes du catalogue `partie` (PRD M18).
-->
<script lang="ts">
  import { t } from "../../i18n/i18n.svelte";
  import type { ActionsJeu } from "../vue";
  import { focaliser } from "./gestes";

  const { actions }: { actions: ActionsJeu } = $props();
</script>

<div class="voile" data-testid="pause" data-ecran>
  <h2>{t("partie.pause.titre")}</h2>
  <div class="mots">
    <button type="button" use:focaliser data-depart data-retour onclick={actions.reprendre}>{t("partie.pause.reprendre")}</button>
    <button type="button" onclick={actions.recommencer}>{t("partie.pause.recommencer")}</button>
    <button type="button" onclick={actions.quitter}>{t("partie.pause.quitter")}</button>
  </div>
</div>

<style>
  .voile {
    position: fixed;
    inset: 0;
    display: flex;
    flex-direction: column;
    justify-content: center;
    padding-left: var(--bord);
    background: rgb(5 5 9 / 82%);
    --mot: 17vh;
  }
  h2 {
    font-size: 5vh;
    font-weight: 500;
    color: var(--texte);
  }
</style>
