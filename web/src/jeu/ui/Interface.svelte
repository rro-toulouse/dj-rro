<!--
  L'interface du jeu en DOM au-dessus du canvas (PRD M14, ticket 4) : la Bibliothèque (PRD M16, ticket 5), les Playlists (PRD M17, ticket 7), les réglages (PRD
  M16, ticket 4), le HUD, la pause, l'écran de fin et l'overlay de debug. Fine couche : la page lui passe une vue toute prête par
  `afficher`, et reçoit ses actions.
-->
<script lang="ts">
  import { texteAvis } from "../avis";
  import type { ActionsJeu, VueJeu } from "../vue";
  import type { Geste } from "../navigation";
  import "./signal.css";
  import Debug from "./Debug.svelte";
  import Decompte from "./Decompte.svelte";
  import Fin from "./Fin.svelte";
  import Hud from "./Hud.svelte";
  import Bibliotheque from "./Bibliotheque.svelte";
  import Pause from "./Pause.svelte";
  import Playlists from "./Playlists.svelte";
  import Recapitulatif from "./Recapitulatif.svelte";
  import Reglages from "./Reglages.svelte";
  import Titre from "./Titre.svelte";
  import Transition from "./Transition.svelte";
  import { appliquerGeste } from "./gestes";
  import Verification from "./Verification.svelte";
  import MixJson from "./MixJson.svelte";
  import Attente from "./Attente.svelte";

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

  let racine: HTMLElement;

  /** Un geste de la platine ou du clavier, pour l'écran affiché. */
  export function geste(g: Geste): void {
    appliquerGeste(racine, g);
  }
</script>

<!-- Le HUD vient avant : le voile de la pause est peint par-dessus. -->
{#if vue.ecran === "partie"}
  <Hud vue={vue.hud} pause={vue.pause} total={vue.enchainement && vue.enchainement.cumul + vue.hud.score} />
  {#if vue.decompte !== null && !vue.pause}
    <Decompte chiffre={vue.decompte} />
  {/if}
{/if}
<div class="signal" bind:this={racine}>
  {#if vue.ecran === "titre"}
    <Titre entrer={actions.entrer} />
  {:else if vue.ecran === "reglages" && vue.reglages}
    <Reglages vue={vue.reglages} {actions} />
  {:else if vue.ecran === "playlists" || (vue.ecran === "chargement" && vue.enchainement)}
    <Playlists vue={vue.playlists} {actions} chargement={vue.ecran === "chargement" || vue.lancementPlaylist} />
  {:else if vue.ecran === "menu" || vue.ecran === "chargement"}
    <Bibliotheque vue={vue.bibliotheque} morceau={vue.morceau} {actions} chargement={vue.ecran === "chargement"} />
    {#if vue.verification}
      <Verification vue={vue.verification} {actions} />
    {/if}
    {#if vue.mixJson}
      <MixJson vue={vue.mixJson} {actions} />
    {/if}
    {#if vue.attente !== null}
      <Attente nom={vue.attente} />
    {/if}
  {:else if vue.ecran === "fin"}
    {#if vue.enchainement?.recapitulatif}
      <Recapitulatif vue={vue.enchainement} recapitulatif={vue.enchainement.recapitulatif} tourner={actions.tournerPage} playlists={actions.quitter} />
    {:else}
      <Fin vue={vue.bilan} menu={actions.quitter} />
    {/if}
  {:else if vue.ecran === "transition" && vue.enchainement}
    <Transition vue={vue.enchainement} />
  {:else if vue.pause}
    <Pause {actions} />
  {/if}
</div>
{#if vue.debug}
  <Debug vue={vue.debug} />
{/if}
<div class="signal messages">
  {#if vue.avis.length > 0}
    <p class="avis" role="status" data-testid="avis">{vue.avis.map(texteAvis).join("\n")}</p>
  {/if}
  {#if vue.erreur}
    <p class="erreur" role="alert">{vue.erreur}</p>
  {/if}
</div>

<style>
  .messages {
    position: fixed;
    z-index: 2;
    left: var(--bord);
    right: var(--bord);
    bottom: 0.6vh;
    font-size: clamp(15px, 2.2vh, 28px);
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 0.4em;
    pointer-events: none;
    white-space: pre-wrap;
  }
  .messages p {
    padding: 0.15em 0.8em;
    background: rgb(5 5 9 / 92%);
    border-left: 4px solid #fff;
  }
  .messages .erreur {
    border-color: var(--danger);
    color: var(--danger);
    pointer-events: auto;
  }
</style>
