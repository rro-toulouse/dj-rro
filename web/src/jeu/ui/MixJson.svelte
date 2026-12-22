<!--
  La saisie avant l'ajout d'un mix.json : le titre et l'artiste. Le Mix a déjà été validé. Fine
  couche : la vue vient de Bibliotheque.examiner.
-->
<script lang="ts">
  import { focaliser } from "./gestes";
  import { t } from "../../i18n/i18n.svelte";
  import type { ActionsJeu, VueMixJson } from "../vue";

  interface Props {
    vue: VueMixJson;
    actions: ActionsJeu;
  }

  const { vue, actions }: Props = $props();
</script>

<div class="panneau" role="dialog" aria-labelledby="titre-mix-json" data-testid="mix-json">
  <h2 class="question" id="titre-mix-json">{t("bibliotheque.mixJson.titre")}</h2>
  <label>
    {t("bibliotheque.verification.nom")}
    <input type="text" data-testid="mix-json-titre" value={vue.titre} oninput={(e) => actions.saisirTitre(e.currentTarget.value)} />
  </label>
  <label>
    {t("bibliotheque.verification.artiste")}
    <input type="text" data-testid="mix-json-artiste" value={vue.artiste} oninput={(e) => actions.saisirArtiste(e.currentTarget.value)} />
  </label>
  {#if vue.deja}
    <p class="alerte" data-testid="mix-json-deja">{t("bibliotheque.mixJson.deja")}</p>
  {/if}
  <div class="mots">
    <button type="button" use:focaliser data-depart onclick={actions.ajouterImport}>{t("bibliotheque.verification.ajouter")}</button>
    <button type="button" data-retour onclick={actions.annulerImport}>{t("bibliotheque.annuler")}</button>
  </div>
</div>
