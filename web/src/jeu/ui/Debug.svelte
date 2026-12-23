<!--
  L'overlay de debug (PRD M14, ticket 4) : temps de frame (p50, p99, frames au-delà de 16,7 ms) et
  Engine Events jetés (PRD M13), étapes de qualité lâchées (ADR 0022), et les mesures de l'Input Device actif : l'âge des échantillons et la
  cadence de la platine Xbox 360 (PRD M15, ticket 1).
-->
<script lang="ts">
  import type { VueDebug } from "../vue";

  const { vue }: { vue: VueDebug } = $props();
</script>

<pre class="debug" data-testid="debug">frame p50 {vue.p50} ms · p99 {vue.p99} ms
&gt; 16,7 ms : {vue.auDela}
Engine Events jetés : {vue.jetes}
Qualité lâchée : {vue.baisses}{#if vue.appareil}
{vue.appareil}{/if}</pre>

<style>
  .debug {
    position: fixed;
    left: 0.5rem;
    bottom: 0.5rem;
    margin: 0;
    padding: 0.25rem 0.5rem;
    font: 12px monospace;
    background: rgb(0 0 0 / 0.6);
    pointer-events: none;
  }
</style>
