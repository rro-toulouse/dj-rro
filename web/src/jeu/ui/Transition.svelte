<!--
  Entre deux Parties d'une Playlist : le Mix suivant en géant, pendant qu'il se charge, avec le score
  du Mix fini et le total. Rien à valider : la Partie part d'elle-même.
-->
<script lang="ts">
  import { langue, t } from "../../i18n/i18n.svelte";
  import { nombre } from "../../i18n/traduire";
  import type { VueEnchainement } from "../enchainement";
  import { corpsDuTitre } from "./titre-geant";

  const { vue }: { vue: VueEnchainement } = $props();
  const n = (x: number) => nombre(langue(), x);
  const titre = $derived(vue.titre || t("playlists.sansTitre"));
</script>

<main class="ecran" data-testid="transition" data-ecran>
  <h2>{t("partie.transition.suivant")} · <span data-testid="playlist-rang">{vue.rang}</span></h2>
  <h1 style:font-size={`${Math.min(22, corpsDuTitre(titre))}vh`} data-testid="transition-titre">{titre}</h1>
  <p class="artiste">{vue.artiste}</p>
  <dl>
    <div>
      <dt>{t("partie.transition.dernier")}</dt>
      <dd data-testid="transition-score">{n(vue.dernier ?? 0)}</dd>
    </div>
    <div>
      <dt>{t("partie.total")}</dt>
      <dd data-testid="playlist-cumul">{n(vue.cumul)}</dd>
    </div>
  </dl>
</main>

<style>
  main {
    box-sizing: border-box;
    padding: 5vh var(--bord) 0;
    text-shadow: 0 0 8px var(--fond), 0 0 8px var(--fond);
  }
  h2 {
    font-size: 5vh;
    line-height: 1.2;
    font-weight: 500;
    color: var(--texte);
  }
  h1 {
    max-width: min(80vw, 150vh);
    line-height: 0.88;
    overflow-wrap: anywhere;
  }
  .artiste {
    margin-top: 1.5vh;
    font-size: 1.5em;
    color: #fff;
  }
  dl {
    position: absolute;
    left: var(--bord);
    bottom: 8vh;
    display: flex;
    gap: 3em;
  }
  dd {
    font-size: 8vh;
    font-weight: 800;
    line-height: 1;
    color: #fff;
    font-variant-numeric: tabular-nums;
  }
</style>
