<!--
  L'écran de Bibliothèque (PRD M16, ticket 5), qui remplace le menu de M14 : les Mix importés, avec
  leurs Difficultés, le meilleur score de chacune et la date d'import ; Jouer, à la Difficulté
  choisie ; Supprimer, confirmé ; l'import d'un dossier ou d'un zip (ticket 2) ; l'accès aux
  réglages et à la calibration de la latence. Les Mix livrés (PRD M17, ticket 3) : leur taille tant
  qu'ils ne sont pas téléchargés, la progression du téléchargement ; les supprimer vide leur cache.
  Fine couche : la vue vient d'EcranBibliotheque.
-->
<script lang="ts">
  import { t } from "../../i18n/i18n.svelte";
  import type { VueMorceau } from "../../import/import-morceau";
  import type { VueBibliotheque } from "../ecran-bibliotheque";
  import type { ActionsJeu } from "../vue";
  import Morceau from "./Morceau.svelte";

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

  /** Sans WebGPU, le joueur peut préférer des Stems déjà séparés. */
  function stemsPlutot(): void {
    actions.annulerMorceau();
    stems.click();
  }

  const occupe = $derived(chargement || vue.importEnCours);
  const LANES = ["green", "blue", "red"] as const;

  const difficultes = $derived(vue.mixes.find((m) => m.empreinte === vue.choisi)?.difficultes ?? []);

  async function choisirDossier(): Promise<void> {
    if (!(await actions.choisirDossier())) {
      input.click();
    }
  }
</script>

