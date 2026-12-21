<!--
  L'écran titre (ADR 0021) : une touche ou un clic, que le navigateur exige avant tout son, ouvre la
  Bibliothèque. Une platine seule ne suffit pas : le navigateur ne la compte pas comme un geste.
-->
<script lang="ts">
  import { t } from "../../i18n/i18n.svelte";

  const { entrer }: { entrer: () => void } = $props();
</script>

<main class="ecran" data-ecran data-testid="ecran-titre">
  <button type="button" onclick={entrer}>
    <span class="nom">{t("bibliotheque.titre")}</span>
    <span>{t("bibliotheque.invite")}</span>
  </button>
</main>

<style>
  button {
    position: absolute;
    inset: 0;
    width: 100%;
    display: grid;
    place-content: center;
    justify-items: center;
    gap: 9vh;
    border: 0;
    font-size: 4.4vh;
  }
  .nom {
    font-size: 50vh;
    line-height: 0.8;
    font-weight: 800;
    color: #fff;
  }
</style>
