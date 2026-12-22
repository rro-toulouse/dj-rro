<!--
  L'écran des réglages (PRD M16, ticket 4) : offsets (avec le lien vers la calibration), Input Device
  actif (« Platines », PRD M15, ticket 0, la déclaration des platines Xbox 360, ticket 1, et la calibration, ticket 4), clavier,
  volume, langue (PRD M18), espace occupé, état de la persistance, export et import de la sauvegarde (ticket 6), et version du jeu.
  En style Signal (ADR 0021) : les sections en géant à gauche, leur contenu défile à droite. Fine couche : la vue vient d'EcranReglages.
-->
<script lang="ts">
  import { t } from "../../i18n/i18n.svelte";
  import { LANGUES, langueResolue } from "../../i18n/langues";
  import { tm } from "../../i18n/message";
  import type { VueReglages } from "../ecran-reglages";
  import type { ActionsJeu } from "../vue";
  import CalibrationPlatine from "./CalibrationPlatine.svelte";

  const { vue, actions }: { vue: VueReglages; actions: ActionsJeu } = $props();
  let fichier: HTMLInputElement | undefined = $state();
  let contenu: HTMLElement | undefined = $state();

  const SECTIONS = [
    { id: "latence", cle: "reglages.latence.titre" },
    { id: "platines", cle: "reglages.platines.titre" },
    { id: "clavier", cle: "reglages.clavier.titre" },
    { id: "son", cle: "reglages.son.titre" },
    { id: "langue", cle: "langue.titre" },
    { id: "stockage", cle: "reglages.stockage.titre" },
    { id: "sauvegarde", cle: "reglages.sauvegarde.titre" },
    { id: "version", cle: "reglages.version.titre" },
  ] as const;
  const sections = $derived(SECTIONS.filter((s) => (s.id !== "platines" || vue.platines) && (s.id !== "sauvegarde" || vue.sauvegarde)));
  let courante = $state<string>("latence");

  const section = (id: string) => contenu?.querySelector<HTMLElement>(`[data-section="${id}"]`);

  // La calibration remplace les sections : elle s'ouvre en haut.
  $effect(() => {
    if (vue.calibration && contenu) contenu.scrollTop = 0;
  });

  /** La section courante : la dernière dont le haut a passé le tiers de l'écran. */
  function suivre(): void {
    if (!contenu) return;
    const limite = contenu.getBoundingClientRect().top + contenu.clientHeight / 3;
    const passees = sections.filter((s) => (section(s.id)?.getBoundingClientRect().top ?? Infinity) <= limite);
    courante = passees.at(-1)?.id ?? sections[0].id;
  }
</script>

