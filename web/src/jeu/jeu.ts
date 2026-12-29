// Le déroulé du jeu (PRD M14, ticket 4) : écran de Bibliothèque, chargement du Mix, Partie, pause et
// écran de fin. L'écran de Bibliothèque (PRD M16, ticket 5) remplace le menu de M14 : un dossier ou un
// zip s'y importe (ticket 2), et la Partie joue un Mix importé, depuis l'OPFS ; aucun dossier ne se
// joue sans import. Le nettoyage de la Bibliothèque se fait au démarrage.
// Une Partie relie le moteur de l'AudioWorklet (MoteurWeb), le Judge de rro_page.wasm (JugePage),
// la classe Partie de M13, l'Input Device actif et une scène dont le highway lit la Timeline de rro-page. La
// page appelle `frame` à chaque requestAnimationFrame : la Partie y fait son tick, puis le HUD et la
// scène suivent. Le rendu Three.js et l'interface Svelte sont fournis par la page (main.ts).
//
// Une Partie finie, et elle seule (ni l'abandon ni « Recommencer »), laisse son score et son
// Enregistrement dans le stockage, sous l'Empreinte de Chart de sa Difficulté (PRD M16, ticket 3).
//
// Les réglages du joueur (PRD M16, ticket 4) donnent au moteur ses offsets et son volume, et au
// Clavier son mapping ; l'écran des réglages s'ouvre depuis le menu. On y exporte et importe la
// sauvegarde (PRD M16, ticket 6).
//
// Le registre des Input Devices (PRD M15, ticket 0) vit avec la page : seul l'Input Device choisi
// dans les Réglages, ou une platine branchée par défaut, pilote la Partie ; Échap la met toujours en
// pause. Les sources de découverte des platines s'y ajoutent : l'API Gamepad pour l'Xbox 360
// (PRD M15, ticket 1), une fois la manette déclarée platine dans les Réglages, et WebHID pour la Wii
// (#324, SourceWii) et la PS3 (ADR 0018, SourcePs3). Pendant une Partie, la lumière d'Euphoria de l'Input Device actif suit le Judge
// (LumiereEuphoria), et l'overlay de debug montre la latence de ses échantillons.
//
// Les Mix livrés (PRD M17, ticket 3) : le manifeste (`content/manifeste.json`, servi avec le jeu) est
// fusionné avec la Bibliothèque. Choisir un Mix livré pas encore téléchargé le télécharge, depuis
// l'origine du contenu de `config.json` (lue au premier téléchargement), avec sa progression.
//
// Les Playlists (PRD M17, ticket 7) : leur écran s'ouvre depuis le menu. Lancer une Playlist
// télécharge ses Mix livrés, puis enchaîne ses Parties, sans transition audio ni écran : le Mix suivant
// se lit pendant la fin de celui qui joue, et sa Partie part d'elle-même dès que celle-ci finit,
// avec le Pré-roll et une jauge d'Euphoria neuve (une Partie neuve). Un décompte précède la première
// Note de chacune (decompte.ts). Après la dernière, le récapitulatif montre le total et les scores. Chaque
// Partie garde son score comme une Partie ordinaire ; le Passage de Playlist n'est gardé qu'à la fin
// de la dernière.
//
// Les menus (ADR 0021) : l'Extrait du Mix choisi joue et anime les ondes du Signal, rendues à la place
// de la scène hors d'une Partie. La platine active et le clavier y font les mêmes gestes
// (navigation.ts), que l'interface applique à l'écran affiché.

import type { EtatSignal } from "../signal/scene-signal";
import { LecteurExtrait } from "../signal/lecteur-extrait";
import { AiguillagePlatine, gesteDuClavier, type Geste, NavigationPlatine } from "./navigation";
import { champDeTexte } from "./ui/gestes";
import { ClavierInputDevice, ecouterPause } from "./clavier";
import type { MemoireDifficulte } from "./difficulte";
import { InputDevices, LumiereEuphoria } from "./input-devices";
import { DecouverteXbox, navigateurGamepad } from "./xbox";
import { hidDuNavigateur } from "./hid";
import { SourcePs3 } from "./ps3/source";
import { SourceWii } from "./wii/source";
import { EcranReglages, etatDuStockage, manettesXbox, STOCKAGE_INCONNU } from "./ecran-reglages";
import { FluxSauvegarde } from "./flux-sauvegarde";
import { dispositionDuClavier } from "./mapping";
import { Bilan, Hud } from "./hud";
import { MesureFrames } from "./mesure-frames";
import { EcranBibliotheque, type DemandePartie } from "./ecran-bibliotheque";
import { AtelierCharts } from "../import/atelier-charts";
import { encoderStem } from "../import/encoder-stem";
import { decoder, preparerLanes, preparerRegeneration, type ImportPrepare, type OutilsImport } from "../import/importer-stems";
import { jouerExtrait } from "../import/metronome";
import { VerificationImport } from "../import/verification";
import { ImportMorceau, type OutilsMorceau } from "../import/import-morceau";
import { lireTags } from "../import/id3";
import { chargerModele, enPrecision, MODELE, type ManifesteModele } from "../separation/modele";
import { reechantillonner, separerHorsFil, webgpu } from "../separation/outils-navigateur";
import { EcranPlaylists } from "./ecran-playlists";
import { Decompte, premiereNote } from "./decompte";
import { EnchainementPlaylist } from "./enchainement";
import { ERREUR_SANS_SORTIE, VeilleSortieSon } from "./sortie-son";
import type { ActionsJeu, Ecran, VueDebug, VueJeu } from "./vue";
import { unAvis, type Avis } from "./avis";
import { Bibliotheque, ErreurQuota, type ExamenMix, type ResultatImport } from "../bibliotheque/bibliotheque";
import { ErreurNavigateur, exigerNavigateur } from "../bibliotheque/navigateur";
import { ErreurJoueur, texteErreur } from "../i18n/erreurs";
import { lireConfiguration, type Configuration } from "../distribution/configuration";
import { chargerManifeste, type MixLivre } from "../distribution/manifeste";
import { DIFFICULTES, fichierDuChart, type MessageChargement } from "../moteur/chargement";
import { encoderEnregistrement } from "../partie/enregistrement";
import { Stockage, type PassagePlaylist } from "../sauvegarde/stockage";
import { appliquerSauvegarde, exporterSauvegarde, lireSauvegarde, profilVierge } from "../sauvegarde/archive";
import { depuisDossier, depuisInput } from "../page/dossier";
import type { Enveloppes } from "../signal/enveloppe";
import type { Timeline } from "../highway/timeline";
import { MoteurWeb } from "../moteur/moteur-web";
import * as F from "../moteur/format";
import { JugePage } from "../partie/juge-page";
import { Partie } from "../partie/partie";
import { timelineDePage } from "../partie/timeline-page";
import type { SceneJeu } from "../scene/scene-jeu";
import { PREROLL } from "../scene/alignement";
import { PiloteDePartie } from "../scene/pilotage";
import type { Nettete } from "../art/nettete";
import type { ReglagesJoueur } from "../reglages/reglages";

