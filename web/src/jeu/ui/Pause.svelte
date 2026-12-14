<!--
  La pause (PRD M14, ticket 4) : Échap ouvre ce menu, Échap ou Reprendre le ferme. Textes du
  catalogue `partie` (PRD M18).
-->
<script lang="ts">
  import { t } from "../../i18n/i18n.svelte";
  import type { ActionsJeu } from "../vue";

  const { actions }: { actions: ActionsJeu } = $props();
</script>

<div class="voile" data-testid="pause">
  <h2>{t("partie.pause.titre")}</h2>
  <button type="button" onclick={actions.reprendre}>{t("partie.pause.reprendre")}</button>
  <button type="button" onclick={actions.recommencer}>{t("partie.pause.recommencer")}</button>
  <button type="button" onclick={actions.quitter}>{t("partie.pause.quitter")}</button>
</div>

<style>
  .voile {
    position: fixed;
    inset: 0;
    display: flex;
    flex-direction: column;
    justify-content: center;
    align-items: center;
    gap: 0.75rem;
    background: rgb(0 0 0 / 0.6);
  }
  h2 {
    font-size: 64px;
    margin: 0 0 1rem;
  }
  button {
    font: inherit;
    width: 240px;
    padding: 0.5rem;
  }
</style>
