<!--
  La section « Commandes » des Réglages (ADR 0021, amendement du 2026-12-29) : la liste des Input Devices
  avec leur état, puis la fiche de l'un, aux mêmes lignes pour tous. Quelle fiche est ouverte est
  l'affaire de Reglages.svelte, qui a les gestes ; la vue vient de fiches-appareils.ts.
-->
<script lang="ts">
  import { t } from "../../i18n/i18n.svelte";
  import { tm } from "../../i18n/message";
  import type { VueToucheReglage } from "../ecran-reglages";
  import type { EtatAppareil, FicheAppareil } from "../fiches-appareils";
  import type { ActionsJeu } from "../vue";

  const {
    fiches,
    fiche,
    touches,
    actions,
    ouvrir,
  }: {
    fiches: readonly FicheAppareil[];
    /** La fiche ouverte ; `null` : la liste. */
    fiche: FicheAppareil | null;
    touches: readonly VueToucheReglage[];
    actions: ActionsJeu;
    ouvrir: (cle: string) => void;
  } = $props();

  const choisi = $derived(fiches.find((f) => f.toujours?.coche) ?? null);

  /** « Active » pour une platine, « Actif » pour le clavier ou un contrôleur. */
  function nomEtat(f: FicheAppareil): string {
    const platine = f.calibration !== null || ["xbox", "wii", "ps3"].includes(f.type);
    const ETATS = {
      actif: platine ? "reglages.appareils.etat.active" : "reglages.appareils.etat.actif",
      pret: platine ? "reglages.appareils.etat.prete" : "reglages.appareils.etat.pret",
      eteint: platine ? "reglages.appareils.etat.eteinte" : "reglages.appareils.etat.eteint",
      aConnecter: "reglages.appareils.etat.aConnecter",
      indisponible: "reglages.appareils.etat.indisponible",
    } as const satisfies Record<EtatAppareil, string>;
    return t(ETATS[f.etat]);
  }

  function connecter(f: FicheAppareil): void {
    if (f.type === "wii") actions.choisirPlatineWii();
    else if (f.type === "ps3") actions.choisirPlatinePs3();
  }

  const nomConnexion = (f: FicheAppareil, reconnecter: boolean) =>
    f.type === "wii"
      ? t("reglages.platines.choisirWii")
      : t(reconnecter ? "reglages.platines.reconnecterPs3" : "reglages.platines.choisirPs3");
</script>

{#if fiche === null}
  <ul class="liste" data-testid="appareils">
    {#each fiches as f (f.cle)}
      <li>
        <button type="button" data-appareil={f.cle} data-testid={`appareil-${f.cle}`} onclick={() => ouvrir(f.cle)}>
          <span class="nom {f.etat}">{tm(f.nom)}</span>
          <span class="etat {f.etat}">{nomEtat(f)}</span>
        </button>
      </li>
    {/each}
  </ul>
  <p class="note" data-testid="choix-appareil">
    {choisi ? t("reglages.appareils.choisi", { appareil: tm(choisi.nom) }) : t("reglages.appareils.automatique")}
  </p>
{:else}
  <div data-testid="fiche-appareil">
    <h3>{tm(fiche.nom)}</h3>
    <p class="etat {fiche.etat}" data-testid="etat-appareil">{nomEtat(fiche)}</p>
    {#if fiche.conseil}
      <p role="status" data-testid="conseil-appareil">{tm(fiche.conseil)}</p>
    {/if}
    {#if fiche.toujours}
      {@const { id, coche } = fiche.toujours}
      <label class="toujours">
        <input
          type="checkbox"
          checked={coche}
          data-testid="toujours"
          onchange={(e) => actions.choisirInputDevice(e.currentTarget.checked ? id : "")}
        />
        {t("reglages.appareils.toujours")}
      </label>
    {/if}

    {#if fiche.connexion?.type === "manettes"}
      {#if fiche.connexion.manettes.length > 0}
        <h4>{t("reglages.appareils.manettes")}</h4>
        <ul>
          {#each fiche.connexion.manettes as m (m.index)}
            <li>
              <label>
                <input
                  type="checkbox"
                  checked={m.platine}
                  data-testid={`manette-${m.index}`}
                  onchange={(e) => actions.declarerPlatineXbox(m.index, e.currentTarget.checked)}
                />
                {tm(m.nom)}
              </label>
            </li>
          {/each}
        </ul>
        <p class="note">{t("reglages.appareils.donglePs3")}</p>
      {/if}
    {:else if fiche.connexion}
      <h4>{t("reglages.appareils.connexion")}</h4>
      <button type="button" onclick={() => connecter(fiche)}>{nomConnexion(fiche, fiche.connexion.reconnecter)}</button>
      <p class="note">{t("reglages.appareils.sourisOuClavier")}</p>
    {/if}

    {#if fiche.calibration}
      {@const c = fiche.calibration}
      <h4>{t("reglages.appareils.calibration")}</h4>
      <p data-testid="calibration-gardee">{tm(c.etat)}</p>
      <button type="button" data-calibrer disabled={!c.possible} onclick={() => actions.calibrerPlatine(c.id)}
        >{t(c.faite ? "reglages.appareils.boutonRecalibrer" : "reglages.appareils.boutonCalibrer")}</button
      >
      {#if !c.possible}
        <p class="note">{t("reglages.appareils.calibrationEteinte")}</p>
      {/if}
    {/if}

    {#if fiche.mapping}
      <h4>{t("reglages.clavier.titre")}</h4>
      <table>
        <tbody>
          {#each touches as touche (touche.action)}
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
            <td class="note">{t("reglages.clavier.echap")}</td>
          </tr>
        </tbody>
      </table>
      <button type="button" onclick={actions.toucheParDefaut}>{t("reglages.clavier.parDefaut")}</button>
    {/if}
  </div>
{/if}

<style>
  .liste {
    border-top: 2px solid var(--filet);
  }
  .liste button {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 1em;
    width: 100%;
    padding: 0.35em 0;
    border-bottom: 2px solid var(--filet);
  }
  .nom {
    font-size: 1.5em;
    line-height: 1.15;
    font-weight: 800;
  }
  :is(.nom, .etat):is(.eteint, .aConnecter, .indisponible) {
    color: var(--retrait);
  }
  .liste button:is(:hover, :focus) .nom {
    color: #fff;
  }
  /* L'état se lit aussi sans la couleur : une pastille pleine ou un cercle, et le mot. */
  .etat::before {
    content: "";
    display: inline-block;
    box-sizing: border-box;
    width: 0.62em;
    height: 0.62em;
    margin-right: 0.45em;
    border: 2px solid currentColor;
    border-radius: 50%;
  }
  .etat.actif {
    color: #fff;
  }
  .etat.actif::before {
    background: currentColor;
  }
  h3 {
    font-size: 2em;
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
  .note {
    color: var(--retrait);
  }
  p.note {
    font-size: 0.85em;
  }
  label {
    display: flex;
    gap: 0.6em;
    align-items: baseline;
  }
  label input {
    align-self: center;
  }
  .toujours {
    margin-top: 0.6em;
  }
  div > button:not(:focus) {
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
</style>
