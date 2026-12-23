<!--
  Le récapitulatif d'une Playlist finie (PRD M17, ticket 7) : le total en géant et le score de chaque
  Mix, puis une page par Mix, avec son bilan. Le plateau, le Crossfader et les flèches tournent les
  pages ; derrière, les ondes dessinent la montée du score de la page.
-->
<script lang="ts">
  import { langue, t } from "../../i18n/i18n.svelte";
  import { nombre } from "../../i18n/traduire";
  import type { VueEnchainement, VueRecapitulatif } from "../enchainement";
  import type { Geste } from "../navigation";
  import Bilan from "./Bilan.svelte";
  import { focaliser } from "./gestes";

  interface Props {
    vue: VueEnchainement;
    recapitulatif: VueRecapitulatif;
    tourner: (pas: 1 | -1) => void;
    playlists: () => void;
  }

  const { vue, recapitulatif, tourner, playlists }: Props = $props();
  const n = (x: number) => nombre(langue(), x);
  const nomDuMix = (titre: string) => titre || t("playlists.sansTitre");

  function geste(e: CustomEvent<Geste>): void {
    const g = e.detail;
    if (g.type === "defiler" || g.type === "regler") {
      e.preventDefault();
      tourner(g.pas);
    }
  }
</script>

<main class="ecran" data-testid="recapitulatif" data-ecran ongeste={geste}>
  {#if recapitulatif.detail}
    {@const { rang, titre, bilan } = recapitulatif.detail}
    <Bilan titre={`${rang} · ${nomDuMix(titre)}`} vue={bilan} />
  {:else}
    <h2>{t("partie.recapitulatif.titre")} · {vue.nom}</h2>
    <p class="total" data-testid="playlist-cumul">{n(vue.cumul)}</p>
    <ol>
      {#each recapitulatif.mixes as m, i (i)}
        <li data-testid="recapitulatif-mix"><span class="titre">{nomDuMix(m.titre)}</span> <strong>{n(m.score)}</strong></li>
      {/each}
    </ol>
  {/if}
  <nav class="commandes">
    <button type="button" use:focaliser data-depart data-retour data-bouton="vert" onclick={playlists}>{t("partie.fin.playlists")}</button>
    <button type="button" disabled={recapitulatif.page === 0} onclick={() => tourner(-1)}>← {t("partie.recapitulatif.precedente")}</button>
    <span data-testid="recapitulatif-page">{recapitulatif.page + 1} / {recapitulatif.pages}</span>
    <button type="button" disabled={recapitulatif.page === recapitulatif.pages - 1} onclick={() => tourner(1)}>{t("partie.recapitulatif.suivante")} →</button>
  </nav>
</main>

<style>
  main {
    box-sizing: border-box;
    padding: 5vh var(--bord) 0;
    text-shadow: 0 0 8px var(--fond), 0 0 8px var(--fond);
  }
  h2 {
    overflow: hidden;
    font-size: 5vh;
    line-height: 1.1;
    font-weight: 500;
    color: var(--texte);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .total {
    margin-left: -0.03em;
    font-size: 27vh;
    line-height: 0.9;
    font-weight: 800;
    color: #fff;
    font-variant-numeric: tabular-nums;
  }
  /* Huit Mix par colonne ; une longue Playlist défile de côté. */
  ol {
    display: grid;
    grid-template-rows: repeat(8, auto);
    grid-auto-flow: column;
    grid-auto-columns: min(62vh, 100%);
    justify-content: start;
    column-gap: 6vh;
    margin-top: 2vh;
    overflow-x: auto;
    scrollbar-width: thin;
    scrollbar-color: var(--filet) transparent;
    font-size: 3.4vh;
    line-height: 1.35;
  }
  li {
    display: flex;
    justify-content: space-between;
    gap: 1em;
    min-width: 0;
  }
  .titre {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  strong {
    font-weight: 800;
    color: #fff;
    font-variant-numeric: tabular-nums;
  }
  .commandes span {
    padding: 0.1em 0;
    font-variant-numeric: tabular-nums;
  }
</style>
