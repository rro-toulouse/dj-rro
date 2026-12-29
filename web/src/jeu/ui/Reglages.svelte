<!--
  L'écran des réglages (PRD M16, ticket 4), en style Signal (ADR 0021) : cinq mots géants à gauche, et à droite la seule section du
  mot courant. Son : volume et latence ; Image : netteté du Highway (ADR 0022) ; Commandes : la liste des Input Devices, puis la fiche de l'un (Appareils.svelte) ;
  Langue (PRD M18) ; Sauvegarde : export et import (ticket 6), espace occupé et état de la persistance. La version est en pied d'écran.
  Fine couche : la vue vient d'EcranReglages.
-->
<script lang="ts">
  import { onMount, tick } from "svelte";
  import { ECHANTILLONS, type Nettete } from "../../art/nettete";
  import { t } from "../../i18n/i18n.svelte";
  import { LANGUES, langueResolue } from "../../i18n/langues";
  import { tm } from "../../i18n/message";
  import type { VueReglages } from "../ecran-reglages";
  import type { Geste } from "../navigation";
  import type { ActionsJeu } from "../vue";
  import Appareils from "./Appareils.svelte";
  import CalibrationPlatine from "./CalibrationPlatine.svelte";
  import { defilerDans, focaliser } from "./gestes";

  const { vue, actions }: { vue: VueReglages; actions: ActionsJeu } = $props();
  let fichier: HTMLInputElement | undefined = $state();
  let contenu: HTMLElement | undefined = $state();
  let ruban: HTMLElement | undefined = $state();

  const SECTIONS = [
    { id: "son", cle: "reglages.son.titre" },
    { id: "image", cle: "reglages.image.titre" },
    { id: "commandes", cle: "reglages.commandes.titre" },
    { id: "langue", cle: "langue.titre" },
    { id: "sauvegarde", cle: "reglages.sauvegarde.titre" },
  ] as const;
  /** Les niveaux de netteté, du plus lissé au moins lissé. */
  const NIVEAUX = (Object.keys(ECHANTILLONS) as Nettete[]).reverse();
  type Section = (typeof SECTIONS)[number]["id"];
  let courante = $state<Section>("son");
  /** La clé de la fiche ouverte dans « Commandes » ; `null` : la liste des appareils. */
  let cleFiche = $state<string | null>(null);
  const fiche = $derived((courante === "commandes" && vue.appareils?.find((f) => f.cle === cleFiche)) || null);

  /** Le dernier élément de la section à avoir eu le focus ; `null` : le joueur est sur les mots. Il
   * reste quand le focus se perd (capture d'une touche, bouton désactivé) : Retour revient au mot. */
  let dernier: HTMLElement | null = null;

  function montrer(id: Section): void {
    dernier = null;
    cleFiche = null;
    if (id !== courante) {
      courante = id;
      if (contenu) contenu.scrollTop = 0;
    }
  }

  function focaliserMot(rang: number): void {
    ruban?.querySelectorAll<HTMLElement>("button")[rang]?.focus();
  }

  onMount(() => focaliserMot(0));

  async function ouvrirFiche(cle: string): Promise<void> {
    cleFiche = cle;
    await tick();
    if (contenu) {
      contenu.scrollTop = 0;
      defilerDans(contenu, null, 0);
    }
  }

  /** Revient à la liste, sur la ligne de la fiche qu'on quitte. */
  async function fermerFiche(): Promise<void> {
    const cle = cleFiche;
    cleFiche = null;
    await tick();
    contenu?.querySelector<HTMLElement>(`[data-appareil="${CSS.escape(cle ?? "")}"]`)?.focus();
  }

  /** Sur les mots, défiler change de section et Valider y entre ; dans la section, défiler y reste et
   * Retour revient au mot. Une fiche ouverte s'intercale : Retour en revient à la liste. Le reste (Retour sur les mots ferme l'écran, régler) est commun. */
  function geste(e: CustomEvent<Geste>): void {
    const g = e.detail;
    const rang = SECTIONS.findIndex((s) => s.id === courante);
    if (g.type === "defiler") {
      e.preventDefault();
      if (dernier && contenu) {
        defilerDans(contenu, dernier, g.pas);
      } else {
        focaliserMot(Math.max(0, Math.min(SECTIONS.length - 1, rang + g.pas)));
      }
    } else if (g.type === "retour" && fiche) {
      e.preventDefault();
      void fermerFiche();
    } else if (g.type === "retour" && dernier) {
      e.preventDefault();
      focaliserMot(rang);
    } else if (g.type === "valider" && !dernier && contenu && !document.activeElement?.closest(".commandes")) {
      e.preventDefault();
      defilerDans(contenu, null, 0);
    }
  }

  /** Une question posée dans la section prend le focus, sauf si le joueur ne fait que parcourir les mots. */
  function focaliserSiDedans(element: HTMLElement): void {
    if (dernier) focaliser(element);
  }

  // La calibration remplace le menu : elle s'ouvre en haut, et rend le focus au bouton qui l'a ouverte.
  const enCalibration = $derived(vue.calibration !== null);
  let calibrait = false;
  $effect(() => {
    if (enCalibration) {
      if (contenu) contenu.scrollTop = 0;
    } else if (calibrait) {
      void tick().then(() => contenu?.querySelector<HTMLElement>("[data-calibrer]")?.focus());
    }
    calibrait = enCalibration;
  });