/** Ce que le jeu demande à la page. */
export interface PageJeu {
  /** Une scène neuve sur `timeline`, mise à la place de la précédente ; `enveloppes` fait bouger
   * ses Fils et son Signal. `filsEnPlace` : sans l'alignement du départ, quand la
   * Partie est relancée, ou dans une Playlist, dont le décompte se lit devant le Highway. */
  scene(timeline: Timeline, enveloppes: Enveloppes | null, filsEnPlace: boolean): SceneJeu;
  /** La Partie de la scène courante est finie, jouée jusqu'au bout. */
  finie(): void;
  /** Rend la scène courante. */
  rendre(): void;
  /** Rend les ondes du Signal, derrière les menus. */
  signal(etat: EtatSignal, dt: number): void;
  /** Un geste de navigation, pour l'écran affiché. */
  geste(geste: Geste): void;
  /** S'ouvre sur l'écran titre. */
  titre: boolean;
  /** S'ouvre sur l'écran des Réglages ; le premier geste du joueur y permet le son, comme à l'écran titre. */
  surReglages: boolean;
  /** Affiche la vue de l'interface. */
  afficher(vue: VueJeu): void;
  /** Overlay de debug. */
  debug: boolean;
  /** Les étapes de qualité que la page a lâchées, sur celles qui peuvent l'être. */
  baisses(): { faites: number; total: number };
  /** La netteté que la machine tient, celle d'Auto. */
  netteteAuto(): Nettete;
  /** Les réglages du joueur, déjà lus. */
  reglages: ReglagesJoueur;
  /** La base des Mix livrés de test (réglage `contenu`), à la place de `content/` et de config.json. */
  contenu?: string | null;
}

/** Frames entre deux mises à jour de l'overlay de debug. */
const FRAMES_DEBUG = 30;
/** Le temps passé sur un Mix livré avant son téléchargement, en ms : défiler vite ne télécharge rien. */
const POSE_TELECHARGEMENT = 400;
/** À l'écran de fin, en ms : les derniers gestes de la Partie ne le ferment pas. */
const GARDE_FIN = 1_000;
/** Avance de la lecture du Mix suivant d'une Playlist sur la fin de celui qui joue, en frames : 20 s. Plus
 * tôt, deux Mix décodés occuperaient la mémoire pendant toute la Partie. */
const AVANCE_LECTURE = 20 * 48_000;
const SANS_COURBE: readonly number[] = [];

/** Un Mix lu et décodé, prêt à charger, avec son Chart. */
interface MixLu {
  message: MessageChargement;
  chart: Uint8Array<ArrayBuffer>;
}

interface Session {
  demande: DemandePartie;
  /** La durée du Mix, en frames. */
  frames: number;
  partie: Partie;
  juge: JugePage;
  scene: SceneJeu;
  hud: Hud;
  bilan: Bilan;
  pilote: PiloteDePartie;
  /** Le décompte avant la première Note, dans une Playlist seulement. */
  decompte: Decompte | null;
  /** Voit la sortie son absente (issue #299). */
  veille: VeilleSortieSon;
  /** La lumière d'Euphoria de l'Input Device actif. */
  lumiere: LumiereEuphoria;
  debrancher: () => void;
  /** La platine va au moteur, ou au menu pendant la pause. */
  aiguillage: AiguillagePlatine;
}

export class Jeu {
  private readonly ecranBibliotheque: EcranBibliotheque;
  private readonly ecranPlaylists: EcranPlaylists;
  /** La Playlist en cours de jeu. */
  private enchainement: EnchainementPlaylist | null = null;
  /** Le Mix suivant de la Playlist, lu pendant la fin de celui qui joue. */
  private avance: { demande: DemandePartie; mix: Promise<MixLu> } | null = null;
  /** L'Import en attente de vérification (#12). */
  private verification: VerificationImport | null = null;
  /** Le mix.json contrôlé, avant son ajout : ses fichiers et les noms en cours de saisie. */
  private mixJson: (ExamenMix & { nom: string; source: Map<string, Blob> }) | null = null;
  /** Le nom du Mix sur l'écran d'attente. */
  private attente: string | null = null;
  /** L'Import d'un morceau avant sa vérification (#14). */
  private morceau: ImportMorceau | null = null;
  /** Un morceau est en cours d'Import : fermer l'onglet perdrait le calcul. */
  private morceauEnCours = false;
  /** Les Mix livrés d'une Playlist se téléchargent avant son lancement. */
  private lancementPlaylist = false;
  private readonly mesure = new MesureFrames();
  private readonly modulePage: Promise<WebAssembly.Module>;
  private ecran: Ecran;
  private poseTelechargement: ReturnType<typeof setTimeout> | undefined;
  /** L'instant où l'écran de fin s'est ouvert. */
  private finieA = 0;
  /** L'Extrait du Mix choisi ; public pour le harnais des tests Playwright. */
  readonly extrait: LecteurExtrait;
  private readonly navigation = new NavigationPlatine((g) => this.geste(g));
  /** L'erreur montrée au joueur, traduite à l'affichage ; `null` sans erreur. */
  private erreur: unknown = null;
  private avis: Avis[] = [];
  /** La base IndexedDB du joueur. */
  private readonly stockage = Stockage.ouvrir();
  /** La Bibliothèque, ouverte et nettoyée. */
  readonly bibliotheque: Promise<Bibliotheque>;
  /** Les Mix livrés du manifeste ; aucun s'il est illisible. */
  private readonly livres: Promise<MixLivre[]>;
  /** `config.json`, lu au premier téléchargement d'un Mix livré. */
  private configuration: Promise<Configuration> | null = null;
  /** Le Mix livré en cours de téléchargement. */
  private telechargement: string | null = null;

  /** Les fichiers des Mix livrés servis avec le jeu : le manifeste, et `<slug>/` pour chaque Mix. */
  private get catalogue(): string {
    return this.page.contenu ?? `${this.base}content/`;
  }
  private moteur: MoteurWeb | null = null;
  private session: Session | null = null;
  private precedente: number | null = null;
  private debug: VueDebug | null = null;
  private framesDebug = 0;
  /** L'écran des réglages ouvert ; `clavier` lui donne les touches d'une capture. */
  private ecranReglages: EcranReglages | null = null;
  /** Les Input Devices connus ; le clavier lit le mapping des réglages à chaque Partie. */
  readonly appareils: InputDevices;
  private readonly xbox: DecouverteXbox;
  /** La platine Wii par WebHID ; `null` hors de Chrome et d'Edge. */
  private readonly wii: SourceWii | null;
  /** La platine PS3 par WebHID ; `null` hors de Chrome et d'Edge. */
  private readonly ps3: SourcePs3 | null;

