<!--
  L'écran des Playlists (PRD M17, ticket 7) : créer, renommer, réordonner, supprimer (confirmé) ; ajouter
  des Mix de la Bibliothèque, un même Mix deux fois s'il le faut ; un Mix importé supprimé reste grisé ;
  la Difficulté parmi celles que tous les Mix possèdent, avec le meilleur total de chacune ; Lancer.
  Fine couche : la vue vient d'EcranPlaylists.
-->
<script lang="ts">
  import { t } from "../../i18n/i18n.svelte";
  import type { VuePlaylists } from "../ecran-playlists";
  import type { ActionsJeu } from "../vue";

  interface Props {
    vue: VuePlaylists;
    actions: ActionsJeu;
    chargement: boolean;
  }

  const { vue, actions, chargement }: Props = $props();

  let aAjouter = $state("");
  const choix = $derived(vue.aAjouter.some((m) => m.empreinte === aAjouter) ? aAjouter : (vue.aAjouter[0]?.empreinte ?? ""));
</script>

<main class="playlists">
  <h1>{t("playlists.titre")}</h1>
  <button type="button" onclick={actions.nouvellePlaylist} disabled={chargement}>{t("playlists.nouvelle")}</button>

  {#if vue.playlists.length === 0}
    <p class="vide">{t("playlists.vide")}</p>
  {:else}
    <ul>
      {#each vue.playlists as p (p.id)}
        <li data-testid="playlist" class:choisi={p.id === vue.choisie?.id}>
          <button type="button" class="choix" aria-pressed={p.id === vue.choisie?.id} disabled={chargement} onclick={() => actions.choisirPlaylist(p.id)}>
            <span class="nom" data-testid="nom">{p.nom}</span>
            <span>{t("playlists.nombre", { n: p.nombre })}</span>
          </button>
        </li>
      {/each}
    </ul>
  {/if}

  {#if vue.choisie}
    {@const choisie = vue.choisie}
    <section class="detail">
      <label>
        {t("playlists.nom")}
        <input
          data-testid="nom-playlist"
          value={choisie.nom}
          disabled={chargement}
          onchange={(e) => actions.renommerPlaylist(e.currentTarget.value)}
        />
      </label>
      <ol>
        {#each choisie.mix as m (m.place)}
          <li data-testid="mix-playlist" class:absent={m.absent}>
            <span class="titre" data-testid="titre">
              {m.absent ? t("playlists.mixAbsent", { empreinte: m.empreinte.slice(0, 8) }) : m.titre || t("playlists.sansTitre")}
            </span>
            {#if m.absent}
              <span class="etat">{t("playlists.absent")}</span>
            {:else if m.aTelecharger}
              <span class="etat">{t("playlists.aTelecharger")}</span>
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
        <select data-testid="mix-a-ajouter" value={choix} disabled={chargement || vue.aAjouter.length === 0} onchange={(e) => (aAjouter = e.currentTarget.value)}>
          {#each vue.aAjouter as m (m.empreinte)}
            <option value={m.empreinte}>{m.titre || t("playlists.sansTitre")}</option>
          {/each}
        </select>
        <button type="button" disabled={chargement || choix === ""} onclick={() => actions.ajouterMixPlaylist(choix)}>{t("playlists.ajouter")}</button>
      </div>

      <label>
        {t("playlists.difficulte")}
        <select
          data-testid="difficulte-playlist"
          value={vue.difficulte ?? ""}
          disabled={choisie.difficultes.length === 0 || chargement}
          onchange={(e) => actions.choisirDifficultePlaylist(Number(e.currentTarget.value))}
        >
          {#each choisie.difficultes as d (d.code)}
            <option value={d.code}>{d.nom}</option>
          {/each}
        </select>
      </label>
      <p class="totaux">
        {#each choisie.difficultes as d (d.code)}
          <span data-testid="meilleur-total-{d.nom.toLowerCase()}">
            {d.meilleurTotal === null
              ? t("playlists.sansMeilleurTotal", { difficulte: d.nom })
              : t("playlists.meilleurTotal", { difficulte: d.nom, total: d.meilleurTotal })}
          </span>
        {/each}
      </p>
      <button type="button" onclick={actions.lancerPlaylist} disabled={!vue.lancer || chargement}>
        {chargement ? t("playlists.chargement") : t("playlists.lancer")}
      </button>
      <button type="button" class="supprimer" disabled={chargement} onclick={() => actions.supprimerPlaylist(choisie.id)}>{t("playlists.supprimer")}</button>
    </section>
  {/if}

  <button type="button" onclick={actions.fermerPlaylists} disabled={chargement}>{t("playlists.retour")}</button>

  {#if vue.suppression}
    <div class="confirmation" role="alertdialog" aria-labelledby="question-playlist" data-testid="confirmation-playlist">
      <p id="question-playlist">{t("playlists.suppression.question", { nom: vue.suppression.nom })}</p>
      <button type="button" onclick={actions.confirmerSuppressionPlaylist}>{t("playlists.suppression.confirmer")}</button>
      <button type="button" onclick={actions.annulerSuppressionPlaylist}>{t("playlists.suppression.annuler")}</button>
    </div>
  {/if}
</main>

<style>
  .playlists {
    position: fixed;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.75rem;
    padding: 48px 0 6rem;
    background: #050509;
    overflow-y: auto;
  }
  h1 {
    font-size: 48px;
    margin: 0 0 1rem;
    color: #3cf;
    text-shadow: 0 0 12px #3cf;
  }
  ul,
  .vide,
  .detail,
  .playlists > button {
    width: 480px;
    max-width: calc(100vw - 32px);
    box-sizing: border-box;
  }
  ul,
  ol {
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  ul {
    list-style: none;
  }
  ol {
    padding-left: 1.5rem;
  }
  li.choisi .choix {
    outline: 2px solid #3cf;
  }
  .choix {
    width: 100%;
    display: flex;
    justify-content: space-between;
  }
  .nom,
  .titre {
    font-weight: bold;
  }
  .detail {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }
  ol li {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }
  ol li.absent {
    opacity: 0.45;
  }
  .etat {
    font-size: 0.8em;
  }
  .outils {
    margin-left: auto;
    display: flex;
    gap: 0.25rem;
  }
  .ajout {
    display: flex;
    gap: 0.5rem;
  }
  .ajout select {
    flex: 1;
  }
  label {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
  }
  .totaux {
    margin: 0;
    display: flex;
    flex-wrap: wrap;
    gap: 0.75rem;
  }
  .vide {
    margin: 0;
    text-align: center;
  }
  button,
  select,
  input {
    font: inherit;
    padding: 0.5rem;
  }
  .confirmation {
    position: fixed;
    inset: 30% auto auto 50%;
    transform: translateX(-50%);
    width: 480px;
    max-width: calc(100vw - 32px);
    box-sizing: border-box;
    padding: 1rem;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    background: #10101a;
    border: 1px solid #ff6b6b;
  }
  .confirmation p {
    margin: 0;
  }
</style>
