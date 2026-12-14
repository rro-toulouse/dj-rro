<!--
  L'écran des réglages (PRD M16, ticket 4) : offsets (avec le lien vers la calibration), Input Device
  actif (« Platines », PRD M15, ticket 0, la déclaration des platines Xbox 360, ticket 1, et la calibration, ticket 4), clavier,
  volume, langue (PRD M18), espace occupé, état de la persistance, et export et import de la sauvegarde (ticket 6). Fine couche : la vue vient d'EcranReglages.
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
</script>

<main class="reglages" data-testid="reglages">
  <h2>{t("reglages.titre")}</h2>

  {#if vue.calibration}
    <CalibrationPlatine vue={vue.calibration} {actions} />
  {:else}
    <section>
      <h3>{t("reglages.latence.titre")}</h3>
      <p data-testid="reglages-offsets">{tm(vue.offsets)}</p>
      <a href="calibration.html">{t("reglages.latence.calibrer")}</a>
    </section>

    {#if vue.platines}
      {@const p = vue.platines}
      <section data-testid="platines">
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

    <section>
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

    <section>
      <h3>{t("reglages.son.titre")}</h3>
      <label>
        {t("reglages.son.volume")} <output data-testid="volume-valeur">{t("reglages.son.pourcent", { n: vue.volume })}</output>
        <input
          type="range"
          min="0"
          max="100"
          step="1"
          value={vue.volume}
          data-testid="volume"
          oninput={(e) => actions.changerVolume(Number(e.currentTarget.value))}
        />
      </label>
    </section>

    <section data-testid="section-langue">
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

    <section>
      <h3>{t("reglages.stockage.titre")}</h3>
      <p data-testid="espace">{tm(vue.espace)}</p>
      {#if vue.alerte}
        <p class="alerte" role="status" data-testid="persistance">{tm(vue.alerte)}</p>
      {/if}
    </section>

    {#if vue.sauvegarde}
      {@const s = vue.sauvegarde}
      <section data-testid="sauvegarde">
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
        <div class="boutons">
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
          <div class="boutons">
            <!-- svelte-ignore a11y_autofocus -->
            <button type="button" autofocus onclick={actions.fusionnerSauvegarde}>{t("reglages.sauvegarde.fusionner")}</button>
            <button type="button" onclick={actions.remplacerSauvegarde}>{t("reglages.sauvegarde.remplacer")}</button>
            <button type="button" onclick={actions.annulerImportSauvegarde}>{t("reglages.sauvegarde.annuler")}</button>
          </div>
        {:else if s.etape === "confirmation"}
          <div class="boutons">
            <button type="button" class="danger" onclick={actions.confirmerRemplacement}>{t("reglages.sauvegarde.confirmer")}</button>
            <button type="button" onclick={actions.annulerImportSauvegarde}>{t("reglages.sauvegarde.annuler")}</button>
          </div>
        {/if}
      </section>
    {/if}

    <button type="button" onclick={actions.fermerReglages}>{t("reglages.retour")}</button>
  {/if}
</main>

<style>
  .manettes {
    list-style: none;
    padding: 0;
  }
  .reglages {
    position: fixed;
    inset: 0;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.75rem;
    padding: 32px 16px 6rem;
    box-sizing: border-box;
    background: #050509;
  }
  h2 {
    font-size: 48px;
    margin: 0;
    color: #3cf;
    text-shadow: 0 0 12px #3cf;
  }
  section,
  .reglages > button {
    width: 480px;
    max-width: 100%;
  }
  h3 {
    margin: 0.5rem 0;
  }
  p {
    margin: 0.25rem 0;
    overflow-wrap: anywhere;
  }
  table {
    width: 100%;
    border-collapse: collapse;
  }
  th {
    text-align: left;
    font-weight: normal;
  }
  td {
    text-align: right;
    padding: 2px 0;
  }
  td button {
    min-width: 8rem;
  }
  .capture {
    outline: 2px solid #3cf;
  }
  .fixe {
    opacity: 0.7;
  }
  label {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
  }
  input[type="range"],
  select {
    flex: 1;
  }
  select {
    font: inherit;
    min-width: 0;
  }
  .manettes label {
    flex-wrap: nowrap;
    align-items: baseline;
  }
  button {
    font: inherit;
    padding: 0.5rem;
  }
  a {
    color: #3cf;
  }
  .alerte {
    color: #fc6;
  }
  .boutons {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    margin: 0.25rem 0;
  }
  .danger {
    outline: 2px solid #f55;
  }
  p[role="status"] {
    white-space: pre-line;
  }
</style>
