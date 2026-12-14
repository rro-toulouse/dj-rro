<!--
  L'écran de fin (PRD M14, ticket 4) : « Mix terminé », le score, le nombre de jugements par type
  et le meilleur streak, puis le retour au menu. Dans une Playlist (PRD M17, ticket 7), c'est l'écran
  intermédiaire : le rang de la Partie et le cumul, avec « Suivant » et « Abandonner » ; après la
  dernière Partie, le total et le retour aux Playlists. Textes du catalogue `partie`, nombres écrits
  dans la langue du joueur (PRD M18).
-->
<script lang="ts">
  import { langue, t } from "../../i18n/i18n.svelte";
  import { nombre } from "../../i18n/traduire";
  import type { VueEnchainement } from "../enchainement";
  import type { VueBilan } from "../hud";

  interface Props {
    vue: VueBilan;
    playlist: VueEnchainement | null;
    menu: () => void;
    suivant: () => void;
  }

  const { vue, playlist, menu, suivant }: Props = $props();
  const n = (x: number) => nombre(langue(), x);
</script>

<div class="fin" data-testid="fin">
  <h2>{t("partie.fin.titre")}</h2>
  <p class="score" data-testid="fin-score">{n(vue.score)}</p>
  <dl>
    {#each vue.jugements as j (j.id)}
      <dt>{t(j.cle)}</dt>
      <dd data-testid={`fin-${j.id}`}>{n(j.nombre)}</dd>
    {/each}
    <dt>{t("partie.fin.meilleurStreak")}</dt>
    <dd data-testid="fin-streak">{n(vue.meilleurStreak)}</dd>
  </dl>
  {#if playlist}
    <p class="playlist">
      {playlist.nom} · {t("partie.fin.partie")} <span data-testid="playlist-rang">{playlist.rang}</span> ·
      {t(playlist.termine ? "partie.fin.total" : "partie.fin.cumul")}
      <strong data-testid="playlist-cumul">{n(playlist.cumul)}</strong>
    </p>
    {#if playlist.suivant}
      <button type="button" onclick={suivant}>{t("partie.fin.suivant")}</button>
      <button type="button" onclick={menu}>{t("partie.fin.abandonner")}</button>
    {:else}
      <button type="button" onclick={menu}>{t("partie.fin.playlists")}</button>
    {/if}
  {:else}
    <button type="button" onclick={menu}>{t("partie.fin.menu")}</button>
  {/if}
</div>

<style>
  .fin {
    position: fixed;
    inset: 0;
    display: flex;
    flex-direction: column;
    justify-content: center;
    align-items: center;
    background: rgb(0 0 0 / 0.8);
  }
  h2 {
    font-size: 48px;
    margin: 0;
  }
  .score {
    font-size: 64px;
    margin: 0.5rem 0;
  }
  dl {
    display: grid;
    grid-template-columns: auto auto;
    gap: 0.25rem 1.5rem;
    margin: 0 0 1.5rem;
  }
  dt {
    text-align: right;
    opacity: 0.8;
  }
  dd {
    margin: 0;
  }
  .playlist {
    font-size: 24px;
    margin: 0 0 1rem;
  }
  button {
    margin-top: 0.5rem;
    font: inherit;
    width: 240px;
    padding: 0.5rem;
  }
</style>