  readonly actions: ActionsJeu = {
    entrer: () => {
      if (this.ecran === "titre") {
        this.ecran = "menu";
        this.extrait.activer();
        this.poser();
      }
    },
    choisirDossier: async () => {
      if (!window.showDirectoryPicker) {
        return false;
      }
      try {
        const dossier = await window.showDirectoryPicker({ mode: "read" });
        await this.examinerDossier(dossier.name, depuisDossier(dossier));
      } catch (e) {
        // Fenêtre fermée sans choix : rien ne change.
        if (!(e instanceof DOMException && e.name === "AbortError")) {
          this.erreur = e;
        }
      }
      return true;
    },
    dossierChoisi: (liste) => {
      const premier = liste[0]?.webkitRelativePath ?? "";
      void this.examinerDossier(premier.slice(0, premier.indexOf("/")), Promise.resolve(depuisInput(liste)));
    },
    regenererCharts: (empreinte) => {
      const ligne = this.ecranBibliotheque.vue().mixes.find((m) => m.empreinte === empreinte);
      if (ligne && !this.ecranBibliotheque.importEnCours) {
        void this.preparer(ligne.titre, (outils) => preparerRegeneration(empreinte, outils, { titre: ligne.titre, artiste: ligne.artiste }));
      }
    },
    morceauChoisi: (fichiers) => {
      const fichier = fichiers[0];
      if (fichier && !this.ecranBibliotheque.importEnCours) {
        void this.importerMorceau(fichier);
      }
    },
    confirmerMorceau: () => this.morceau?.confirmer(),
    annulerMorceau: () => this.morceau?.annuler(),
    saisirTitre: (titre) => {
      if (this.mixJson) this.mixJson.titre = titre;
      else this.verification?.saisirTitre(titre);
    },
    saisirArtiste: (artiste) => {
      if (this.mixJson) this.mixJson.artiste = artiste;
      else this.verification?.saisirArtiste(artiste);
    },
    changerBpm: (bpm) => {
      this.erreur = null;
      this.verification?.changerBpm(bpm).catch((e) => (this.erreur = e));
    },
    ecouter: () => this.verification?.ecouter(),
    arreterEcoute: () => this.verification?.arreter(),
    ajouterImport: () => {
      const mixJson = this.mixJson;
      if (mixJson) {
        this.fermerMixJson();
        const noms = { titre: mixJson.titre.trim(), artiste: mixJson.artiste.trim() };
        void this.installer(noms.titre || mixJson.nom, (bibliotheque) => bibliotheque.importer(mixJson.source, { noms }));
        return;
      }
      const verification = this.verification;
      if (verification) {
        this.verification = null;
        this.morceauEnCours = false;
        this.ecranBibliotheque.importEnCours = false;
        void this.installer(verification.vue().titre, () => verification.ajouter());
      }
    },
    annulerImport: () => {
      if (this.mixJson) {
        this.fermerMixJson();
        return;
      }
      this.verification?.annuler();
      this.verification = null;
      this.morceauEnCours = false;
      this.ecranBibliotheque.importEnCours = false;
    },
    choisirMix: (empreinte) => {
      this.ecranBibliotheque.choisir(empreinte);
      this.poser();
    },
    choisirDifficulte: (code) => this.ecranBibliotheque.choisirDifficulte(code),
    supprimerMix: (empreinte) => this.ecranBibliotheque.demanderSuppression(empreinte),
    annulerSuppression: () => this.ecranBibliotheque.annulerSuppression(),
    confirmerSuppression: () => {
      const empreinte = this.ecranBibliotheque.confirmerSuppression();
      if (empreinte !== null) {
        void this.supprimer(empreinte);
      }
    },
    jouer: () => {
      const demande = this.ecranBibliotheque.demande();
      if (demande && this.ecran === "menu") {
        void this.demarrer(demande);
      }
    },
    reprendre: () => this.session?.partie.reprendre(),
    recommencer: () => {
      const demande = this.session?.demande;
      this.fermer();
      if (demande) {
        void this.demarrer(demande, { recommence: true });
      }
    },
    quitter: () => {
      this.fermer();
      this.ecran = this.retour();
    },
    ouvrirPlaylists: () => {
      if (this.ecran === "menu") {
        this.ecran = "playlists";
      }
    },
    fermerPlaylists: () => {
      if (this.ecran === "playlists" && !this.lancementPlaylist) {
        this.ecran = "menu";
      }
    },
    nouvellePlaylist: () =>
      void this.ecrirePlaylists(async (stockage) => {
        const { id } = await stockage.creerPlaylist(`Playlist ${this.ecranPlaylists.vue().playlists.length + 1}`, []);
        return id;
      }),
    choisirPlaylist: (id) => this.ecranPlaylists.choisir(id),
    renommerPlaylist: (nom) => {
      const id = this.ecranPlaylists.vue().choisie?.id;
      const propre = nom.trim();
      if (id && propre) {
        void this.ecrirePlaylists((stockage) => stockage.renommerPlaylist(id, propre));
      }
    },
    ajouterMixPlaylist: (empreinte) => {
      const id = this.ecranPlaylists.vue().choisie?.id;
      if (id) {
        void this.ecrirePlaylists((stockage) => stockage.ajouterMixPlaylist(id, empreinte));
      }
    },
    retirerMixPlaylist: (place) => {
      const id = this.ecranPlaylists.vue().choisie?.id;
      if (id) {
        void this.ecrirePlaylists((stockage) => stockage.retirerMixPlaylist(id, place));
      }
    },
    deplacerMixPlaylist: (place, sens) => {
      const choisie = this.ecranPlaylists.vue().choisie;
      const autre = place + sens;
      if (!choisie || autre < 0 || autre >= choisie.mix.length) {
        return;
      }
      const mix = choisie.mix.map((m) => m.empreinte);
      [mix[place], mix[autre]] = [mix[autre], mix[place]];
      void this.ecrirePlaylists((stockage) => stockage.reordonnerPlaylist(choisie.id, mix));
    },
    choisirDifficultePlaylist: (code) => this.ecranPlaylists.choisirDifficulte(code),
    supprimerPlaylist: (id) => this.ecranPlaylists.demanderSuppression(id),
    annulerSuppressionPlaylist: () => this.ecranPlaylists.annulerSuppression(),
    confirmerSuppressionPlaylist: () => {
      const id = this.ecranPlaylists.confirmerSuppression();
      if (id !== null) {
        void this.ecrirePlaylists((stockage) => stockage.supprimerPlaylist(id));
      }
    },
    lancerPlaylist: () => {
      if (this.ecran === "playlists" && !this.lancementPlaylist) {
        void this.lancerPlaylist();
      }
    },
    tournerPage: (pas) => this.enchainement?.tournerPage(pas),
    ouvrirReglages: () => {
      if (this.ecran === "menu") {
        this.ouvrirReglages();
      }
    },
    fermerReglages: () => this.fermerReglages(),
    capturerTouche: (action) => this.ecranReglages?.capturer(action),
    toucheParDefaut: () => this.ecranReglages?.parDefaut(),
    changerVolume: (volume) => this.ecranReglages?.changerVolume(volume),
    choisirLangue: (langue) => this.ecranReglages?.changerLangue(langue),
    choisirNettete: (nettete) => this.ecranReglages?.changerNettete(nettete),
    choisirInputDevice: (valeur) => this.ecranReglages?.choisirInputDevice(valeur),
    declarerPlatineXbox: (index, platine) => this.ecranReglages?.declarerPlatineXbox(index, platine),
    choisirPlatineWii: () => this.ecranReglages?.choisirPlatineWii(),
    choisirPlatinePs3: () => void this.ecranReglages?.choisirPlatinePs3().catch((e: unknown) => console.error(e)),
    calibrerPlatine: (id) => this.ecranReglages?.calibrer(id),
    commencerEtapeCalibration: () => this.ecranReglages?.commencerEtape(),
    validerEtapeCalibration: () => void this.ecranReglages?.validerEtape(),
    fermerCalibration: () => this.ecranReglages?.fermerCalibration(),
    exporterSauvegarde: () => void this.sauvegarde.exporter(),
    basculerMixesExport: (avecMixes) => this.sauvegarde.basculerMixes(avecMixes),
    sauvegardeChoisie: (zip) => void this.sauvegarde.choisir(zip),
    fusionnerSauvegarde: () => void this.sauvegarde.fusionner(),
    remplacerSauvegarde: () => this.sauvegarde.remplacerTout(),
    confirmerRemplacement: () => void this.sauvegarde.confirmer(),
    annulerImportSauvegarde: () => this.sauvegarde.annuler(),
  };

