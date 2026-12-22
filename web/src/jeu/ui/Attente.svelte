<!--
  L'écran d'attente d'un Import ou d'une régénération : plein écran, sans avancement connu ni
  annulation. Un dialogue : il prend les gestes de la platine et du clavier, et n'en fait rien.
  L'animation ne porte que sur `transform`, qui continue quand le fil principal est occupé.
-->
<script lang="ts">
  import { t } from "../../i18n/i18n.svelte";

  const { nom }: { nom: string } = $props();
</script>

<div class="panneau attente" role="dialog" aria-busy="true" aria-labelledby="attente" data-testid="attente">
  <p class="question" id="attente">{t("bibliotheque.attente", { nom })}</p>
  <div class="barre" aria-hidden="true"><div></div></div>
</div>

<style>
  .panneau.attente {
    justify-content: center;
    align-items: center;
    text-align: center;
    background: var(--fond);
  }
  .barre {
    height: 0.5em;
    overflow: hidden;
    background: var(--filet);
  }
  .barre div {
    width: 30%;
    height: 100%;
    background: #fff;
    animation: va 1.2s ease-in-out infinite alternate;
  }
  @keyframes va {
    to {
      transform: translateX(233%);
    }
  }
</style>
