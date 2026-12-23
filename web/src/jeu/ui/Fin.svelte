<!--
  L'écran de fin (PRD M14, ticket 4), en style Signal (ADR 0021) : le bilan de la Partie ; derrière,
  les ondes dessinent la montée du score. Une Playlist finit sur son récapitulatif
  (Recapitulatif.svelte). Textes du catalogue `partie`, nombres écrits dans la langue du joueur
  (PRD M18).
-->
<script lang="ts">
  import { t } from "../../i18n/i18n.svelte";
  import type { VueBilan } from "../hud";
  import Bilan from "./Bilan.svelte";
  import { focaliser } from "./gestes";

  const { vue, menu }: { vue: VueBilan; menu: () => void } = $props();
</script>

<main class="ecran" data-testid="fin" data-ecran>
  <Bilan titre={t("partie.fin.titre")} {vue} />
  <nav class="commandes">
    <button type="button" use:focaliser data-depart data-retour data-bouton="vert" onclick={menu}>{t("partie.fin.menu")}</button>
  </nav>
</main>

<style>
  main {
    box-sizing: border-box;
    padding: 5vh var(--bord) 0;
    text-shadow: 0 0 8px var(--fond), 0 0 8px var(--fond);
  }
</style>