  /** L'export et l'import de la sauvegarde, depuis l'écran des réglages (PRD M16, ticket 6). */
  private readonly sauvegarde = new FluxSauvegarde({
    exporter: async (avecMixes) => {
      const zip = await exporterSauvegarde(await this.stockage, avecMixes ? await this.bibliotheque : null);
      telecharger(zip, `dj-rro-sauvegarde-${new Date().toISOString().slice(0, 10)}.zip`);
    },
    lire: async (zip) => lireSauvegarde(new Uint8Array(await zip.arrayBuffer())),
    vierge: async () => profilVierge(await this.stockage),
    appliquer: async (lue, mode) => {
      const bibliotheque = await this.bibliotheque.catch(() => null);
      const messages = await appliquerSauvegarde(await this.stockage, bibliotheque, lue, mode);
      await this.page.reglages.recharger();
      // La Bibliothèque montre les Mix et les meilleurs scores importés.
      await this.rafraichir();
      // L'écran repart des réglages importés : la capture du clavier garde son propre mapping.
      if (this.ecranReglages) {
        this.ouvrirReglages();
      }
      return messages;
    },
  });

  constructor(
    private readonly page: PageJeu,
    private readonly base: string,
  ) {
    this.ecran = page.titre ? "titre" : "menu";
    const memoire: MemoireDifficulte = {
      get difficulte() {
        return page.reglages.difficulte;
      },
      retenir: (code) => void page.reglages.changerDifficulte(code).catch((e: unknown) => console.warn("Difficulté non gardée", e)),
    };
    this.ecranBibliotheque = new EcranBibliotheque({ memoire });
    this.ecranPlaylists = new EcranPlaylists(memoire);
    this.extrait = new LecteurExtrait({ fichiers: async (empreinte) => (await this.bibliotheque).fichiers(empreinte) });
    this.extrait.setVolume(page.reglages.volume);
    // Le navigateur ne permet le son qu'après un geste.
    for (const type of ["pointerdown", "keydown"]) {
      window.addEventListener(type, () => this.extrait.activer(), { once: true });
    }
    // Sans frame, personne ne coupe l'Extrait d'un onglet caché.
    document.addEventListener("visibilitychange", () => document.hidden && this.extrait.vouloir(null));
    window.addEventListener("keydown", (e) => this.clavier(e));
    this.modulePage = JugePage.compiler(`${base}rro_page.wasm`);
    window.addEventListener("beforeunload", (e) => {
      if (this.morceauEnCours) {
        e.preventDefault();
      }
    });
    this.appareils = new InputDevices(new ClavierInputDevice(window, () => page.reglages.mapping));
    this.appareils.choisir(page.reglages.inputDevice);
    // Chaque platine relit sa calibration des Réglages : une nouvelle s'applique à chaud.
    this.xbox = new DecouverteXbox(navigateurGamepad(), manettesXbox(page.reglages.platineXbox), () => page.reglages.calibrationXbox);
    this.appareils.ajouterSource(this.xbox.source);
    const hid = hidDuNavigateur();
    this.wii = hid ? new SourceWii(hid, () => this.moduleDecodeurs(), () => page.reglages.calibrationWii) : null;
    if (this.wii) {
      this.appareils.ajouterSource(this.wii.source);
    }
    this.ps3 = hid ? new SourcePs3(hid, () => this.moduleDecodeurs(), () => page.reglages.calibrationPs3) : null;
    if (this.ps3) {
      this.appareils.ajouterSource(this.ps3.source);
    }
    this.brancherMenu();
    page.reglages.abonner(() => {
      this.extrait.setVolume(page.reglages.volume);
      this.moteur?.setVolume(page.reglages.volume);
      this.appareils.choisir(page.reglages.inputDevice);
      this.xbox.declarer(manettesXbox(page.reglages.platineXbox));
    });
    this.livres = chargerManifeste(`${this.catalogue}manifeste.json`).catch((e: unknown) => {
      this.erreur = new ErreurJoueur("erreurs.livres.indisponibles", { cause: e });
      return [];
    });
    this.bibliotheque = this.stockage.then(async (stockage) => {
      const bibliotheque = await Bibliotheque.ouvrir(this.modulePage, { stockage });
      const disparus = await bibliotheque.nettoyer();
      this.avis = disparus.map((e) => unAvis("bibliotheque.avis.disparu", { titre: e.titre || e.empreinte.slice(0, 8) }));
      await this.rafraichir();
      void bibliotheque.completerDurees().then(async (completes) => completes > 0 && this.rafraichir());
      return bibliotheque;
    });
    this.bibliotheque.catch((e: unknown) => {
      this.erreur = new ErreurJoueur("erreurs.bibliotheque.indisponible", { cause: e });
    });
    if (page.surReglages) {
      this.ouvrirReglages();
    }
  }

