// Page du jeu, index.html (PRD M14, tickets 3 et 4) : la scène Three.js (highway, caméra de M8, retour
// visuel des jugements) sous l'interface Svelte (menu, HUD, pause, écran de
// fin, overlay de debug). Une Partie se joue au clavier sur un Mix choisi dans la Bibliothèque (jeu.ts) ;
// avec le réglage `demo`, une Partie simulée sur une Timeline de test, sans menu. Réglages dans
// l'URL : reglages.ts.

import { mount } from "svelte";
import { AmbientLight, Color, PerspectiveCamera, Scene, Vector3, WebGLRenderer, type Object3D } from "three";
import { chargerAsset } from "../art/assets";
import { creerPostTraitement } from "../art/bloom";
import { etapeDuNavigateur, Qualite } from "../art/qualite";
import { HighwayFraming } from "../highway/highway-framing";
import { Theme } from "../highway/theme";
import { lireTimeline, type Timeline } from "../highway/timeline";
import { PartieSimulee } from "../scene/pilotage";
import { ASSETS_HIGHWAY } from "../scene/plan-highway";
import { poserCamera } from "../scene/repere";
import { SceneJeu, type Ouverture } from "../scene/scene-jeu";
import demo from "../scene/timelines/demo.json";
import { Enveloppe, type Enveloppes } from "../signal/enveloppe";
import { SceneSignal } from "../signal/scene-signal";
import type { Geste } from "./navigation";
import { Bilan, Hud, type VueHud } from "./hud";
import { RESULT_PERFECT } from "../partie/format";
import { Jeu } from "./jeu";
import { EcranBibliotheque } from "./ecran-bibliotheque";
import { EcranPlaylists } from "./ecran-playlists";
import { reglagesDeLaPage, type Reglages } from "./reglages";
import { suivreLangueDuJoueur } from "../i18n/langue-du-joueur";
import { texteErreur } from "../i18n/erreurs";
import { ouvrirReglages } from "../reglages/reglages";
import AffichageHud from "./ui/Hud.svelte";
import Interface from "./ui/Interface.svelte";
import type { VueJeu } from "./vue";

/** Fond noir (ADR 0022) et lumière ambiante de la scène. */
const FOND = new Color(0, 0, 0);
const AMBIANTE = new Color().setRGB(0.05, 0.05, 0.07);

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

declare global {
  interface Window {
    /** Harnais des tests Playwright, en mode test. */
    rroJeu?: Jeu;
  }
}

/** Les exports d'Interface.svelte. */
interface InterfaceMontee {
  afficher(vue: VueJeu): void;
  geste(geste: Geste): void;
}

