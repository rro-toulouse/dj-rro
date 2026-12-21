<!--
  L'Import d'un morceau entier, avant sa vérification (#14) : les confirmations, l'avancement de la
  Séparation et son annulation. Fine couche : la vue vient d'ImportMorceau.
-->
<script lang="ts">
  import { t } from "../../i18n/i18n.svelte";
  import type { VueMorceau } from "../../import/import-morceau";
  import type { ActionsJeu } from "../vue";

  interface Props {
    vue: VueMorceau;
    actions: ActionsJeu;
    stemsPlutot: () => void;
  }

  const { vue, actions, stemsPlutot }: Props = $props();
  const minutes = (secondes: number) => Math.max(1, Math.ceil(secondes / 60));
</script>

<div class="morceau" role="dialog" aria-live="polite" data-testid="import-morceau">
  {#if vue.etape === "dejaImporte"}
    <p data-testid="deja-importe">{t("bibliotheque.morceau.dejaImporte", { titre: vue.titre || t("bibliotheque.sansTitre") })}</p>
    <button type="button" onclick={actions.confirmerMorceau}>{t("bibliotheque.morceau.separerQuandMeme")}</button>
  {:else if vue.etape === "sansWebgpu"}
    <p data-testid="sans-webgpu">{t("bibliotheque.morceau.sansWebgpu", { minutes: vue.minutes })}</p>
    <button type="button" onclick={actions.confirmerMorceau}>{t("bibliotheque.morceau.surProcesseur")}</button>
    <button type="button" onclick={stemsPlutot}>{t("bibliotheque.morceau.stemsPlutot")}</button>
  {:else if vue.etape === "modele"}
    <p>{t("bibliotheque.morceau.modele", { pourcent: vue.pourcent })}</p>
    <progress max="100" value={vue.pourcent}></progress>
  {:else if vue.etape === "separation"}
    <p data-testid="separation">{t("bibliotheque.morceau.separation", { pourcent: vue.pourcent })}</p>
    <progress max="100" value={vue.pourcent}></progress>
    {#if vue.restant !== null}
      <p>{t("bibliotheque.morceau.restant", { minutes: minutes(vue.restant) })}</p>
    {/if}
  {:else}
    <p>{t(vue.etape === "lecture" ? "bibliotheque.morceau.lecture" : "bibliotheque.morceau.preparation")}</p>
  {/if}
  <button type="button" onclick={actions.annulerMorceau}>{t("bibliotheque.stems.annuler")}</button>
</div>

<style>
  .morceau {
    position: fixed;
    inset: 20% auto auto 50%;
    transform: translateX(-50%);
    width: 480px;
    max-width: calc(100vw - 32px);
    box-sizing: border-box;
    padding: 1rem;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    background: #10101a;
    border: 1px solid #3cf;
  }
  p {
    margin: 0;
  }
  progress {
    width: 100%;
  }
  button {
    font: inherit;
    padding: 0.5rem;
  }
</style>