  private moduleRro: Promise<WebAssembly.Module> | null = null;

  /** rro_web.wasm pour les décodeurs des platines Wii et PS3, compilé au premier appareil trouvé. */
  private moduleDecodeurs(): Promise<WebAssembly.Module> {
    return (this.moduleRro ??= WebAssembly.compileStreaming(fetch(`${this.base}rro_web.wasm`)));
  }

  /** Recharge la liste de la Bibliothèque (ses entrées et les scores) et les Playlists. */
  private async rafraichir(): Promise<void> {
    const stockage = await this.stockage;
    this.ecranBibliotheque.charger(await stockage.mixes(), await stockage.tousLesScores(), await this.livres);
    // Le curseur est toujours sur un Mix ; celui du départ ne se télécharge pas de lui-même.
    const { choisi, mixes } = this.ecranBibliotheque.vue();
    if (choisi === null && mixes.length > 0) {
      this.ecranBibliotheque.choisir(mixes[0].empreinte);
    }
    this.ecranPlaylists.charger(await stockage.playlists(), await stockage.tousLesPassages(), this.ecranBibliotheque.disponibles());
  }

  /** Le joueur s'arrête sur le Mix choisi : un Mix livré se télécharge, puis son Extrait joue. */
  private poser(): void {
    clearTimeout(this.poseTelechargement);
    this.poseTelechargement = setTimeout(() => void this.telechargerChoisi(), POSE_TELECHARGEMENT);
  }

  /** Donne aux menus la platine active ; le clavier passe par `clavier`. */
  private brancherMenu(): void {
    this.navigation.armer();
    this.appareils.brancher(this.navigation, { sansClavier: true });
  }

  /** L'écran de fin vient de s'ouvrir. */
  private get garde(): boolean {
    return this.ecran === "fin" && performance.now() - this.finieA < GARDE_FIN;
  }

  private geste(geste: Geste): void {
    // La calibration mesure la platine : ses mouvements ne naviguent pas.
    if (!this.garde && !this.ecranReglages?.vue().calibration) {
      this.page.geste(geste);
    }
  }

  /** Une touche dans les menus. En pleine Partie, elle va au Clavier ; Échap est à `ecouterPause`. */
  private clavier(e: KeyboardEvent): void {
    if (this.ecran === "transition") {
      return;
    }
    const partie = this.ecran === "partie";
    if (e.ctrlKey || e.metaKey || e.altKey || (partie && (!this.session?.partie.enPause || e.code === "Escape"))) {
      return;
    }
    if (this.garde) {
      e.preventDefault();
      return;
    }
    if (this.ecran === "titre") {
      if (!e.repeat) {
        e.preventDefault();
        this.actions.entrer();
      }
      return;
    }
    // Une capture du mapping prend la touche ; Échap l'annule.
    if (this.ecranReglages?.keydown(e)) {
      return;
    }
    const geste = gesteDuClavier(e.code, this.page.reglages.mapping, champDeTexte(document.activeElement) ? "texte" : "libre");
    if (geste) {
      e.preventDefault();
      // Une touche tenue défile et règle ; elle ne valide qu'une fois.
      if (!e.repeat || geste.type === "defiler" || geste.type === "regler") {
        this.page.geste(geste);
      }
    }
  }

  /** L'écran où revenir hors d'une Partie : celui des Playlists si une Playlist était lancée. */
  private retour(): Ecran {
    const playlist = this.enchainement !== null;
    this.enchainement = null;
    this.avance = null;
    return playlist ? "playlists" : "menu";
  }

  /** Écrit dans les Playlists, recharge l'écran, et choisit la Playlist dont `ecrire` rend l'identifiant. */
  private async ecrirePlaylists(ecrire: (stockage: Stockage) => Promise<string | void>): Promise<void> {
    this.erreur = null;
    try {
      const id = await ecrire(await this.stockage);
      await this.rafraichir();
      if (id) {
        this.ecranPlaylists.choisir(id);
      }
    } catch (e) {
      this.erreur = e;
    }
  }

  /** Télécharge les Mix livrés de la Playlist choisie, puis lance sa première Partie. */
  private async lancerPlaylist(): Promise<void> {
    const lancement = this.ecranPlaylists.lancement();
    if (!lancement) {
      return;
    }
    this.lancementPlaylist = true;
    this.erreur = null;
    try {
      const livres = await this.livres;
      for (const empreinte of lancement.aTelecharger) {
        const livre = livres.find((l) => l.empreinte === empreinte);
        if (!livre) {
          throw new ErreurJoueur("erreurs.playlist.livreAbsent", { empreinte: empreinte.slice(0, 8) });
        }
        this.avis = [unAvis("bibliotheque.avis.telechargement", { titre: livre.titre })];
        const contenu = this.page.contenu ?? (await (this.configuration ??= lireConfiguration())).contenu;
        await (await this.bibliotheque).telechargerLivre(livre, { jeu: this.catalogue, contenu });
      }
      this.avis = [];
      await this.rafraichir();
    } catch (e) {
      this.configuration = null;
      this.avis = [];
      this.erreur = new ErreurJoueur("erreurs.playlist.lancement", { cause: e });
      return;
    } finally {
      this.lancementPlaylist = false;
    }
    if (this.ecran !== "playlists") {
      return;
    }
    this.enchainement = new EnchainementPlaylist(lancement);
    await this.demarrer(this.enchainement.partie);
  }

  /**
   * Télécharge le Mix choisi s'il est un Mix livré pas encore téléchargé : un seul à la fois ; à la
   * fin d'un téléchargement, le Mix choisi entre-temps est téléchargé à son tour.
   */
  private async telechargerChoisi(): Promise<void> {
    const empreinte = this.ecranBibliotheque.aTelecharger();
    const livre = (await this.livres).find((l) => l.empreinte === empreinte);
    if (!livre || this.telechargement !== null) {
      return;
    }
    this.telechargement = livre.empreinte;
    this.erreur = null;
    this.avis = [];
    this.ecranBibliotheque.progression(livre.empreinte, 0, livre.taille);
    try {
      const contenu = this.page.contenu ?? (await (this.configuration ??= lireConfiguration())).contenu;
      const bibliotheque = await this.bibliotheque;
      const { persistant } = await bibliotheque.telechargerLivre(livre, { jeu: this.catalogue, contenu }, (recus, total) =>
        this.ecranBibliotheque.progression(livre.empreinte, recus, total),
      );
      await this.rafraichir();
      this.avis = persistant ? [] : [unAvis("bibliotheque.avis.nonPersistant")];
    } catch (e) {
      // Une configuration illisible sera relue au prochain essai.
      this.configuration = null;
      this.erreur = e instanceof ErreurQuota || e instanceof ErreurNavigateur ? e : new ErreurJoueur("erreurs.livre.nonTelecharge", { titre: livre.titre, cause: e });
    } finally {
      this.telechargement = null;
      this.ecranBibliotheque.finTelechargement();
    }
    if (this.erreur === null && this.ecranBibliotheque.aTelecharger() !== null) {
      await this.telechargerChoisi();
    }
  }

