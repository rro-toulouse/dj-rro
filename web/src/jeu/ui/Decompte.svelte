<!--
  Le décompte d'une Partie de Playlist : 3, 2, 1 au centre de l'écran, jusqu'à la première Note
  (decompte.ts). Chaque chiffre arrive grand et se pose.
-->
<script lang="ts">
  const { chiffre }: { chiffre: number } = $props();
</script>

<div class="signal decompte" data-testid="decompte">
  {#key chiffre}<strong>{chiffre}</strong>{/key}
</div>

<style>
  .decompte {
    position: fixed;
    inset: 0;
    display: grid;
    place-items: center;
    pointer-events: none;
  }
  strong {
    font-size: 44vh;
    font-weight: 800;
    line-height: 1;
    color: #fff;
    text-shadow: 0 0 2vh var(--fond), 0 0 2vh var(--fond);
    animation: pose 0.25s cubic-bezier(0.2, 0.9, 0.2, 1);
  }
  @keyframes pose {
    from {
      transform: scale(1.4);
      opacity: 0;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    strong {
      animation: none;
    }
  }
</style>
