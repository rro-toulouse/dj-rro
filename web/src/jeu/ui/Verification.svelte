<!--
  La vérification d'un Import avant l'ajout (#12) : titre, artiste, BPM, écoute au métronome.
  Fine couche : la vue vient de VerificationImport.
-->
<script lang="ts">
  import { focaliser } from "./gestes";
  import { t } from "../../i18n/i18n.svelte";
  import type { VueVerification } from "../../import/verification";
  import type { ActionsJeu } from "../vue";

  interface Props {
    vue: VueVerification;
    actions: ActionsJeu;
  }

  const { vue, actions }: Props = $props();
</script>

<div class="panneau" role="dialog" aria-labelledby="titre-verification" data-testid="verification">
  <h2 class="question" id="titre-verification">{t(vue.remplacement ? "bibliotheque.verification.titreRegeneration" : "bibliotheque.verification.titre")}</h2>
  <label>
    {t("bibliotheque.verification.nom")}
    <input type="text" data-testid="verification-titre" value={vue.titre} oninput={(e) => actions.saisirTitre(e.currentTarget.value)} />
  </label>
  <label>
    {t("bibliotheque.verification.artiste")}
    <input type="text" data-testid="verification-artiste" value={vue.artiste} oninput={(e) => actions.saisirArtiste(e.currentTarget.value)} />
  </label>
  <label>
    {t("bibliotheque.verification.bpm")}
    <input
      type="number"
      step="0.01"
      data-testid="verification-bpm"
      value={vue.bpm}
      disabled={vue.occupe}
      onchange={(e) => actions.changerBpm(Number(e.currentTarget.value))}
    />
  </label>
  <div class="rangee">
    <button type="button" disabled={vue.occupe} onclick={() => actions.changerBpm(vue.bpm / 2)}>÷2</button>
    <button type="button" disabled={vue.occupe} onclick={() => actions.changerBpm(vue.bpm * 2)}>×2</button>
  </div>
  {#if vue.tempoIntrouvable}
    <p class="alerte" data-testid="tempo-introuvable">{t("bibliotheque.verification.tempoIntrouvable")}</p>
  {:else if vue.tempoInstable}
    <p class="alerte" data-testid="tempo-instable">{t("bibliotheque.verification.tempoInstable")}</p>
  {/if}
  <div class="rangee">
    <button type="button" disabled={vue.occupe} onclick={actions.ecouter}>{t("bibliotheque.verification.ecouter")}</button>
    <button type="button" disabled={!vue.ecoute} onclick={actions.arreterEcoute}>{t("bibliotheque.verification.arreter")}</button>
  </div>
  {#if vue.remplacement}
    <p class="alerte" data-testid="avertissement-remplacement">{t("bibliotheque.verification.avertissementRemplacement")}</p>
  {/if}
  <div class="mots">
    <button type="button" use:focaliser data-depart disabled={vue.occupe} onclick={actions.ajouterImport}>
      {t(vue.remplacement ? "bibliotheque.verification.remplacer" : "bibliotheque.verification.ajouter")}
    </button>
    <button type="button" data-retour onclick={actions.annulerImport}>{t("bibliotheque.stems.annuler")}</button>
  </div>
</div>
