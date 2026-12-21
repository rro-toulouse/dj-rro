<!--
  L'écran des Playlists (PRD M17, ticket 7), en style Signal (ADR 0021) : le nom de la Playlist choisie
  en géant, que l'on renomme sur place ; les autres dans l'index ; ses Mix, à réordonner ou à retirer ;
  la Difficulté parmi celles que tous les Mix possèdent, avec le meilleur total de chacune ; Lancer.
  Fine couche : la vue vient d'EcranPlaylists.
-->
<script lang="ts">
  import { t } from "../../i18n/i18n.svelte";
  import type { VuePlaylists } from "../ecran-playlists";
  import type { ActionsJeu } from "../vue";
  import Difficultes from "./Difficultes.svelte";
  import { focaliser } from "./gestes";
  import { corpsDuTitre } from "./titre-geant";

  interface Props {
    vue: VuePlaylists;
    actions: ActionsJeu;
    chargement: boolean;
  }

  const { vue, actions, chargement }: Props = $props();

  let aAjouter = $state("");
  const choix = $derived(vue.aAjouter.some((m) => m.empreinte === aAjouter) ? aAjouter : (vue.aAjouter[0]?.empreinte ?? ""));
</script>

<main class="ecran formulaire" data-ecran>
  <h1 class:visuellement-cache={vue.choisie}>{t("playlists.titre")}</h1>

  {#if vue.playlists.length === 0}
    <p class="vide">{t("playlists.vide")}</p>
  {/if}

  <div class="index">
    {#if vue.playlists.length > 0}
      <ul>
        {#each vue.playlists as p (p.id)}
          <li data-testid="playlist">
            <button type="button" aria-pressed={p.id === vue.choisie?.id} disabled={chargement} onclick={() => actions.choisirPlaylist(p.id)}>
              <span data-testid="nom">{p.nom}</span>
              <small>{t("playlists.nombre", { n: p.nombre })}</small>
            </button>
          </li>
        {/each}
      </ul>
    {/if}
    <button type="button" data-depart onclick={actions.nouvellePlaylist} disabled={chargement}>{t("playlists.nouvelle")}</button>
  </div>

  {#if vue.choisie}
    {@const choisie = vue.choisie}
    <section>
      <input
        class="nom"
        data-testid="nom-playlist"
        aria-label={t("playlists.nom")}
        value={choisie.nom}
        disabled={chargement}
        style:font-size={`${Math.min(18, corpsDuTitre(choisie.nom), 250 / Math.max(1, choisie.nom.length))}vh`}
        onchange={(e) => actions.renommerPlaylist(e.currentTarget.value)}
      />
      <ol>
        {#each choisie.mix as m (m.place)}
          <li data-testid="mix-playlist" class:absent={m.absent}>
            <span class="titre" data-testid="titre">
              {m.absent ? t("playlists.mixAbsent", { empreinte: m.empreinte.slice(0, 8) }) : m.titre || t("playlists.sansTitre")}
            </span>
            {#if m.absent}
              <small>{t("playlists.absent")}</small>
            {:else if m.aTelecharger}
              <small>{t("playlists.aTelecharger")}</small>
            {/if}
            <span class="outils">
              <button type="button" aria-label={t("playlists.monter")} disabled={chargement || m.place === 0} onclick={() => actions.deplacerMixPlaylist(m.place, -1)}>↑</button>
              <button
                type="button"
                aria-label={t("playlists.descendre")}
                disabled={chargement || m.place === choisie.mix.length - 1}
                onclick={() => actions.deplacerMixPlaylist(m.place, 1)}>↓</button
              >
              <button type="button" disabled={chargement} onclick={() => actions.retirerMixPlaylist(m.place)}>{t("playlists.retirer")}</button>
            </span>
          </li>
        {/each}
      </ol>
      <div class="ajout">
        <select
          data-testid="mix-a-ajouter"
          aria-label={t("playlists.ajouter")}
          value={choix}
          disabled={chargement || vue.aAjouter.length === 0}
          onchange={(e) => (aAjouter = e.currentTarget.value)}
        >
          {#each vue.aAjouter as m (m.empreinte)}
            <option value={m.empreinte}>{m.titre || t("playlists.sansTitre")}</option>
          {/each}
        </select>
        <button type="button" disabled={chargement || choix === ""} onclick={() => actions.ajouterMixPlaylist(choix)}>{t("playlists.ajouter")}</button>
      </div>
    </section>
    <div class="difficultes">
      <Difficultes
        id="difficulte-playlist"
        score="meilleur-total"
        label={t("playlists.difficulte")}
        difficultes={choisie.difficultes.map((d) => ({ ...d, score: d.meilleurTotal }))}
        choisie={vue.difficulte}
        choisir={actions.choisirDifficultePlaylist}
        occupe={chargement}
      />
    </div>
  {/if}

  <nav class="commandes">
    {#if vue.choisie}
      {@const { id } = vue.choisie}
      <button type="button" onclick={actions.lancerPlaylist} disabled={!vue.lancer || chargement}>
        {chargement ? t("playlists.chargement") : t("playlists.lancer")}
      </button>
      <button type="button" disabled={chargement} onclick={() => actions.supprimerPlaylist(id)}>{t("playlists.supprimer")}</button>
    {/if}
    <button type="button" data-bouton="rouge" data-retour onclick={actions.fermerPlaylists} disabled={chargement}>{t("playlists.retour")}</button>
  </nav>

  {#if vue.suppression}
    <div class="panneau" role="alertdialog" aria-labelledby="question-playlist" data-testid="confirmation-playlist">
      <p class="question" id="question-playlist">{t("playlists.suppression.question", { nom: vue.suppression.nom })}</p>
      <div class="mots">
        <button type="button" onclick={actions.confirmerSuppressionPlaylist}>{t("playlists.suppression.confirmer")}</button>
        <button type="button" use:focaliser data-depart data-retour onclick={actions.annulerSuppressionPlaylist}>{t("playlists.suppression.annuler")}</button>
      </div>
    </div>
  {/if}
</main>

<style>
  .formulaire {
    --pied: 9.5vh;
  }
  h1:not(.visuellement-cache) {
    position: absolute;
    left: var(--bord);
    top: 4.5vh;
    font-size: 27vh;
    line-height: 0.88;
  }
  .vide {
    position: absolute;
    left: var(--bord);
    top: 36vh;
    max-width: 100vh;
    font-size: 1.4em;
  }
  section {
    position: absolute;
    left: var(--bord);
    top: 4.5vh;
    width: min(62vw, 122vh);
  }
  .nom {
    width: 100%;
    padding: 0;
    line-height: 1;
    font-weight: 800;
  }
  .nom:not(:focus, :hover) {
    border-color: transparent;
  }
  ol {
    max-height: 32vh;
    margin-top: 2vh;
    overflow-y: auto;
    counter-reset: rang;
  }
  ol li {
    display: flex;
    align-items: baseline;
    gap: 0.8em;
    padding: 0.1em 0;
    border-bottom: 2px solid var(--filet);
    font-size: 1.15em;
    counter-increment: rang;
  }
  ol li::before {
    content: counter(rang);
    width: 1.2em;
    color: var(--retrait);
  }
  .absent .titre {
    color: var(--retrait);
  }
  small {
    font-size: 0.8em;
    color: var(--retrait);
  }
  .outils {
    display: flex;
    gap: 1em;
    margin-left: auto;
  }
  .ajout {
    display: flex;
    gap: 1em;
    margin-top: 1.5vh;
  }
  .ajout select {
    flex: 1;
  }
  .index {
    position: absolute;
    right: var(--bord);
    top: 5vh;
    width: min(26vw, 50vh);
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 1.5vh;
  }
  .index ul {
    max-height: 52vh;
    max-width: 100%;
    overflow-y: auto;
  }
  .index li button {
    width: 100%;
    font-size: 1.25em;
    text-align: right;
    overflow-wrap: anywhere;
  }
  .index [aria-pressed="true"] {
    border-color: #fff;
    color: #fff;
    font-weight: 800;
  }
  .difficultes {
    position: absolute;
    left: var(--bord);
    bottom: 17vh;
  }
</style>
