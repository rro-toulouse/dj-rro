<!--
  L'écran titre (ADR 0021) : une touche ou un clic, que le navigateur exige avant tout son, ouvre la
  Bibliothèque. Une platine seule ne suffit pas : le navigateur ne la compte pas comme un geste.
-->
<script lang="ts">
  import { t } from "../../i18n/i18n.svelte";
  import logo from "./logo-clair.svg";

  const { entrer }: { entrer: () => void } = $props();
</script>

<main class="ecran" data-ecran data-testid="ecran-titre">
  <button type="button" onclick={entrer}>
    <img src={logo} alt={t("bibliotheque.titre")} />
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
  /* Le logo est 2,3 fois plus large que haut : en vh pour un écran large, en vw pour un étroit. */
  img {
    display: block;
    width: min(80vw, 130vh);
  }
</style>
