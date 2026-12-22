<!--
  L'écran de Bibliothèque, en style Signal (ADR 0021) : le titre du Mix choisi en géant, les autres
  dans l'index, sa fiche et ses Difficultés en bas. Défiler choisit un Mix ; son Extrait joue et les
  ondes, derrière, le suivent. Les imports, la régénération et la suppression sont dans « Actions ».
  Fine couche : la vue vient d'EcranBibliotheque.
-->
<script lang="ts">
  import { t } from "../../i18n/i18n.svelte";
  import type { VueMorceau } from "../../import/import-morceau";
  import type { VueBibliotheque } from "../ecran-bibliotheque";
  import type { Geste } from "../navigation";
  import type { ActionsJeu } from "../vue";
  import Difficultes from "./Difficultes.svelte";
  import Morceau from "./Morceau.svelte";
  import { focaliser } from "./gestes";
  import { corpsDuTitre } from "./titre-geant";

  interface Props {
    vue: VueBibliotheque;
    morceau: VueMorceau | null;
    actions: ActionsJeu;
    chargement: boolean;
  }

  const { vue, morceau, actions, chargement }: Props = $props();

  let input: HTMLInputElement;
  let zip: HTMLInputElement;
  let stems: HTMLInputElement;
  let chanson: HTMLInputElement;
  let actionsOuvertes = $state(false);

  /** Sans WebGPU, le joueur peut préférer des Stems déjà séparés. */
  function stemsPlutot(): void {
    actions.annulerMorceau();
    stems.click();
  }

  const occupe = $derived(chargement || vue.importEnCours);
  const LANES = ["green", "blue", "red"] as const;

  const rang = $derived(vue.mixes.findIndex((m) => m.empreinte === vue.choisi));
  const mix = $derived(vue.mixes[rang]);
  const titre = $derived(mix ? mix.titre || t("bibliotheque.sansTitre") : t("bibliotheque.titre"));
  const telechargement = $derived(vue.telechargement && vue.telechargement.empreinte === vue.choisi ? vue.telechargement : null);

  async function choisirDossier(): Promise<void> {
    if (!(await actions.choisirDossier())) {
      input.click();
    }
  }

  /** Ferme le panneau des actions, puis lance celle qui est choisie. */
  function lancer(action: () => unknown): () => void {
    return () => {
      actionsOuvertes = false;
      void action();
    };
  }

  function defiler(pas: number): void {
    const suivant = vue.mixes[Math.max(0, Math.min(vue.mixes.length - 1, rang + pas))];
    if (suivant && suivant !== mix && !occupe) {
      actions.choisirMix(suivant.empreinte);
    }
  }

  function geste(e: CustomEvent<Geste>): void {
    const g = e.detail;
    if (vue.mixes.length === 0) {
      return;
    }
    // Avec la touche Tab, le focus est ailleurs que sur un Mix : Valider le clique, comme partout.
    const ailleurs = document.activeElement?.closest(".commandes, .fiche");
    if (g.type === "defiler") {
      e.preventDefault();
      (document.activeElement as HTMLElement | null)?.blur();
      defiler(g.pas);
    } else if (g.type === "valider" && !ailleurs) {
      e.preventDefault();
      if (!occupe) actions.jouer();
    }
  }

  // La molette, et le pavé tactile qui envoie beaucoup de petits pas.
  let molette = 0;
  function rouler(e: WheelEvent): void {
    if (actionsOuvertes || vue.stems || vue.suppression || morceau) {
      return;
    }
    molette += e.deltaMode === 0 ? e.deltaY : e.deltaY * 40;
    const crans = Math.trunc(molette / 80);
    if (crans !== 0) {
      molette -= crans * 80;
      defiler(crans);
    }
  }
</script>

