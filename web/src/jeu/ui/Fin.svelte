<!--
  L'écran de fin (PRD M14, ticket 4), en style Signal (ADR 0021) : le score en géant, le nombre de
  jugements par type et la meilleure série ; derrière, les ondes dessinent la montée du score. Dans une
  Playlist (PRD M17, ticket 7), c'est l'écran intermédiaire : le rang de la Partie et le cumul, avec
  « Suivant » et « Abandonner » ; après la dernière Partie, le total et le retour aux Playlists. Textes
  du catalogue `partie`, nombres écrits dans la langue du joueur (PRD M18).
-->
<script lang="ts">
  import { langue, t } from "../../i18n/i18n.svelte";
  import { nombre } from "../../i18n/traduire";
  import type { VueEnchainement } from "../enchainement";
  import type { VueBilan } from "../hud";
  import { focaliser } from "./gestes";

  interface Props {
    vue: VueBilan;
    playlist: VueEnchainement | null;
    menu: () => void;
    suivant: () => void;
  }

  const { vue, playlist, menu, suivant }: Props = $props();
  const n = (x: number) => nombre(langue(), x);
</script>

<main class="ecran" data-testid="fin" data-ecran>
  <h2>{t("partie.fin.titre")}</h2>
  <p class="score" data-testid="fin-score">{n(vue.score)}</p>
  <dl>
    {#each vue.jugements as j (j.id)}
      <div>
        <dt>{t(j.cle)}</dt>
        <dd data-testid={`fin-${j.id}`}>{n(j.nombre)}</dd>
      </div>
    {/each}
    <div>
      <dt>{t("partie.fin.meilleurStreak")}</dt>
      <dd data-testid="fin-streak">{n(vue.meilleurStreak)}</dd>
    </div>
  </dl>
  {#if playlist}
    <p class="playlist">
      {playlist.nom} · {t("partie.fin.partie")} <span data-testid="playlist-rang">{playlist.rang}</span> ·
      {t(playlist.termine ? "partie.fin.total" : "partie.fin.cumul")}
      <strong data-testid="playlist-cumul">{n(playlist.cumul)}</strong>
    </p>
  {/if}
  <nav class="commandes">
    {#if playlist?.suivant}
      <button type="button" use:focaliser data-depart data-bouton="vert" onclick={suivant}>{t("partie.fin.suivant")}</button>
      <button type="button" data-retour data-bouton="rouge" onclick={menu}>{t("partie.fin.abandonner")}</button>
    {:else}
      <button type="button" use:focaliser data-depart data-retour data-bouton="vert" onclick={menu}>
        {t(playlist ? "partie.fin.playlists" : "partie.fin.menu")}
      </button>
    {/if}
  </nav>
</main>

<style>
  main {
    box-sizing: border-box;
    padding: 5vh var(--bord) 0;
    text-shadow: 0 0 8px var(--fond), 0 0 8px var(--fond);
  }
  h2 {
    font-size: 5vh;
    line-height: 1;
    font-weight: 500;
    color: var(--texte);
  }
  .score {
    margin-left: -0.03em;
    font-size: 36vh;
    line-height: 0.9;
    font-weight: 800;
    color: #fff;
    font-variant-numeric: tabular-nums;
  }
  dl {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4em 1.8em;
    margin-top: 1vh;
  }
  dd {
    font-size: 1.7em;
    font-weight: 800;
    line-height: 1;
    color: #fff;
    font-variant-numeric: tabular-nums;
  }
  .playlist {
    margin-top: 2vh;
    font-size: 1.5em;
  }
</style>
