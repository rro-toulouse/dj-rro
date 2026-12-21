// Page du jeu, index.html (PRD M14, tickets 3 et 4) : la scène Three.js (highway, décor, platine 3D,
// caméra de M8, retour visuel des jugements) sous l'interface Svelte (menu, HUD, pause, écran de
// fin, overlay de debug). Une Partie se joue au clavier sur un Mix choisi dans la Bibliothèque (jeu.ts) ;
// avec le réglage `demo`, une Partie simulée sur une Timeline de test, sans menu. Réglages dans
// l'URL : reglages.ts.

import { mount } from "svelte";
import { AmbientLight, Color, PerspectiveCamera, Scene, WebGLRenderer, type Object3D } from "three";
import { chargerAsset } from "../art/assets";
import { creerPostTraitement } from "../art/bloom";
import { HighwayFraming } from "../highway/highway-framing";
import { Theme } from "../highway/theme";
import { lireTimeline, type Timeline } from "../highway/timeline";
import { PartieSimulee } from "../scene/pilotage";
import { ASSETS_HIGHWAY } from "../scene/plan-highway";
import { poserCamera } from "../scene/repere";
import { SceneJeu } from "../scene/scene-jeu";
import demo from "../scene/timelines/demo.json";
import { Bilan, Hud } from "./hud";
import { Jeu } from "./jeu";
import { EcranBibliotheque } from "./ecran-bibliotheque";
import { EcranPlaylists } from "./ecran-playlists";
import { reglagesDeLaPage } from "./reglages";
import { suivreLangueDuJoueur } from "../i18n/langue-du-joueur";
import { texteErreur } from "../i18n/erreurs";
import { ouvrirReglages } from "../reglages/reglages";
import Interface from "./ui/Interface.svelte";
import type { VueJeu } from "./vue";

/** Fond et lumière ambiante de la scène, ceux de NeonPostProcess (Unity). */
const FOND = new Color().setRGB(0.02, 0.02, 0.04);
const AMBIANTE = new Color().setRGB(0.05, 0.05, 0.07);

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

declare global {
  interface Window {
    /** Harnais des tests Playwright, en mode test. */
    rroJeu?: Jeu;
  }
}

async function lancer(): Promise<void> {
  const reglages = reglagesDeLaPage(location.search);
  const theme = Theme.fromId(reglages.theme);

  const modeles = new Map<string, Object3D>();
  const [platine, decor] = await Promise.all([
    chargerAsset("Turntable", "SM_Turntable"),
    chargerAsset("Booth", "SM_Booth"),
    ...ASSETS_HIGHWAY.map(async (nom) => modeles.set(nom, await chargerAsset("Highway", nom))),
  ]);
  const assets = {
    highway: (nom: string) => {
      const modele = modeles.get(nom);
      if (!modele) throw new Error(`asset Highway/${nom} not loaded`);
      return modele.clone(true);
    },
    platine,
    decor,
  };

  const canvas = element<HTMLCanvasElement>("scene");
  const renderer = new WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  const scene = new Scene();
  scene.background = FOND;
  scene.add(new AmbientLight(AMBIANTE, 1));
  const camera = new PerspectiveCamera();
  const { composer, bloom } = creerPostTraitement(renderer, scene, camera, theme.bloomIntensity);

  let jeu = new SceneJeu({ notes: [], zones: [] }, theme, assets);
  scene.add(jeu.racine);
  const cadrage = new HighwayFraming(jeu.config);
  /** Une scène neuve sur `timeline`, à la place de la précédente. */
  function nouvelleScene(timeline: Timeline): SceneJeu {
    scene.remove(jeu.racine);
    jeu = new SceneJeu(timeline, theme, assets);
    scene.add(jeu.racine);
    return jeu;
  }

  function cadrer(): void {
    const { clientWidth: largeur, clientHeight: hauteur } = canvas;
    renderer.setSize(largeur, hauteur, false);
    composer.setSize(largeur, hauteur);
    bloom.resolution.set(largeur, hauteur);
    poserCamera(cadrage.for(largeur / hauteur), largeur / hauteur, camera);
  }
  new ResizeObserver(cadrer).observe(canvas);
  cadrer();

  const compteur = element<HTMLOutputElement>("compteur");
  compteur.hidden = !reglages.test;

  if (reglages.demo) {
    const timeline = lireTimeline(reglages.timeline === null ? demo : await (await fetch(reglages.timeline)).json());
    demonstration(nouvelleScene(timeline), timeline, reglages.instant, () => composer.render(), compteur);
    return;
  }

  // La langue du joueur (PRD M18) : ses catalogues sont chargés avant le premier affichage.
  const reglagesJoueur = await ouvrirReglages();
  await suivreLangueDuJoueur(reglagesJoueur);

  let ui: { afficher(vue: VueJeu): void } | null = null;
  const partie = new Jeu(
    {
      scene: nouvelleScene,
      rendre: () => composer.render(),
      afficher: (vue) => ui?.afficher(vue),
      debug: reglages.debug,
      reglages: reglagesJoueur,
      contenu: reglages.contenu,
    },
    import.meta.env.BASE_URL,
  );
  // tsc ne lit pas les .svelte : `afficher` est l'export d'Interface.svelte.
  ui = mount(Interface, { target: element("app"), props: { initiale: vueVide(), actions: partie.actions } }) as unknown as {
    afficher(vue: VueJeu): void;
  };
  if (reglages.test) {
    window.rroJeu = partie;
  }
  function frame(maintenant: number): void {
    partie.frame(maintenant);
    compteur.value = String(partie.notesRendues);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

/**
 * La démonstration du ticket 3 : une Partie simulée en boucle sur `timeline`, sans menu. Avec
 * `instant`, elle est figée à ce temps depuis le début de la lecture : la Song Position et l'horloge
 * des animations ne bougent plus, pour les images de référence (ticket 6).
 */
function demonstration(
  jeu: SceneJeu,
  timeline: Timeline,
  instant: number | null,
  rendre: () => void,
  compteur: HTMLOutputElement,
): void {
  const partie = new PartieSimulee(timeline);
  let debut: number | null = instant === null ? null : 0;
  let precedent: number | null = null;
  function frame(maintenant: number): void {
    const t = instant ?? maintenant / 1000;
    jeu.frame(partie.etat(t - (debut ??= t)), t, precedent === null ? 0 : t - precedent);
    precedent = t;
    compteur.value = String(jeu.notesRendues);
    rendre();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

/** La vue avant la première frame : la Bibliothèque, vide. */
function vueVide(): VueJeu {
  return {
    ecran: "menu",
    bibliotheque: new EcranBibliotheque().vue(),
    verification: null,
    morceau: null,
    hud: new Hud().vue(),
    pause: false,
    bilan: new Bilan().vue(),
    debug: null,
    reglages: null,
    playlists: new EcranPlaylists().vue(),
    enchainement: null,
    lancementPlaylist: false,
    erreur: "",
    avis: [],
  };
}

lancer().catch((e: unknown) => {
  element("erreur").textContent = texteErreur(e);
  throw e;
});