</script>

<main class="ecran formulaire" data-ecran ongeste={geste}>
  <h1 class="visuellement-cache">{t("reglages.titre")}</h1>
  {#if !vue.calibration}
    <nav class="ruban mots" data-testid="sections" bind:this={ruban}>
      {#each SECTIONS as s (s.id)}
        <button
          type="button"
          tabindex={s.id === courante ? 0 : -1}
          class:courante={s.id === courante}
          aria-current={s.id === courante}
          onfocus={() => montrer(s.id)}
          onclick={() => montrer(s.id)}>{t(s.cle)}</button
        >
      {/each}
    </nav>
  {/if}
  <div
    class="contenu"
    class:seul={vue.calibration}
    data-testid="reglages"
    bind:this={contenu}
    onfocusin={(e) => (dernier = e.target as HTMLElement)}
  >
  {#if vue.calibration}
    <CalibrationPlatine vue={vue.calibration} {actions} />
  {:else if courante === "son"}
    <section aria-label={t("reglages.son.titre")}>
      <label>
        {t("reglages.son.volume")} <output data-testid="volume-valeur">{t("reglages.son.pourcent", { n: vue.volume })}</output>
        <input
          type="range"
          min="0"
          max="100"
          step="1"
          value={vue.volume}
          style:--part="{vue.volume}%"
          data-testid="volume"
          oninput={(e) => actions.changerVolume(Number(e.currentTarget.value))}
        />
      </label>
      <h4>{t("reglages.latence.titre")}</h4>
      <p data-testid="reglages-offsets">{tm(vue.offsets)}</p>
      <a href="calibration.html">{t("reglages.latence.calibrer")}</a>
    </section>
  {:else if courante === "image"}
    <section aria-label={t("reglages.image.titre")}>
      <label>
        {t("reglages.image.nettete")}
        <select value={vue.nettete.choix} data-testid="nettete" onchange={(e) => actions.choisirNettete(e.currentTarget.value)}>
          <option value="auto">{t("reglages.image.auto", { niveau: t(`reglages.image.${vue.nettete.auto}`) })}</option>
          {#each NIVEAUX as n (n)}
            <option value={n}>{t(`reglages.image.${n}`)}</option>
          {/each}
        </select>
      </label>
      <p>{t("reglages.image.prochaine")}</p>
      <p>{t("reglages.image.saccade")}</p>
    </section>
  {:else if courante === "commandes"}
    <section aria-label={t("reglages.commandes.titre")}>
      {#if vue.appareils}
        <Appareils fiches={vue.appareils} {fiche} touches={vue.touches} {actions} ouvrir={ouvrirFiche} />
      {/if}
    </section>
  {:else if courante === "langue"}
    <section aria-label={t("langue.titre")}>
      <select
        value={vue.langue}
        aria-label={t("langue.titre")}
        data-testid="langue"
        onchange={(e) => actions.choisirLangue(e.currentTarget.value)}
      >
        <option value="auto">
          {t("langue.auto", { langue: t(`langue.${langueResolue("auto", navigator.languages)}`) })}
        </option>
        {#each LANGUES as l (l)}
          <option value={l}>{t(`langue.${l}`)}</option>
        {/each}
      </select>
    </section>
  {:else}
    <section aria-label={t("reglages.sauvegarde.titre")} data-testid="sauvegarde">
      {#if vue.sauvegarde}
        {@const s = vue.sauvegarde}
        <label>
          <input
            type="checkbox"
            checked={s.avecMixes}
            data-testid="export-mixes"
            onchange={(e) => actions.basculerMixesExport(e.currentTarget.checked)}
          />
          {t("reglages.sauvegarde.avecMixes")}
        </label>
        <div class="rangee">
          <button type="button" disabled={s.etape !== "repos"} onclick={actions.exporterSauvegarde}>{t("reglages.sauvegarde.exporter")}</button>
          <button type="button" disabled={s.etape === "occupe"} onclick={() => fichier?.click()}>{t("reglages.sauvegarde.importer")}</button>
        </div>
        <input
          bind:this={fichier}
          type="file"
          accept=".zip,application/zip"
          hidden
          data-testid="import-sauvegarde"
          onchange={(e) => {
            const zip = e.currentTarget.files?.[0];
            e.currentTarget.value = "";
            if (zip) actions.sauvegardeChoisie(zip);
          }}
        />
        {#if s.message}
          <p role="status" data-testid="sauvegarde-message">{[tm(s.message), ...s.details].join("\n")}</p>
        {/if}
        {#if s.erreur}
          <p class="alerte" role="alert" data-testid="sauvegarde-erreur">{s.erreur}</p>
        {/if}
        {#if s.etape === "choix"}
          <div class="rangee">
            <button type="button" use:focaliserSiDedans onclick={actions.fusionnerSauvegarde}>{t("reglages.sauvegarde.fusionner")}</button>
            <button type="button" onclick={actions.remplacerSauvegarde}>{t("reglages.sauvegarde.remplacer")}</button>
            <button type="button" onclick={actions.annulerImportSauvegarde}>{t("reglages.sauvegarde.annuler")}</button>
          </div>
        {:else if s.etape === "confirmation"}
          <div class="rangee">
            <button type="button" class="danger" onclick={actions.confirmerRemplacement}>{t("reglages.sauvegarde.confirmer")}</button>
            <button type="button" onclick={actions.annulerImportSauvegarde}>{t("reglages.sauvegarde.annuler")}</button>
          </div>
        {/if}
      {/if}
      <p class="espace" data-testid="espace">{tm(vue.espace)}</p>
      {#if vue.alerte}
        <p class="alerte" role="status" data-testid="persistance">{tm(vue.alerte)}</p>
      {/if}
    </section>
  {/if}
  </div>
  {#if !vue.calibration}
    <nav class="commandes">
      <button type="button" data-bouton="rouge" data-retour onfocus={() => (dernier = null)} onclick={() => (fiche ? void fermerFiche() : actions.fermerReglages())}
        >{t("reglages.retour")}</button
      >
      <span class="version">{t("reglages.version.titre")} <span data-testid="version">{vue.version}</span></span>
    </nav>
  {/if}
</main>

<style>
  .formulaire {
    --pied: 9.5vh;
  }
  .ruban {
    position: absolute;
    left: var(--bord);
    top: 5vh;
    --mot: 9.4vh;
  }
  .ruban .courante {
    color: #fff;
  }
  .contenu {
    position: absolute;
    left: calc(var(--bord) + min(40vw, 82vh));
    right: var(--bord);
    top: 0;
    bottom: 16vh;
    box-sizing: border-box;
    padding: 6vh 1em 4vh 0;
    overflow-y: auto;
    scrollbar-color: var(--filet) transparent;
  }
  .contenu.seul {
    left: var(--bord);
  }
  .version {
    margin-left: auto;
    font-size: 0.7em;
    align-self: center;
    color: var(--retrait);
  }
  .espace {
    margin-top: 0.8em;
    color: var(--retrait);
  }
  h4 {
    margin-top: 0.8em;
    font-weight: 800;
  }
  p {
    margin: 0.2em 0;
    overflow-wrap: anywhere;
  }
  :is(a, .rangee button):not(:focus) {
    border-color: var(--retrait);
  }
  label {
    display: flex;
    flex-wrap: wrap;
    gap: 0.6em;
    align-items: baseline;
  }
  label input[type="checkbox"] {
    align-self: center;
  }
  input[type="range"] {
    flex: 1 1 100%;
    margin: 0.4em 0;
  }
  select {
    flex: 1;
    max-width: 100%;
  }
  .rangee {
    margin: 0.5em 0;
  }
  .danger {
    color: var(--danger);
  }
  p[role="status"] {
    white-space: pre-line;
  }
</style>
