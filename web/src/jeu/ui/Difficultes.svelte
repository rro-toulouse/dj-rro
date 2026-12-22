<!--
  Le choix de la Difficulté, avec le meilleur score de chacune : la Bibliothèque et les Playlists.
  Le Crossfader passe de l'une à l'autre (gestes.ts).
-->
<script lang="ts">
  import { langue } from "../../i18n/i18n.svelte";
  import { nombre } from "../../i18n/traduire";

  interface Props {
    difficultes: readonly { code: number; nom: string; score: number | null }[];
    choisie: number | null;
    choisir: (code: number) => void;
    occupe: boolean;
    label: string;
    id: string;
    /** Le préfixe des `data-testid` des scores. */
    score: string;
  }

  const { difficultes, choisie, choisir, occupe, label, id, score }: Props = $props();
</script>

<div class="difficultes" role="radiogroup" aria-label={label} data-testid={id}>
  {#each difficultes as d (d.code)}
    <button type="button" role="radio" aria-checked={d.code === choisie} disabled={occupe} onclick={() => choisir(d.code)}>
      {d.nom}
      <b data-testid="{score}-{d.nom.toLowerCase()}">{d.score === null ? "–" : nombre(langue(), d.score)}</b>
    </button>
  {/each}
</div>

<style>
  .difficultes {
    display: flex;
    gap: 1.5em;
  }
  button {
    border-bottom-width: 4px;
  }
  button[aria-checked="false"] {
    color: var(--retrait);
  }
  button[aria-checked="true"] {
    border-color: #fff;
    color: #fff;
  }
  b {
    display: block;
    font-size: 1.35em;
    font-weight: 800;
    line-height: 1.1;
    font-variant-numeric: tabular-nums;
  }
</style>