  /** Supprime le Mix `empreinte` : ses fichiers et son entrée, pas ses scores. Un Mix livré reste listé. */
  private async supprimer(empreinte: string): Promise<void> {
    this.erreur = null;
    try {
      await (await this.bibliotheque).supprimer(empreinte);
    } catch (e) {
      this.erreur = e;
    }
    await this.rafraichir().catch(() => {});
  }

  /** Contrôle le Mix du dossier `nom` dont `source` donne les fichiers, puis ouvre la saisie de son
   * titre et de son artiste : l'Import reste en cours jusqu'à l'ajout ou l'annulation. */
  private async examinerDossier(nom: string, source: Promise<Map<string, Blob>>): Promise<void> {
    if (this.ecranBibliotheque.importEnCours) {
      return;
    }
    this.ecranBibliotheque.importEnCours = true;
    this.attente = nom;
    this.erreur = null;
    this.avis = [];
    try {
      const fichiers = await source;
      const examen = await (await this.bibliotheque).examiner(fichiers, nom);
      this.mixJson = { ...examen, nom, source: fichiers };
    } catch (e) {
      this.erreur = e;
      this.ecranBibliotheque.importEnCours = false;
    }
    this.attente = null;
  }

  private fermerMixJson(): void {
    this.mixJson = null;
    this.ecranBibliotheque.importEnCours = false;
  }

  /** Prépare un Import ou une régénération, puis ouvre sa vérification : l'Import reste en cours jusqu'à
   * l'ajout ou l'annulation. */
  private async preparer(nom: string, preparation: (outils: OutilsImport) => Promise<ImportPrepare>): Promise<void> {
    this.ecranBibliotheque.importEnCours = true;
    this.erreur = null;
    this.avis = [];
    this.attente = nom;
    try {
      this.verifier(await preparation(await this.outilsImport()));
    } catch (e) {
      this.erreur = e;
      this.ecranBibliotheque.importEnCours = false;
    }
    this.attente = null;
  }

  private async outilsImport(): Promise<OutilsImport> {
    return {
      bibliotheque: await this.bibliotheque,
      decoder,
      encoder: encoderStem,
      ouvrirAtelier: async () => AtelierCharts.ouvrir(await this.modulePage),
    };
  }

  private verifier(pret: ImportPrepare): void {
    this.verification = new VerificationImport(pret, (extrait, chart) => {
      const contexte = new AudioContext({ sampleRate: 48_000 });
      const arreter = jouerExtrait(contexte, extrait, chart);
      return () => {
        arreter();
        void contexte.close();
      };
    });
  }

  /** Sépare un morceau entier, puis ouvre sa vérification. */
  private async importerMorceau(fichier: File): Promise<void> {
    this.ecranBibliotheque.importEnCours = true;
    this.morceauEnCours = true;
    this.erreur = null;
    this.avis = [];
    this.morceau = new ImportMorceau(this.outilsMorceau());
    try {
      // Avant de télécharger le modèle de Séparation.
      exigerNavigateur();
      const pret = await this.morceau.lancer(fichier);
      if (pret) {
        this.verifier(pret);
      }
    } catch (e) {
      this.erreur = e;
    }
    this.morceau = null;
    if (!this.verification) {
      this.morceauEnCours = false;
      this.ecranBibliotheque.importEnCours = false;
    }
  }

  private outilsMorceau(): OutilsMorceau {
    // La base du contenu ; en test, le réglage `contenu` donne aussi le manifeste d'un faux modèle.
    const contenu = async () => this.page.contenu ?? (await (this.configuration ??= lireConfiguration())).contenu;
    return {
      dejaImporte: async (morceau) => (await (await this.stockage).mixes()).find((m) => m.morceau === morceau)?.titre ?? null,
      decoder,
      webgpu,
      modele: async (precision, progres, signal) => {
        const manifeste = this.page.contenu
          ? ((await (await fetch(`${this.page.contenu}separation.json`)).json()) as ManifesteModele)
          : MODELE;
        const opfs = await navigator.storage.getDirectory();
        return chargerModele(enPrecision(manifeste, precision), `${await contenu()}modeles/`, { opfs, signal }, progres);
      },
      separer: separerHorsFil,
      reechantillonner,
      preparer: async (lanes, { titre, artiste, morceau }) => preparerLanes(lanes, titre, artiste, await this.outilsImport(), morceau),
      tags: lireTags,
      maintenant: () => performance.now(),
    };
  }

  /** Un Import à la fois, quelle que soit sa source ; aucune Partie pendant ce temps. */
  private async installer(nom: string, importation: (bibliotheque: Bibliotheque) => Promise<ResultatImport>): Promise<void> {
    if (this.ecranBibliotheque.importEnCours) {
      return;
    }
    this.ecranBibliotheque.importEnCours = true;
    this.erreur = null;
    this.avis = [];
    this.attente = nom;
    try {
      const bibliotheque = await this.bibliotheque;
      const { entree, doublon, persistant } = await importation(bibliotheque);
      await this.rafraichir();
      this.ecranBibliotheque.choisir(entree.empreinte);
      this.avis = [
        ...(doublon ? [unAvis("bibliotheque.avis.doublon", { titre: entree.titre || nom })] : []),
        ...(persistant ? [] : [unAvis("bibliotheque.avis.nonPersistant")]),
      ];
    } catch (e) {
      this.erreur = e;
    } finally {
      this.attente = null;
      this.ecranBibliotheque.importEnCours = false;
    }
  }

  /** Notes entrées dans le highway depuis le début de la Partie (mode test). */
  get notesRendues(): number {
    return this.session?.scene.notesRendues ?? 0;
  }

