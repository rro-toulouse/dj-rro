<!--
  Le bilan d'une Partie : le score en géant, le nombre de jugements par type et la meilleure série.
  Commun à l'écran de fin et aux pages du récapitulatif d'une Playlist.
-->
<script lang="ts">
  import { langue, t } from "../../i18n/i18n.svelte";
  import { nombre } from "../../i18n/traduire";
  import type { VueBilan } from "../hud";

  const { titre, vue }: { titre: string; vue: VueBilan } = $props();
  const n = (x: number) => nombre(langue(), x);
</script>

<h2 data-testid="fin-titre">{titre}</h2>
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

<style>
  h2 {
    overflow: hidden;
    font-size: 5vh;
    line-height: 1.1;
    font-weight: 500;
    color: var(--texte);
    text-overflow: ellipsis;
    white-space: nowrap;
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
</style>
