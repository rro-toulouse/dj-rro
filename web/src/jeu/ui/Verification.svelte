<!--
  La vérification d'un Import avant l'ajout (#12) : titre, artiste, BPM, écoute au métronome.
  Fine couche : la vue vient de VerificationImport.
-->
<script lang="ts">
  import { t } from "../../i18n/i18n.svelte";
  import type { VueVerification } from "../../import/verification";
  import type { ActionsJeu } from "../vue";

  interface Props {
    vue: VueVerification;
    actions: ActionsJeu;
  }

  const { vue, actions }: Props = $props();
</script>

<div class="verification" role="dialog" aria-labelledby="titre-verification" data-testid="verification">
  <p id="titre-verification">{t(vue.remplacement ? "bibliotheque.verification.titreRegeneration" : "bibliotheque.verification.titre")}</p>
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
    <p class="avertissement" data-testid="tempo-introuvable">{t("bibliotheque.verification.tempoIntrouvable")}</p>
  {:else if vue.tempoInstable}
    <p class="avertissement" data-testid="tempo-instable">{t("bibliotheque.verification.tempoInstable")}</p>
  {/if}
  <div class="rangee">
    <button type="button" disabled={vue.occupe} onclick={actions.ecouter}>{t("bibliotheque.verification.ecouter")}</button>
    <button type="button" disabled={!vue.ecoute} onclick={actions.arreterEcoute}>{t("bibliotheque.verification.arreter")}</button>
  </div>
  {#if vue.remplacement}
    <p class="avertissement" data-testid="avertissement-remplacement">{t("bibliotheque.verification.avertissementRemplacement")}</p>
  {/if}
  <button type="button" disabled={vue.occupe} onclick={actions.ajouterImport}>
    {t(vue.remplacement ? "bibliotheque.verification.remplacer" : "bibliotheque.verification.ajouter")}
  </button>
  <button type="button" onclick={actions.annulerImport}>{t("bibliotheque.stems.annuler")}</button>
</div>

<style>
  .verification {
    position: fixed;
    inset: 8% auto auto 50%;
    transform: translateX(-50%);
    width: 480px;
    max-width: calc(100vw - 32px);
    max-height: 85vh;
    overflow-y: auto;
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
  .avertissement {
    color: #fc6;
  }
  label {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
  }
  .rangee {
    display: flex;
    gap: 0.5rem;
  }
  .rangee button {
    flex: 1;
  }
  input,
  button {
    font: inherit;
    padding: 0.5rem;
    box-sizing: border-box;
  }
</style>