  /** Une frame, à l'instant `maintenant` de requestAnimationFrame (ms). */
  frame(maintenant: number): void {
    const dt = this.precedente === null ? 0 : maintenant - this.precedente;
    this.precedente = maintenant;
    const s = this.session;
    if (s && this.ecran === "partie" && s.veille.frame(maintenant, s.partie.enPause || (s.decompte?.enAttente ?? false))) {
      this.sansSortie();
    } else if (s && this.ecran === "partie") {
      if (dt > 0) {
        this.mesure.ajouter(dt);
      }
      if (s.partie.enPause) {
        // La reprise donne le Play : il n'y a plus rien à attendre.
        s.decompte?.partir();
      } else if (s.decompte?.avancer(dt)) {
        this.jouer(s);
      }
      const tick = s.partie.tick();
      s.hud.maj(tick.resultats, s.partie.etat, { dt, temps: tick.temps, pause: s.partie.enPause });
      s.bilan.maj(tick.resultats, s.partie.etat);
      s.lumiere.maj(this.appareils.actif, s.partie.etat);
      const etat = s.pilote.etat(tick, s.partie.etat);
      if (etat) {
        s.scene.frame(etat, maintenant / 1000);
      }
      this.lireLaProchaine(s);
      if (tick.vientDeFinir) {
        s.debrancher();
        this.page.finie();
        this.ecran = "fin";
        this.finieA = performance.now();
        const partie = crypto.randomUUID();
        this.enchainement?.finie({ partie, bilan: s.bilan.vue(), courbe: s.bilan.courbe });
        void this.garderPartie(s, partie, this.enchainement?.passage(crypto.randomUUID(), Date.now()) ?? null);
        const suivante = this.enchainement?.suivante();
        if (suivante) {
          void this.demarrer(suivante, { transition: true });
        }
      }
    }
    this.extrait.vouloir(this.mixDeLExtrait());
    if (this.ecran === "partie") {
      const pause = this.session?.partie.enPause ?? false;
      // Le clavier reste au moteur pendant la pause : ses touches de menu passent par `clavier`.
      this.session?.aiguillage.mettreEnPause(pause && this.appareils.actif.type !== "clavier");
      if (pause) {
        this.navigation.tick();
      }
      this.page.rendre();
    } else if (this.ecran !== "transition") {
      // En transition, la dernière image de la Partie finie reste à l'écran.
      this.navigation.tick();
      this.page.signal(this.etatDuSignal(), dt / 1000);
    }
    this.page.afficher(this.vue());
  }

  /** L'Empreinte du Mix dont l'Extrait doit jouer : le Mix choisi, dans les menus, hors d'un Import. */
  private mixDeLExtrait(): string | null {
    if (this.ecran !== "menu" && this.ecran !== "reglages" && this.ecran !== "playlists") {
      return null;
    }
    const { choisi, importEnCours } = this.ecranBibliotheque.vue();
    return importEnCours || this.ecranBibliotheque.aTelecharger() !== null ? null : choisi;
  }

  private etatDuSignal(): EtatSignal {
    const { ecran } = this;
    const formulaire = ecran === "reglages" || ecran === "playlists" || this.ecranBibliotheque.vue().mixes.length === 0;
    return {
      mode: ecran === "titre" || ecran === "fin" ? ecran : formulaire ? "reglages" : "liste",
      echantillons: this.extrait.lire(),
      son: this.extrait.joue !== null,
      courbe: (ecran === "fin" && (this.enchainement?.courbe ?? this.session?.bilan.courbe)) || SANS_COURBE,
    };
  }

  /**
   * Harnais des tests Playwright : les commandes `mots` d'un script (8 mots chacun), datées en
   * Output Clock depuis le Play du script, recalées sur la Partie en cours une fois qu'elle joue.
   * Renvoie le nombre de commandes refusées par la file.
   */
  async scripter(mots: number[]): Promise<number> {
    const moteur = this.moteur;
    if (!moteur) {
      throw new Error("no Partie");
    }
    let snap = moteur.snapshot();
    while (snap?.state !== F.STATE_PLAYING) {
      await new Promise(requestAnimationFrame);
      snap = moteur.snapshot();
    }
    // Le script joue depuis l'Output Clock 0, où commence le Pre-roll : sa Song Position y vaut −PREROLL.
    const decalage = snap.outputClock - snap.songPosition - PREROLL;
    const messages = Int32Array.from(mots);
    const vue = new DataView(messages.buffer);
    for (let debut = 0; debut < messages.length; debut += F.MOTS_COMMANDE) {
      const at = debut * 4 + 8;
      vue.setFloat64(at, vue.getFloat64(at, true) + decalage, true);
    }
    return moteur.envoyerMessages(messages);
  }

  /** Harnais des tests Playwright : l'Enregistrement de la Partie en cours jusqu'ici, compressé. */
  enregistrementEnCours(): Uint8Array | null {
    return this.session ? encoderEnregistrement(this.session.partie.enregistrement()) : null;
  }

  /** Lit et décode le Mix de `demande`, et son Chart, sans toucher à la Partie en cours. */
  private async lire(moteur: MoteurWeb, demande: DemandePartie): Promise<MixLu> {
    const fichiers = await (await this.bibliotheque).fichiers(demande.empreinte);
    const fichierChart = fichiers.get(fichierDuChart(DIFFICULTES[demande.difficulte - 1]));
    if (!fichierChart) {
      throw new ErreurJoueur("erreurs.partie.chartManquant", { difficulte: DIFFICULTES[demande.difficulte - 1], titre: demande.titre });
    }
    const message = await moteur.lireMix(fichiers, demande.difficulte);
    return { message, chart: new Uint8Array(await fichierChart.arrayBuffer()) };
  }

  /** Vers la fin du Mix de `s`, lit d'avance le suivant de la Playlist, une fois. */
  private lireLaProchaine(s: Session): void {
    const demande = this.enchainement?.prochaine;
    if (!demande || !this.moteur || this.avance?.demande === demande || s.partie.position < s.frames - AVANCE_LECTURE) {
      return;
    }
    const mix = this.lire(this.moteur, demande);
    // Un échec se dit au lancement de cette Partie, pas pendant celle-ci.
    mix.catch(() => {});
    this.avance = { demande, mix };
  }