async function lancer(): Promise<void> {
  const reglages = reglagesDeLaPage(location.search);
  const theme = Theme.fromId(reglages.theme);

  const modeles = new Map<string, Object3D>();
  await Promise.all(ASSETS_HIGHWAY.map(async (nom) => modeles.set(nom, await chargerAsset("Highway", nom))));
  const assets = {
    highway: (nom: string) => {
      const modele = modeles.get(nom);
      if (!modele) throw new Error(`asset Highway/${nom} not loaded`);
      return modele.clone(true);
    },
  };

  const canvas = element<HTMLCanvasElement>("scene");
  const renderer = new WebGLRenderer({ canvas });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  const scene = new Scene();
  scene.background = FOND;
  const ambiante = new AmbientLight(AMBIANTE, 1);
  // La lumière éclaire les deux couches du rendu (remanence.ts).
  ambiante.layers.enableAll();
  scene.add(ambiante);
  const camera = new PerspectiveCamera();
  camera.layers.enableAll();
  const { composer, bloom, effets, remanence, nettete } = creerPostTraitement(renderer, scene, camera, theme.bloomIntensity, () => jeu.traits.maillage.material);

  let jeu = new SceneJeu({ notes: [], zones: [], tempos: [] }, theme, assets);
  scene.add(jeu.racine);
  const cadrage = new HighwayFraming(jeu.config);
  const calme = matchMedia("(prefers-reduced-motion: reduce)");
  /** Une scène neuve sur `timeline`, à la place de la précédente. */
  function nouvelleScene(timeline: Timeline, enveloppes: Enveloppes | null, ouverture: Ouverture | null = null): SceneJeu {
    scene.remove(jeu.racine);
    jeu = new SceneJeu(timeline, theme, assets, {}, enveloppes && { enveloppes, calme: () => calme.matches, ouverture });
    jeu.signal = qualite.signal;
    scene.add(jeu.racine);
    return jeu;
  }

  // La démonstration et la netteté de l'URL ne disent rien de la machine : l'étape gardée ne les concerne pas.
  const qualite = new Qualite(reglages.nettete, reglages.demo || reglages.nettete !== null ? null : etapeDuNavigateur);
  nettete(qualite.nettete);
  /** Le bloom à la résolution que la machine tient ; `composer.setSize` le remet à la pleine. */
  function reduireBloom(): void {
    const echelle = qualite.echelle * renderer.getPixelRatio();
    bloom.setSize(canvas.clientWidth * echelle, canvas.clientHeight * echelle);
  }
  /** Un point du highway en coordonnées de texture. */
  function surLEcran(x: number, z: number): { u: number; v: number } {
    // Le repère de Unity du plan : Z retourné (repere.ts).
    const p = new Vector3(x, 0, -z).project(camera);
    return { u: (p.x + 1) / 2, v: (p.y + 1) / 2 };
  }
  /** Applique l'étape de qualité où le jeu vient d'arriver. */
  function changerEtape(): void {
    nettete(qualite.nettete);
    reduireBloom();
    jeu.signal = qualite.signal;
  }
  let rendu: number | null = null;
  /** Le rendu d'une frame de la scène, `secondes` après la précédente (`null` : image figée, sans
   * rémanence), avec ses ondes de choc et son glitch. */
  function rendreScene(secondes: number | null, temps: number): void {
    remanence(qualite.remanence ? secondes : null);
    const { ondes, glitch, ...ambiance } = jeu.dernierPlan.effets;
    const aEcran = ondes.map(({ x, z, rayon, force }) => ({ ...surLEcran(x, z), rayon, force }));
    effets.regler(aEcran, glitch, temps, camera.aspect, {
      ...ambiance,
      foyer: surLEcran(0, 0),
      horizon: surLEcran(0, jeu.config.length),
      teinteEuphorie: theme.euphoriaColor,
      teinteRewind: theme.rewindColor,
    });
    composer.render();
  }
  /** La frame d'une Partie : mesure sa durée et descend d'une étape de qualité si les frames
   * durent trop. */
  function rendrePartie(): void {
    const maintenant = performance.now();
    if (rendu !== null && qualite.mesurer(maintenant - rendu)) {
      changerEtape();
    }
    // Bornée : après un menu, l'ancienne traînée s'est éteinte.
    rendreScene(rendu === null ? null : Math.min(0.25, (maintenant - rendu) / 1000), maintenant / 1000);
    rendu = maintenant;
  }

  function cadrer(): void {
    const { clientWidth: largeur, clientHeight: hauteur } = canvas;
    renderer.setSize(largeur, hauteur, false);
    composer.setSize(largeur, hauteur);
    reduireBloom();
    poserCamera(cadrage.for(largeur / hauteur), largeur / hauteur, camera);
  }
  new ResizeObserver(cadrer).observe(canvas);
  cadrer();

  const compteur = element<HTMLOutputElement>("compteur");
  compteur.hidden = !reglages.test;

  // La langue du joueur (PRD M18) : ses catalogues sont chargés avant le premier affichage.
  const reglagesJoueur = await ouvrirReglages();
  await suivreLangueDuJoueur(reglagesJoueur);

  // Les couleurs de Lane du Thème, pour les menus, et celle de l'Euphoria, pour le HUD.
  for (const [nom, { r, g, b }] of [
    ["green", theme.lane("green")],
    ["red", theme.lane("red")],
    ["blue", theme.lane("blue")],
    ["euphoria", theme.euphoriaColor],
  ] as const) {
    document.documentElement.style.setProperty(`--${nom}`, `#${new Color(r, g, b).getHexString()}`);
  }
  if (reglages.demo) {
    const timeline = lireTimeline(reglages.timeline === null ? demo : await (await fetch(reglages.timeline)).json());
    demonstration(nouvelleScene(timeline, enveloppesDeDemonstration()), timeline, reglages, (t) => rendreScene(reglages.instant === null ? 1 / 60 : null, t), compteur);
    return;
  }

  // Les Réglages ne s'ouvrent pas pendant une Partie : le choix vaut pour la suivante. L'URL passe devant.
  function choisirNettete(): void {
    const { nettete: choix } = reglagesJoueur;
    qualite.forcer(reglages.nettete ?? (choix === "auto" ? null : choix));
    nettete(qualite.nettete);
  }
  choisirNettete();
  reglagesJoueur.abonner(choisirNettete);

  const signal = new SceneSignal(theme);

  let ui: InterfaceMontee | null = null;
  const partie = new Jeu(
    {
      scene: (timeline, enveloppes, filsEnPlace) => {
        qualite.commencer();
        return nouvelleScene(timeline, enveloppes, { ondes: signal.instantane(), aspect: () => camera.aspect, recommence: filsEnPlace });
      },
      finie: () => {
        if (qualite.finir()) {
          changerEtape();
        }
      },
      rendre: () => {
        signal.interrompre();
        rendrePartie();
      },
      signal: (etat, dt) => signal.frame(renderer, etat, dt),
      geste: (geste) => ui?.geste(geste),
      titre: reglages.titre,
      surReglages: reglages.reglages,
      afficher: (vue) => ui?.afficher(vue),
      debug: reglages.debug,
      baisses: () => qualite.baisses,
      netteteAuto: () => qualite.netteteAuto,
      reglages: reglagesJoueur,
      contenu: reglages.contenu,
    },
    import.meta.env.BASE_URL,
  );
  if (reglages.reglages) {
    // Recharger la page repart de l'écran titre.
    const adresse = new URL(location.href);
    adresse.searchParams.delete("reglages");
    history.replaceState(history.state, "", adresse);
  }
  // tsc ne lit pas les .svelte : `afficher` et `geste` sont les exports d'Interface.svelte.
  ui = mount(Interface, { target: element("app"), props: { initiale: vueVide(reglages.titre), actions: partie.actions } }) as unknown as InterfaceMontee;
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
 * `euphorie`, elle se joue en Euphoria ; avec `instant`, elle est figée à ce temps depuis le début de la lecture : la Song Position et l'horloge
 * des animations ne bougent plus, pour les images de référence (ticket 6).
 */
function demonstration(
  jeu: SceneJeu,
  timeline: Timeline,
  { instant, euphorie }: Reglages,
  rendre: (t: number) => void,
  compteur: HTMLOutputElement,
): void {
  const partie = new PartieSimulee(timeline, { euphorie });
  mount(AffichageHud, { target: element("app"), props: { vue: hudDeDemonstration(euphorie) } });
  let debut: number | null = instant === null ? null : 0;
  function frame(maintenant: number): void {
    const t = instant ?? maintenant / 1000;
    jeu.frame(partie.etat(t - (debut ??= t)), t);
    compteur.value = String(jeu.notesRendues);
    rendre(t);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

/** La démonstration n'a pas de Judge : un HUD écrit, le même à chaque fois, pour les images de
 * référence. */
function hudDeDemonstration(euphorie: boolean): VueHud {
  const hud = new Hud();
  hud.maj([{ kind: RESULT_PERFECT, note: 0, position: 0, offset: 0 }], {
    score: 128_450,
    streak: 23,
    multiplier: euphorie ? 6 : 3,
    euphoriaSegments: euphorie ? 1 : 2,
    euphoriaActive: euphorie,
    rewindCharges: 1,
    replaying: false,
    resultatsJetes: 0,
    meilleurStreak: 23,
    euphoriaPhrase: 0,
    euphoriaTemps: euphorie ? 24 : 0,
  });
  return hud.vue();
}

/** La démonstration n'a pas de son : des enveloppes écrites, les mêmes à chaque fois, qui montrent
 * les Fils et le Signal en mouvement. */
function enveloppesDeDemonstration(): Enveloppes {
  // Une mesure par 10 ms sur une minute, un coup toutes les demi-secondes, décalé d'une Lane à l'autre.
  const enveloppe = (decalage: number) =>
    new Enveloppe(Float32Array.from({ length: 6_000 }, (_, i) => 0.25 + 0.75 * Math.exp(-((i + decalage) % 50) / 15)));
  return { green: enveloppe(0), blue: enveloppe(17), red: enveloppe(33) };
}

/** La vue avant la première frame : l'écran titre, ou la Bibliothèque, vide. */
function vueVide(titre: boolean): VueJeu {
  return {
    ecran: titre ? "titre" : "menu",
    bibliotheque: new EcranBibliotheque().vue(),
    verification: null,
    mixJson: null,
    attente: null,
    morceau: null,
    hud: new Hud().vue(),
    decompte: null,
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