<main class="ecran formulaire" data-ecran>
  <h1 class="visuellement-cache">{t("reglages.titre")}</h1>
  {#if !vue.calibration}
    <nav class="ruban mots">
      {#each sections as s (s.id)}
        <button type="button" tabindex="-1" class:courante={s.id === courante} onclick={() => section(s.id)?.scrollIntoView({ block: "start" })}>{t(s.cle)}</button>
      {/each}
    </nav>
  {/if}
  <div class="contenu" class:seul={vue.calibration} data-testid="reglages" bind:this={contenu} onscroll={suivre}>

  {#if vue.calibration}
    <CalibrationPlatine vue={vue.calibration} {actions} />
  {:else}
    <section data-section="latence">
      <h3>{t("reglages.latence.titre")}</h3>
      <p data-testid="reglages-offsets">{tm(vue.offsets)}</p>
      <a href="calibration.html" data-depart>{t("reglages.latence.calibrer")}</a>
    </section>

    {#if vue.platines}
      {@const p = vue.platines}
      <section data-section="platines" data-testid="platines">
        <h3>{t("reglages.platines.titre")}</h3>
        <label>
          {t("reglages.platines.appareil")}
          <select
            value={p.choix}
            data-testid="input-device"
            onchange={(e) => actions.choisirInputDevice(e.currentTarget.value)}
          >
            {#each p.options as o (o.valeur)}
              <option value={o.valeur}>{tm(o.nom)}</option>
            {/each}
          </select>
        </label>
        <p data-testid="input-device-actif">{t("reglages.platines.actif", { appareil: tm(p.actif) })}</p>
        <h4>{t("reglages.platines.xbox")}</h4>
        {#if p.manettes.length === 0}
          <p data-testid="manettes-aucune">{t("reglages.platines.aucuneManette")}</p>
        {:else}
          <ul class="manettes">
            {#each p.manettes as m (m.index)}
              <li>
                <label>
                  <input
                    type="checkbox"
                    checked={m.platine}
                    data-testid={`manette-${m.index}`}
                    onchange={(e) => actions.declarerPlatineXbox(m.index, e.currentTarget.checked)}
                  />
                  {t("reglages.platines.estPlatine", { manette: tm(m.nom) })}
                </label>
              </li>
            {/each}
          </ul>
        {/if}
        {#if p.wii !== null}
          <h4>{t("reglages.platines.wii")}</h4>
          <p>
            <button type="button" onclick={actions.choisirPlatineWii}>{t("reglages.platines.choisirWii")}</button>
            <span data-testid="platine-wii">{p.wii.etat ? tm(p.wii.etat) : ""}</span>
          </p>
        {/if}
        <h4>{t("reglages.platines.calibration")}</h4>
        <p data-testid="calibration-xbox">{tm(p.calibrations.xbox)}</p>
        <p data-testid="calibration-wii">{tm(p.calibrations.wii)}</p>
        {#if p.calibrer}
          <button type="button" onclick={actions.calibrerPlatine}>{t("platines.calibrer", { appareil: tm(p.calibrer) })}</button>
        {:else}
          <p>{t("reglages.platines.choisirPourCalibrer")}</p>
        {/if}
        <p>{t("reglages.platines.guide")}</p>
      </section>
    {/if}

    <section data-section="clavier">
      <h3>{t("reglages.clavier.titre")}</h3>
      <table>
        <tbody>
          {#each vue.touches as touche (touche.action)}
            <tr>
              <th scope="row">{tm(touche.nom)}</th>
              <td>
                <button
                  type="button"
                  class:capture={touche.enCapture}
                  data-testid={`touche-${touche.action}`}
                  onclick={(e) => {
                    e.currentTarget.blur();
                    actions.capturerTouche(touche.action);
                  }}>{touche.enCapture ? t("reglages.clavier.capture") : touche.touche}</button
                >
              </td>
            </tr>
          {/each}
          <tr>
            <th scope="row">{t("reglages.clavier.pause")}</th>
            <td class="fixe">{t("reglages.clavier.echap")}</td>
          </tr>
        </tbody>
      </table>
      <button type="button" onclick={actions.toucheParDefaut}>{t("reglages.clavier.parDefaut")}</button>
    </section>

    <section data-section="son">
      <h3>{t("reglages.son.titre")}</h3>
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
    </section>

    <section data-section="langue" data-testid="section-langue">
      <h3>{t("langue.titre")}</h3>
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

    <section data-section="stockage">
      <h3>{t("reglages.stockage.titre")}</h3>
      <p data-testid="espace">{tm(vue.espace)}</p>
      {#if vue.alerte}
        <p class="alerte" role="status" data-testid="persistance">{tm(vue.alerte)}</p>
      {/if}
    </section>

    {#if vue.sauvegarde}
      {@const s = vue.sauvegarde}
      <section data-section="sauvegarde" data-testid="sauvegarde">
        <h3>{t("reglages.sauvegarde.titre")}</h3>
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
            <!-- svelte-ignore a11y_autofocus -->
            <button type="button" autofocus onclick={actions.fusionnerSauvegarde}>{t("reglages.sauvegarde.fusionner")}</button>
            <button type="button" onclick={actions.remplacerSauvegarde}>{t("reglages.sauvegarde.remplacer")}</button>
            <button type="button" onclick={actions.annulerImportSauvegarde}>{t("reglages.sauvegarde.annuler")}</button>
          </div>
        {:else if s.etape === "confirmation"}
          <div class="rangee">
            <button type="button" class="danger" onclick={actions.confirmerRemplacement}>{t("reglages.sauvegarde.confirmer")}</button>
            <button type="button" onclick={actions.annulerImportSauvegarde}>{t("reglages.sauvegarde.annuler")}</button>
          </div>
        {/if}
      </section>
    {/if}

    <section data-section="version">
      <h3>{t("reglages.version.titre")}</h3>
      <p data-testid="version">{vue.version}</p>
    </section>
  {/if}
  </div>
  {#if !vue.calibration}
    <nav class="commandes">
      <button type="button" data-bouton="rouge" data-retour onclick={actions.fermerReglages}>{t("reglages.retour")}</button>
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
    padding: 6vh 1em 45vh 0;
    overflow-y: auto;
    scrollbar-color: var(--filet) transparent;
  }
  .contenu.seul {
    left: var(--bord);
  }
  section {
    padding-bottom: 5vh;
    scroll-margin-top: 6vh;
  }
  h3 {
    margin-bottom: 0.3em;
    font-size: 1.5em;
    line-height: 1.1;
    font-weight: 800;
    color: #fff;
  }
  h4 {
    margin-top: 0.8em;
    font-weight: 800;
  }
  p {
    margin: 0.2em 0;
    overflow-wrap: anywhere;
  }
  :is(a, .rangee button, p button, section > button):not(:focus) {
    border-color: var(--retrait);
  }
  table {
    width: 100%;
    margin-bottom: 0.6em;
    border-collapse: collapse;
  }
  tr {
    border-bottom: 2px solid var(--filet);
  }
  th {
    text-align: left;
    font-weight: 500;
  }
  td {
    text-align: right;
  }
  td button {
    min-width: 6em;
    text-align: right;
    font-weight: 800;
  }
  .capture {
    border-color: #fff;
  }
  .fixe {
    color: var(--retrait);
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
  .manettes label {
    flex-wrap: nowrap;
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
