<!--
  L'Import d'un morceau entier, avant sa vérification (#14) : les confirmations, l'avancement de la
  Séparation et son annulation. Fine couche : la vue vient d'ImportMorceau.
-->
<script lang="ts">
  import { focaliser } from "./gestes";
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

<div class="panneau" role="dialog" aria-live="polite" data-testid="import-morceau">
  {#if vue.etape === "dejaImporte"}
    <p class="question" data-testid="deja-importe">{t("bibliotheque.morceau.dejaImporte", { titre: vue.titre || t("bibliotheque.sansTitre") })}</p>
  {:else if vue.etape === "sansWebgpu"}
    <p class="question" data-testid="sans-webgpu">{t("bibliotheque.morceau.sansWebgpu", { minutes: vue.minutes })}</p>
  {:else if vue.etape === "modele"}
    <p class="question">{t("bibliotheque.morceau.modele", { pourcent: vue.pourcent })}</p>
    <progress max="100" value={vue.pourcent}></progress>
  {:else if vue.etape === "separation"}
    <p class="question" data-testid="separation">{t("bibliotheque.morceau.separation", { pourcent: vue.pourcent })}</p>
    <progress max="100" value={vue.pourcent}></progress>
    {#if vue.restant !== null}
      <p>{t("bibliotheque.morceau.restant", { minutes: minutes(vue.restant) })}</p>
    {/if}
  {:else}
    <p class="question">{t(vue.etape === "lecture" ? "bibliotheque.morceau.lecture" : "bibliotheque.morceau.preparation")}</p>
  {/if}
  <div class="mots">
    {#if vue.etape === "dejaImporte"}
      <button type="button" onclick={actions.confirmerMorceau}>{t("bibliotheque.morceau.separerQuandMeme")}</button>
    {:else if vue.etape === "sansWebgpu"}
      <button type="button" onclick={actions.confirmerMorceau}>{t("bibliotheque.morceau.surProcesseur")}</button>
      <button type="button" onclick={stemsPlutot}>{t("bibliotheque.morceau.stemsPlutot")}</button>
    {/if}
    <button type="button" use:focaliser data-depart data-retour onclick={actions.annulerMorceau}>{t("bibliotheque.stems.annuler")}</button>
  </div>
</div>
