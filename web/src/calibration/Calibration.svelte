<!--
  Écran de calibration de la latence (PRD M14, ticket 5) : fine couche au-dessus d'EcranCalibration.
  Elle affiche sa vue, lui passe le clavier, et fait tourner le métronome (étape audio) ou le flash
  (étape vidéo), relancés à chaque changement de `generation`.
-->
<script lang="ts">
  import { onMount } from "svelte";
  import { t } from "../i18n/i18n.svelte";
  import { tm } from "../i18n/message";
  import { EcranCalibration } from "./ecran";
  import { Flash, Metronome } from "./horloges";
  import type { OffsetsUs } from "./offsets";

  interface Props {
    /** Offsets de départ : ceux des réglages. */
    initial: OffsetsUs;
    /** Reçoit les offsets mesurés, à la fin de l'étape vidéo. */
    appliquer: (offsets: OffsetsUs) => void;
    /** Échap ou le bouton Retour. */
    retour: () => void;
  }

  const { initial, appliquer, retour }: Props = $props();

  /** Durée d'affichage du flash, en secondes. */
  const DUREE_FLASH = 0.08;
  const TOUCHES = new Set(["Space", "Enter", "NumpadEnter", "KeyR", "Escape"]);

  // Les props ne sont lues qu'une fois : l'écran garde ensuite ses propres offsets.
  // svelte-ignore state_referenced_locally
  const ecran = new EcranCalibration({ initial, appliquer: (o) => appliquer(o) });
  let vue = $state(ecran.vue());
  let flashAllume = $state(false);

  let contexte: AudioContext | null = null;
  let metronome: Metronome | null = null;
  let flash: Flash | null = null;
  let generation = ecran.generation;

  /** Relit la vue ; relance le métronome ou le flash si l'étape a changé ou repart. */
  function rafraichir(): void {
    vue = ecran.vue();
    if (ecran.generation !== generation) {
      generation = ecran.generation;
      relancer();
    }
  }

  function relancer(): void {
    metronome?.arreter();
    flash = null;
    flashAllume = false;
    if (ecran.etape === "audio") {
      // Créé et repris dans le geste de l'utilisateur (Entrée ou un bouton), comme l'exige Chrome.
      contexte ??= new AudioContext({ sampleRate: 48_000, latencyHint: "interactive" });
      void contexte.resume();
      metronome ??= new Metronome(contexte);
      metronome.demarrer(ecran.periodeS, (secondes) => ecran.temps(secondes));
    } else if (ecran.etape === "video") {
      flash = new Flash(performance.now() / 1000 + ecran.periodeS, ecran.periodeS, DUREE_FLASH);
    }
  }

  function clavier(e: KeyboardEvent): void {
    if (!TOUCHES.has(e.code)) {
      return;
    }
    // Pas de clic sur le bouton qui a le focus, ni de défilement de la page.
    e.preventDefault();
    if (ecran.touche(e.code, e.timeStamp / 1000, e.repeat) === "retour") {
      retour();
    }
    rafraichir();
  }

  function bouton(action: () => unknown): () => void {
    return () => {
      action();
      rafraichir();
    };
  }

  onMount(() => {
    let frame = 0;
    const boucle = (t: DOMHighResTimeStamp) => {
      if (flash) {
        const etat = flash.tic(t / 1000);
        if (etat.temps !== null) {
          ecran.temps(etat.temps);
        }
        flashAllume = etat.allume;
      }
      frame = requestAnimationFrame(boucle);
    };
    frame = requestAnimationFrame(boucle);
    return () => {
      cancelAnimationFrame(frame);
      metronome?.arreter();
      void contexte?.close();
    };
  });
</script>

<svelte:window onkeydown={clavier} />

<main>
  <h1>{t("calibration.titre")}</h1>
  <p class="consigne" data-testid="consigne">{tm(vue.consigne)}</p>
  {#if vue.flash}
    <div class="flash" class:allume={flashAllume} data-testid="flash"></div>
  {/if}
  <p data-testid="compteur">{vue.compteur ? tm(vue.compteur) : ""}</p>
  <p class="message" role="alert">{vue.message ? tm(vue.message) : ""}</p>
  <p class="resultat" data-testid="resultat">{vue.resultat ? tm(vue.resultat) : ""}</p>
  <div class="boutons">
    {#if vue.commencer}
      <button type="button" onclick={bouton(() => ecran.commencer())}>{t("calibration.commencer")}</button>
    {/if}
    {#if vue.valider}
      <button type="button" onclick={bouton(() => ecran.valider())}>{t("calibration.valider")}</button>
    {/if}
    {#if vue.recommencer}
      <button type="button" onclick={bouton(() => ecran.recommencer())}>{t("calibration.recommencer")}</button>
    {/if}
    <button type="button" onclick={retour}>{t("calibration.retour")}</button>
  </div>
</main>

<style>
  main {
    min-height: 100vh;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0.5rem;
    padding: 1rem;
    box-sizing: border-box;
    text-align: center;
  }
  h1 {
    font-size: 2.5rem;
    margin: 0;
  }
  p {
    font-size: 1.4rem;
    margin: 0.25rem 0;
    min-height: 1.4em;
  }
  .message {
    color: #ff9a4d;
  }
  .resultat {
    font-size: 1.6rem;
  }
  .flash {
    width: 240px;
    height: 240px;
    margin: 1.5rem 0;
    background: #fff;
    opacity: 0.1;
  }
  .flash.allume {
    opacity: 1;
  }
  .boutons {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 1rem;
    margin-top: 1.5rem;
  }
  button {
    font-size: 1.2rem;
    padding: 0.5rem 1rem;
  }
</style>