  /** Lance la Partie de `demande` : relancée (`recommence`), ou la suivante d'une Playlist
   * (`transition`) ; celle qui vient de finir reste alors à l'écran jusqu'à ce que la nouvelle soit prête. */
  private async demarrer(demande: DemandePartie, { recommence = false, transition = false } = {}): Promise<void> {
    clearTimeout(this.poseTelechargement);
    this.ecran = transition ? "transition" : "chargement";
    this.erreur = null;
    try {
      // L'AudioContext est créé dans le geste de l'utilisateur (le clic sur Jouer).
      const moteur = (this.moteur ??= await MoteurWeb.creer(`${this.base}rro_web.wasm`));
      const reglages = this.page.reglages;
      moteur.setOffsets(reglages.offsets);
      moteur.setVolume(reglages.volume);
      const { message, chart } = await (this.avance?.demande === demande ? this.avance.mix : this.lire(moteur, demande));
      const framesMix = await moteur.chargerMix(message);
      const modulePage = await this.modulePage;
      const juge = JugePage.creer(modulePage, chart, demande.difficulte, framesMix);
      const notes = juge.notes();
      const scene = this.page.scene(timelineDePage(notes, juge.zones(), juge.markers()), moteur.enveloppes, recommence || this.enchainement !== null);
      const partie = new Partie(moteur, juge);
      const aiguillage = new AiguillagePlatine(moteur, this.navigation);
      const debrancherAppareil = this.appareils.brancher(aiguillage);
      const arreterPause = ecouterPause(window, () => partie.basculerPause());
      const lumiere = new LumiereEuphoria();
      const session: Session = {
        demande,
        frames: framesMix,
        partie,
        juge,
        scene,
        hud: new Hud(),
        bilan: new Bilan(),
        pilote: new PiloteDePartie(),
        decompte: this.enchainement ? new Decompte(premiereNote(notes)) : null,
        veille: new VeilleSortieSon(moteur),
        lumiere,
        aiguillage,
        debrancher: () => {
          debrancherAppareil();
          this.brancherMenu();
          arreterPause();
          lumiere.eteindre();
        },
      };
      this.liberer();
      this.avance = null;
      this.session = session;
      this.mesure.reinitialiser();
      this.debug = null;
      // Le bouton Jouer garderait le focus : Espace (Euphoria) le cliquerait.
      (document.activeElement as HTMLElement | null)?.blur();
      this.ecran = "partie";
      if (transition && document.hidden) {
        // La Partie part d'elle-même : dans un onglet caché, elle attend le joueur en pause.
        partie.pause();
      } else if (!session.decompte) {
        this.jouer(session);
      }
    } catch (e) {
      this.liberer();
      this.moteur?.fermer();
      this.erreur = e;
      this.ecran = this.retour();
    }
  }

  /** Donne le Play à la Partie de `session`. */
  private jouer(session: Session): void {
    // Sans sortie son reconnue, l'AudioContext ne démarre pas : la Partie resterait figée.
    void this.moteur?.play().then(
      () => this.session === session && session.veille.contexteMuet() && this.sansSortie(),
      () => this.session === session && this.sansSortie(),
    );
  }

  /** Garde le score et l'Enregistrement d'une Partie finie d'identifiant `partie`, puis le Passage de Playlist qu'elle termine. */
  private async garderPartie(s: Session, partie: string, passage: PassagePlaylist | null): Promise<void> {
    const etat = s.partie.etat;
    if (etat === null) {
      return;
    }
    try {
      const stockage = await this.stockage;
      await stockage.enregistrerPartie(
        { partie, empreinteChart: s.demande.empreinteChart, score: etat.score, finieLe: Date.now() },
        encoderEnregistrement(s.partie.enregistrement()),
      );
      if (passage) {
        await stockage.enregistrerPassage(passage);
      }
      await this.rafraichir();
    } catch (e) {
      this.erreur = new ErreurJoueur("erreurs.partie.scoreNonGarde", { cause: e });
    }
  }

  /** La sortie son ne joue pas : retour au menu avec le message. */
  private sansSortie(): void {
    this.fermer();
    this.ecran = this.retour();
    this.erreur = ERREUR_SANS_SORTIE;
  }

  private ouvrirReglages(): void {
    this.ecranReglages?.fermerCalibration();
    const ecran = new EcranReglages(
      this.page.reglages,
      null,
      STOCKAGE_INCONNU,
      this.sauvegarde,
      this.appareils,
      this.xbox,
      this.wii,
      this.ps3,
      () => this.page.netteteAuto(),
    );
    this.ecranReglages = ecran;
    this.ecran = "reglages";
    void Promise.all([dispositionDuClavier(), etatDuStockage()]).then(([disposition, stockage]) =>
      ecran.maj(disposition, stockage),
    );
  }

  private fermerReglages(): void {
    this.ecranReglages?.fermerCalibration();
    this.ecranReglages = null;
    if (this.ecran === "reglages") {
      this.ecran = "menu";
    }
  }

  /** Arrête la Partie en cours et libère son Mix et son Judge. */
  private fermer(): void {
    if (this.session) {
      this.session.debrancher();
      this.liberer();
      this.moteur?.fermer();
    }
  }

  /** Libère la Partie et le Judge de la session, déjà débranchée, sans toucher au moteur. */
  private liberer(): void {
    this.session?.partie.detruire();
    this.session?.juge.liberer();
    this.session = null;
  }

  private vue(): VueJeu {
    const s = this.session;
    return {
      ecran: this.ecran,
      bibliotheque: this.ecranBibliotheque.vue(),
      verification: this.verification?.vue() ?? null,
      mixJson: this.mixJson && { titre: this.mixJson.titre, artiste: this.mixJson.artiste, deja: this.mixJson.deja },
      attente: this.attente,
      morceau: this.morceau?.vue() ?? null,
      hud: (s?.hud ?? new Hud()).vue(),
      decompte: s?.decompte?.chiffre(s.partie.position) ?? null,
      pause: this.ecran === "partie" && (s?.partie.enPause ?? false),
      bilan: (s?.bilan ?? new Bilan()).vue(),
      debug: this.page.debug ? this.vueDebug() : null,
      reglages: this.ecranReglages?.vue() ?? null,
      playlists: this.ecranPlaylists.vue(),
      enchainement: this.enchainement?.vue() ?? null,
      lancementPlaylist: this.lancementPlaylist,
      erreur: this.erreur === null ? "" : texteErreur(this.erreur),
      avis: this.avis,
    };
  }

  private vueDebug(): VueDebug {
    if (this.debug === null || ++this.framesDebug >= FRAMES_DEBUG) {
      this.framesDebug = 0;
      const { faites, total } = this.page.baisses();
      const ms = (p: number) => (this.mesure.frames === 0 ? "–" : this.mesure.centile(p).toFixed(1));
      this.debug = {
        p50: ms(0.5),
        p99: ms(0.99),
        auDela: `${this.mesure.auDela} / ${this.mesure.frames}`,
        jetes: String(this.session?.partie.evenementsJetes ?? 0),
        baisses: `${faites} / ${total}`,
        appareil: this.appareils.actif.mesures?.() ?? "",
      };
    }
    return this.debug;
  }
}

/** Donne `octets` au joueur, en téléchargement, sous le nom `nom`. */
function telecharger(octets: Uint8Array, nom: string): void {
  const url = URL.createObjectURL(new Blob([octets as Uint8Array<ArrayBuffer>], { type: "application/zip" }));
  const lien = document.createElement("a");
  lien.href = url;
  lien.download = nom;
  lien.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
