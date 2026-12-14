<!--
  L'écran guidé de la calibration des platines (PRD M15, ticket 4), ouvert par « Calibrer » dans la
  section « Platines » des Réglages. Fine couche : la vue vient d'EcranCalibration.
-->
<script lang="ts">
  import { t } from "../../i18n/i18n.svelte";
  import { tm } from "../../i18n/message";
  import type { VueCalibration } from "../ecran-calibration";
  import type { ActionsJeu } from "../vue";

  const { vue, actions }: { vue: VueCalibration; actions: ActionsJeu } = $props();
</script>

<section class="calibration" data-testid="calibration-platine">
  <h3>{t("platines.calibrer", { appareil: tm(vue.appareil) })}</h3>
  {#if vue.etat === "fini"}
    <p role="status" data-testid="calibration-resultat">{vue.resultat ? t("platines.resultat", { calibration: tm(vue.resultat) }) : ""}</p>
    {#if vue.erreur}
      <p class="alerte" role="alert" data-testid="calibration-erreur">{tm(vue.erreur)}</p>
    {/if}
    <!-- svelte-ignore a11y_autofocus -->
    <button type="button" autofocus onclick={actions.fermerCalibration}>{t("platines.terminer")}</button>
  {:else}
    <h4 data-testid="calibration-etape">{tm(vue.etape)}</h4>
    <p data-testid="calibration-consigne">{tm(vue.consigne)}</p>
    {#if vue.erreur}
      <p class="alerte" role="alert" data-testid="calibration-erreur">{tm(vue.erreur)}</p>
    {/if}
    {#if vue.etat === "mesure"}
      <p role="status" data-testid="calibration-apercu">{vue.apercu ? tm(vue.apercu) : ""}</p>
      <button type="button" onclick={actions.validerEtapeCalibration}>{t("platines.valider")}</button>
    {:else}
      <button type="button" onclick={actions.commencerEtapeCalibration}>{t("platines.commencer")}</button>
    {/if}
    <button type="button" onclick={actions.fermerCalibration}>{t("platines.annuler")}</button>
  {/if}
</section>

<style>
  .calibration {
    width: 480px;
    max-width: 100%;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  h3,
  h4 {
    margin: 0.5rem 0 0;
  }
  p {
    margin: 0.25rem 0;
    overflow-wrap: anywhere;
  }
  button {
    font: inherit;
    padding: 0.5rem;
  }
  .alerte {
    color: #fc6;
  }
</style>