{#snippet imports()}
  <button type="button" use:focaliser data-depart onclick={lancer(() => chanson.click())} disabled={occupe}>{t("bibliotheque.importerMorceau")}</button>
  <button type="button" onclick={lancer(() => stems.click())} disabled={occupe}>{t("bibliotheque.importerStems")}</button>
  <button type="button" onclick={lancer(() => zip.click())} disabled={occupe}>{t("bibliotheque.importerZip")}</button>
  <button type="button" onclick={lancer(choisirDossier)} disabled={occupe}>{t("bibliotheque.importerDossier")}</button>
{/snippet}

<main class="ecran" class:vierge={!mix} data-ecran ongeste={geste} onwheel={rouler}>
  {#key vue.choisi}
    <h1 style:font-size={`${corpsDuTitre(titre)}vh`}>{titre}</h1>
  {/key}

  {#if !mix}
    <p class="vide" data-testid="bibliotheque-vide">{t("bibliotheque.vide")}</p>
    <div class="mots importer">{@render imports()}</div>
  {:else}
    <ul data-testid="bibliotheque">
      {#each vue.mixes as m, i (m.empreinte)}
        <li
          data-testid="mix"
          class:choisi={i === rang}
          style:transform={`translateY(${(i - rang) * 100}%)`}
          style:opacity={Math.max(0, 1 - Math.abs(i - rang) * 0.13)}
        >
          <button type="button" class="choix" aria-pressed={i === rang} disabled={occupe} onclick={() => actions.choisirMix(m.empreinte)}>
            <span class="titre" data-testid="titre">{m.titre || t("bibliotheque.sansTitre")}</span>
            {#if !m.telecharge}<small data-testid="a-telecharger">{m.taille}</small>{/if}
          </button>
        </li>
      {/each}
    </ul>

    <section class="fiche" data-testid="fiche">
      <div class="identite">
        <p class="artiste">{mix.artiste}</p>
        {#if telechargement}
          <p>{t("bibliotheque.telechargement", { pourcent: telechargement.pourcent })}</p>
          <progress data-testid="progression" max="100" value={telechargement.pourcent}></progress>
        {:else if mix.livre}
          <p data-testid="livre">
            {mix.telecharge ? t("bibliotheque.livre") : t("bibliotheque.livreATelecharger", { taille: mix.taille })}
          </p>
        {:else}
          <p data-testid="importe-le">{t("bibliotheque.importeLe", { date: mix.importeLe })}</p>
        {/if}
        {#if mix.licence}
          <p data-testid="licence" title={mix.licence.source}>{mix.licence.auteur} · {mix.licence.spdx}</p>
        {/if}
      </div>
      <Difficultes
        id="difficulte"
        score="meilleur"
        label={t("bibliotheque.difficulte")}
        difficultes={mix.difficultes.map((d) => ({ ...d, score: d.meilleur }))}
        choisie={vue.difficulte}
        choisir={actions.choisirDifficulte}
        {occupe}
      />
      <p class="rang">{rang + 1} / {vue.mixes.length}</p>
    </section>
  {/if}

  <nav class="commandes">
    <button type="button" data-bouton="vert" onclick={actions.jouer} disabled={!vue.jouer || occupe}>
      {chargement ? t("bibliotheque.chargement") : t("bibliotheque.jouer")}
    </button>
    {#if mix}
      <button type="button" data-bouton="bleu" data-actions onclick={() => (actionsOuvertes = true)} disabled={occupe}>{t("bibliotheque.actions")}</button>
    {/if}
    <button type="button" onclick={actions.ouvrirPlaylists} disabled={occupe}>{t("bibliotheque.playlists")}</button>
    <button type="button" onclick={actions.ouvrirReglages} disabled={occupe}>{t("bibliotheque.reglages")}</button>
    {#if !mix}
      <a href="calibration.html">{t("bibliotheque.calibrer")}</a>
    {/if}
  </nav>

  <input
    bind:this={input}
    type="file"
    webkitdirectory
    hidden
    data-testid="dossier-mix"
    onchange={() => input.files && actions.dossierChoisi(input.files)}
  />
  <input
    bind:this={zip}
    type="file"
    accept=".zip,application/zip"
    hidden
    data-testid="zip-mix"
    onchange={() => zip.files?.[0] && actions.zipChoisi(zip.files[0])}
  />
  <input
    bind:this={stems}
    type="file"
    accept="audio/*"
    multiple
    hidden
    data-testid="stems-mix"
    onchange={() => {
      if (stems.files) actions.stemsChoisis(stems.files);
      stems.value = "";
    }}
  />
  <input
    bind:this={chanson}
    type="file"
    accept="audio/*"
    hidden
    data-testid="morceau"
    onchange={() => {
      if (chanson.files) actions.morceauChoisi(chanson.files);
      chanson.value = "";
    }}
  />

  {#if actionsOuvertes && mix}
    <div class="panneau mots" role="dialog" aria-label={t("bibliotheque.actions")} data-testid="actions">
      {@render imports()}
      {#if !mix.livre}
        <button type="button" disabled={occupe} onclick={lancer(() => actions.regenererCharts(mix.empreinte))}>{t("bibliotheque.regenerer")}</button>
      {/if}
      {#if mix.telecharge}
        <button type="button" disabled={occupe} onclick={lancer(() => actions.supprimerMix(mix.empreinte))}>{t("bibliotheque.supprimer")}</button>
      {/if}
      <a href="calibration.html">{t("bibliotheque.calibrer")}</a>
      <button type="button" data-bouton="rouge" data-retour onclick={() => (actionsOuvertes = false)}>{t("bibliotheque.retour")}</button>
    </div>
  {/if}

  {#if morceau}
    <Morceau vue={morceau} {actions} {stemsPlutot} />
  {/if}

  {#if vue.stems}
    <div class="panneau" role="dialog" aria-labelledby="titre-stems" data-testid="choix-stems">
      <h2 class="question" id="titre-stems">{t("bibliotheque.stems.titre")}</h2>
      {#each vue.stems as stem, i (i)}
        <label>
          {t("bibliotheque.stems.lane", { fichier: stem.nom })}
          <select data-testid="lane" value={stem.lane} onchange={(e) => actions.choisirLane(i, Number(e.currentTarget.value))}>
            {#each LANES as lane, code (lane)}
              <option value={code}>{t(`bibliotheque.stems.${lane}`)}</option>
            {/each}
          </select>
        </label>
      {/each}
      <div class="mots">
        <button type="button" use:focaliser data-depart onclick={actions.importerStems}>{t("bibliotheque.stems.importer")}</button>
        <button type="button" data-retour onclick={actions.annulerStems}>{t("bibliotheque.stems.annuler")}</button>
      </div>
    </div>
  {/if}

  {#if vue.suppression}
    <div class="panneau" role="alertdialog" aria-labelledby="question" data-testid="confirmation">
      <p class="question" id="question">
        {t(vue.suppression.livre ? "bibliotheque.suppression.livre" : "bibliotheque.suppression.importe", {
          titre: vue.suppression.titre || t("bibliotheque.sansTitre"),
        })}
      </p>
      <div class="mots">
        <button type="button" onclick={actions.confirmerSuppression}>{t("bibliotheque.suppression.confirmer")}</button>
        <button type="button" use:focaliser data-depart data-retour onclick={actions.annulerSuppression}>{t("bibliotheque.suppression.annuler")}</button>
      </div>
    </div>
  {/if}
</main>

<style>
  .vierge {
    --pied: 9.5vh;
  }
  h1 {
    position: absolute;
    left: var(--bord);
    top: 4.5vh;
    width: min(66vw, 128vh);
    line-height: 0.88;
    overflow-wrap: anywhere;
    animation: pousse 0.2s cubic-bezier(0.2, 0.9, 0.2, 1);
  }
  @keyframes pousse {
    from {
      transform: translateY(3vh);
      opacity: 0;
    }
  }
  ul {
    --ligne: 4.8vh;
    position: absolute;
    right: var(--bord);
    top: 4.5vh;
    width: min(24vw, 46vh);
    height: 50vh;
    overflow: clip;
  }
  li {
    position: absolute;
    top: calc(25vh - var(--ligne) / 2);
    left: 0;
    right: 0;
    height: var(--ligne);
    transition: transform 0.16s ease-out;
  }
  @media (prefers-reduced-motion: reduce) {
    h1 {
      animation: none;
    }
    li {
      transition: none;
    }
  }
  .choix {
    display: flex;
    align-items: baseline;
    gap: 0.5em;
    max-width: 100%;
    margin-left: auto;
    height: 100%;
    padding: 0;
    font-size: 3.3vh;
    line-height: 1.3;
  }
  .choix small {
    flex: none;
    font-size: 0.75em;
    color: var(--retrait);
  }
  .titre {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .choisi .choix {
    border-color: #fff;
    color: #fff;
    font-weight: 800;
  }
  .vide {
    position: absolute;
    left: var(--bord);
    top: 34vh;
    max-width: 100vh;
    font-size: 1.4em;
  }
  .importer {
    position: absolute;
    left: var(--bord);
    top: 43vh;
    --mot: 7vh;
  }
  .panneau.mots {
    gap: 0;
  }
  .panneau.mots > * {
    width: auto;
  }
  .fiche {
    position: absolute;
    left: var(--bord);
    right: var(--bord);
    bottom: 13.5vh;
    display: flex;
    justify-content: space-between;
    align-items: flex-end;
    gap: 3vw;
    text-shadow: 0 0 8px var(--fond), 0 0 8px var(--fond);
  }
  .identite {
    width: 15em;
    line-height: 1.25;
  }
  .artiste {
    font-size: 1.5em;
    line-height: 1.1;
    color: #fff;
  }
  .rang {
    min-width: 4em;
    font-size: 1.5em;
    line-height: 1.1;
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
</style>