<main class="bibliotheque">
  <h1>{t("bibliotheque.titre")}</h1>
  <div class="imports">
    <button type="button" onclick={choisirDossier} disabled={occupe}>{t("bibliotheque.importerDossier")}</button>
    <input
      bind:this={input}
      type="file"
      webkitdirectory
      hidden
      data-testid="dossier-mix"
      onchange={() => input.files && actions.dossierChoisi(input.files)}
    />
    <button type="button" onclick={() => zip.click()} disabled={occupe}>{t("bibliotheque.importerZip")}</button>
    <input
      bind:this={zip}
      type="file"
      accept=".zip,application/zip"
      hidden
      data-testid="zip-mix"
      onchange={() => zip.files?.[0] && actions.zipChoisi(zip.files[0])}
    />
    <button type="button" onclick={() => stems.click()} disabled={occupe}>{t("bibliotheque.importerStems")}</button>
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
    <button type="button" onclick={() => chanson.click()} disabled={occupe}>{t("bibliotheque.importerMorceau")}</button>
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
  </div>

  {#if vue.mixes.length === 0}
    <p class="vide" data-testid="bibliotheque-vide">{t("bibliotheque.vide")}</p>
  {:else}
    <ul data-testid="bibliotheque">
      {#each vue.mixes as mix (mix.empreinte)}
        <li data-testid="mix" class:choisi={mix.empreinte === vue.choisi}>
          <button
            type="button"
            class="choix"
            aria-pressed={mix.empreinte === vue.choisi}
            disabled={occupe}
            onclick={() => actions.choisirMix(mix.empreinte)}
          >
            <span class="titre" data-testid="titre">{mix.titre || t("bibliotheque.sansTitre")}</span>
            <span class="artiste">{mix.artiste}</span>
            {#if mix.livre}
              <span class="date" data-testid="livre">
                {mix.telecharge ? t("bibliotheque.livre") : t("bibliotheque.livreATelecharger", { taille: mix.taille })}
              </span>
            {:else}
              <span class="date" data-testid="importe-le">{t("bibliotheque.importeLe", { date: mix.importeLe })}</span>
            {/if}
            {#if mix.licence}
              <span class="licence" data-testid="licence" title={mix.licence.source}>{mix.licence.auteur} · {mix.licence.spdx}</span>
            {/if}
            {#if vue.telechargement?.empreinte === mix.empreinte}
              <progress class="progression" data-testid="progression" max="100" value={vue.telechargement.pourcent}>
                {t("bibliotheque.progression", { pourcent: vue.telechargement.pourcent })}
              </progress>
            {/if}
            <span class="difficultes">
              {#each mix.difficultes as d (d.code)}
                <span data-testid="meilleur-{d.nom.toLowerCase()}">
                  {d.meilleur === null
                    ? t("bibliotheque.sansMeilleur", { difficulte: d.nom })
                    : t("bibliotheque.meilleur", { difficulte: d.nom, score: d.meilleur })}
                </span>
              {/each}
            </span>
          </button>
          <div class="secondaires">
            {#if !mix.livre}
              <button type="button" class="supprimer" disabled={occupe} onclick={() => actions.regenererCharts(mix.empreinte)}>
                {t("bibliotheque.regenerer")}
              </button>
            {/if}
            {#if mix.telecharge}
              <button type="button" class="supprimer" disabled={occupe} onclick={() => actions.supprimerMix(mix.empreinte)}>
                {t("bibliotheque.supprimer")}
              </button>
            {/if}
          </div>
        </li>
      {/each}
    </ul>
  {/if}

  <label>
    {t("bibliotheque.difficulte")}
    <select
      data-testid="difficulte"
      value={vue.difficulte ?? ""}
      disabled={difficultes.length === 0 || occupe}
      onchange={(e) => actions.choisirDifficulte(Number(e.currentTarget.value))}
    >
      {#each difficultes as d (d.code)}
        <option value={d.code}>{d.nom}</option>
      {/each}
    </select>
  </label>
  <button type="button" onclick={actions.jouer} disabled={!vue.jouer || occupe}>
    {chargement ? t("bibliotheque.chargement") : t("bibliotheque.jouer")}
  </button>
  <button type="button" onclick={actions.ouvrirPlaylists} disabled={occupe}>{t("bibliotheque.playlists")}</button>
  <button type="button" onclick={actions.ouvrirReglages} disabled={occupe}>{t("bibliotheque.reglages")}</button>
  <a href="calibration.html">{t("bibliotheque.calibrer")}</a>

  {#if morceau}
    <Morceau vue={morceau} {actions} {stemsPlutot} />
  {/if}

  {#if vue.stems}
    <div class="dialogue" role="dialog" aria-labelledby="titre-stems" data-testid="choix-stems">
      <p id="titre-stems">{t("bibliotheque.stems.titre")}</p>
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
      <button type="button" onclick={actions.importerStems}>{t("bibliotheque.stems.importer")}</button>
      <button type="button" onclick={actions.annulerStems}>{t("bibliotheque.stems.annuler")}</button>
    </div>
  {/if}

  {#if vue.suppression}
    <div class="confirmation" role="alertdialog" aria-labelledby="question" data-testid="confirmation">
      <p id="question">
        {t(vue.suppression.livre ? "bibliotheque.suppression.livre" : "bibliotheque.suppression.importe", {
          titre: vue.suppression.titre || t("bibliotheque.sansTitre"),
        })}
      </p>
      <button type="button" onclick={actions.confirmerSuppression}>{t("bibliotheque.suppression.confirmer")}</button>
      <button type="button" onclick={actions.annulerSuppression}>{t("bibliotheque.suppression.annuler")}</button>
    </div>
  {/if}
</main>

<style>
  .bibliotheque {
    position: fixed;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.75rem;
    padding: 48px 0 6rem;
    background: #050509;
    overflow-y: auto;
  }
  h1 {
    font-size: 64px;
    margin: 0 0 1rem;
    color: #3cf;
    text-shadow: 0 0 12px #3cf;
  }
  .imports,
  ul,
  .vide,
  label,
  select,
  button,
  a {
    width: 480px;
    max-width: calc(100vw - 32px);
    box-sizing: border-box;
  }
  .imports {
    display: flex;
    gap: 0.5rem;
  }
  .imports button {
    flex: 1;
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  li {
    display: flex;
    gap: 0.5rem;
  }
  li.choisi .choix {
    outline: 2px solid #3cf;
  }
  .choix {
    flex: 1;
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 0.1rem 0.5rem;
    text-align: left;
    width: auto;
  }
  .titre {
    font-weight: bold;
  }
  .date {
    grid-column: 2;
    grid-row: 1;
    font-size: 0.8em;
  }
  .licence {
    grid-column: 2;
    grid-row: 2;
    font-size: 0.8em;
  }
  .progression {
    grid-column: 1 / -1;
    width: 100%;
  }
  .difficultes {
    grid-column: 1 / -1;
    display: flex;
    flex-wrap: wrap;
    gap: 0.75rem;
    font-size: 0.9em;
  }
  .secondaires {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    width: 7.5rem;
  }
  .secondaires button {
    flex: 1;
    width: 100%;
    font-size: 0.85em;
  }
  .vide {
    margin: 0;
    text-align: center;
  }
  label {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
  }
  button,
  select {
    font: inherit;
    padding: 0.5rem;
  }
  a {
    color: #3cf;
    text-align: center;
  }
  .dialogue {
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
  .dialogue p {
    margin: 0;
  }
  .dialogue label,
  .dialogue select,
  .dialogue button {
    width: 100%;
  }
  .confirmation {
    position: fixed;
    inset: 30% auto auto 50%;
    transform: translateX(-50%);
    width: 480px;
    max-width: calc(100vw - 32px);
    box-sizing: border-box;
    padding: 1rem;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    background: #10101a;
    border: 1px solid #ff6b6b;
  }
  .confirmation p {
    margin: 0;
  }
  .confirmation button {
    width: 100%;
  }
</style>
