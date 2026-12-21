<!--
  L'interface du jeu en DOM au-dessus du canvas (PRD M14, ticket 4) : la Bibliothèque (PRD M16, ticket 5), les Playlists (PRD M17, ticket 7), les réglages (PRD
  M16, ticket 4), le HUD, la pause, l'écran de fin et l'overlay de debug. Fine couche : la page lui passe une vue toute prête par
  `afficher`, et reçoit ses actions.
-->
<script lang="ts">
  import { texteAvis } from "../avis";
  import type { ActionsJeu, VueJeu } from "../vue";
  import Debug from "./Debug.svelte";
  import Fin from "./Fin.svelte";
  import Hud from "./Hud.svelte";
  import Bibliotheque from "./Bibliotheque.svelte";
  import Pause from "./Pause.svelte";
  import Playlists from "./Playlists.svelte";
  import Reglages from "./Reglages.svelte";
  import Verification from "./Verification.svelte";

  interface Props {
    initiale: VueJeu;
    actions: ActionsJeu;
  }

  const { initiale, actions }: Props = $props();

  // La prop ne sert qu'au départ : la page passe ensuite par `afficher`.
  // svelte-ignore state_referenced_locally
  let vue = $state(initiale);

  export function afficher(nouvelle: VueJeu): void {
    vue = nouvelle;
  }
</script>

{#if vue.ecran === "reglages" && vue.reglages}
  <Reglages vue={vue.reglages} {actions} />
{:else if vue.ecran === "playlists" || (vue.ecran === "chargement" && vue.enchainement)}
  <Playlists vue={vue.playlists} {actions} chargement={vue.ecran === "chargement" || vue.lancementPlaylist} />
{:else if vue.ecran === "menu" || vue.ecran === "chargement"}
  <Bibliotheque vue={vue.bibliotheque} morceau={vue.morceau} {actions} chargement={vue.ecran === "chargement"} />
  {#if vue.verification}
    <Verification vue={vue.verification} {actions} />
  {/if}
{:else}
  <Hud vue={vue.hud} />
  {#if vue.ecran === "partie" && vue.pause}
    <Pause {actions} />
  {/if}
  {#if vue.ecran === "fin"}
    <Fin vue={vue.bilan} playlist={vue.enchainement} menu={actions.quitter} suivant={actions.suivant} />
  {/if}
{/if}
{#if vue.debug}
  <Debug vue={vue.debug} />
{/if}
{#if vue.avis.length > 0}
  <p class="avis" role="status" data-testid="avis">{vue.avis.map(texteAvis).join("\n")}</p>
{/if}
{#if vue.erreur}
  <p class="erreur" role="alert">{vue.erreur}</p>
{/if}

<style>
  .avis {
    position: fixed;
    z-index: 1;
    width: fit-content;
    max-width: calc(100vw - 2rem);
    padding: 0.25rem 0.75rem;
    box-sizing: border-box;
    border-radius: 4px;
    background: rgb(5 5 9 / 85%);
    pointer-events: none;
    inset: auto 1rem 3rem;
    margin: 0 auto;
    color: #3cf;
    white-space: pre-wrap;
    text-align: center;
  }
  .erreur {
    position: fixed;
    z-index: 1;
    width: fit-content;
    max-width: calc(100vw - 2rem);
    padding: 0.25rem 0.75rem;
    box-sizing: border-box;
    border-radius: 4px;
    background: rgb(5 5 9 / 85%);
    inset: auto 1rem 1rem;
    margin: 0 auto;
    color: #ff6b6b;
    white-space: pre-wrap;
    text-align: center;
  }
</style>
