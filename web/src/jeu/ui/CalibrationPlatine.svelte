<!--
  L'écran guidé de la calibration des platines (PRD M15, ticket 4), ouvert par « Calibrer » dans la
  section « Commandes » des Réglages. Fine couche : la vue vient d'EcranCalibration.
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
    <div class="mots">
      <!-- svelte-ignore a11y_autofocus -->
      <button type="button" autofocus data-depart data-retour onclick={actions.fermerCalibration}>{t("platines.terminer")}</button>
    </div>
  {:else}
    <h4 data-testid="calibration-etape">{tm(vue.etape)}</h4>
    <p data-testid="calibration-consigne">{tm(vue.consigne)}</p>
    {#if vue.erreur}
      <p class="alerte" role="alert" data-testid="calibration-erreur">{tm(vue.erreur)}</p>
    {/if}
    {#if vue.etat === "mesure"}
      <p role="status" data-testid="calibration-apercu">{vue.apercu ? tm(vue.apercu) : ""}</p>
    {/if}
    <div class="mots">
      {#if vue.etat === "mesure"}
        <button type="button" data-depart onclick={actions.validerEtapeCalibration}>{t("platines.valider")}</button>
      {:else}
        <button type="button" data-depart onclick={actions.commencerEtapeCalibration}>{t("platines.commencer")}</button>
      {/if}
      <button type="button" data-retour onclick={actions.fermerCalibration}>{t("platines.annuler")}</button>
    </div>
  {/if}
</section>

<style>
  h3 {
    font-size: 5.4vh;
    line-height: 1.1;
    color: #fff;
  }
  h4 {
    margin-top: 2vh;
    font-size: 1.5em;
    color: #fff;
  }
  p {
    margin: 0.4em 0;
    overflow-wrap: anywhere;
  }
  .mots {
    margin-top: 3vh;
  }
</style>
