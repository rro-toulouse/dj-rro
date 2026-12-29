// Ce que l'interface en Svelte affiche (PRD M14, ticket 4) : des vues toutes prêtes, calculées par
// la page (main.ts) à partir du menu, du Judge et de la mesure des frames, et les actions qu'elle
// renvoie à la page.

import type { ExamenMix } from "../bibliotheque/bibliotheque";
import type { VueMorceau } from "../import/import-morceau";
import type { VueVerification } from "../import/verification";
import type { VueReglages } from "./ecran-reglages";
import type { VueBilan, VueHud } from "./hud";
import type { Action } from "./mapping";
import type { VueBibliotheque } from "./ecran-bibliotheque";
import type { VuePlaylists } from "./ecran-playlists";
import type { VueEnchainement } from "./enchainement";
import type { Avis } from "./avis";

/** La saisie avant l'ajout d'un mix.json : le titre, l'artiste, et si le Mix est déjà là. */
export type VueMixJson = ExamenMix;

/** `titre` : l'écran titre ; `menu` : l'écran de Bibliothèque, le choix du Mix ; `reglages` : l'écran des réglages ; `playlists` : l'écran des
 * Playlists ; `chargement` : le Mix se charge ; `partie` : le HUD (et la pause) ; `transition` : entre deux
 * Parties d'une Playlist, la dernière image du Highway et le HUD restent le temps de passer à la suivante ; `fin` : l'écran de fin, ou le récapitulatif d'une Playlist. */
export type Ecran = "titre" | "menu" | "reglages" | "playlists" | "chargement" | "partie" | "transition" | "fin";

/** L'overlay de debug : temps de frame et Engine Events jetés, en texte. */
export interface VueDebug {
  p50: string;
  p99: string;
  /** Frames au-delà de 16,7 ms, sur le nombre de frames. */
  auDela: string;
  jetes: string;
  /** Les étapes de qualité lâchées, sur celles qui peuvent l'être (ADR 0022). */
  baisses: string;
  /** Les mesures de l'Input Device actif (latence et cadence de la platine Xbox), vide sans mesure. */
  appareil: string;
}

export interface VueJeu {
  ecran: Ecran;
  bibliotheque: VueBibliotheque;
  verification: VueVerification | null;
  /** Le titre et l'artiste d'un mix.json à importer, avant son ajout. */
  mixJson: VueMixJson | null;
  /** Le nom du Mix dont l'Import ou la régénération tourne : un écran d'attente. */
  attente: string | null;
  /** L'Import d'un morceau, avant sa vérification (#14). */
  morceau: VueMorceau | null;
  hud: VueHud;
  /** Le chiffre du décompte avant la première Note, `null` hors de lui. */
  decompte: number | null;
  pause: boolean;
  bilan: VueBilan;
  /** `null` : pas d'overlay. */
  debug: VueDebug | null;
  /** `null` hors de l'écran des réglages. */
  reglages: VueReglages | null;
  playlists: VuePlaylists;
  /** La Playlist en cours de jeu, `null` hors d'une Playlist. */
  enchainement: VueEnchainement | null;
  /** Les Mix livrés d'une Playlist se téléchargent avant sa première Partie. */
  lancementPlaylist: boolean;
  erreur: string;
  /** Ce que le joueur doit savoir sans que ce soit une erreur : un import, un doublon, le nettoyage. */
  avis: Avis[];
}

export interface ActionsJeu {
  /** Quitte l'écran titre, dans le geste du joueur : les Extraits peuvent jouer. */
  entrer(): void;
  /** Le dossier d'un Mix à importer, par showDirectoryPicker() ; sans lui, par `<input webkitdirectory>`. */
  choisirDossier(): Promise<boolean>;
  dossierChoisi(liste: FileList): void;
  /** Un morceau entier à séparer (#14). */
  morceauChoisi(fichiers: FileList): void;
  confirmerMorceau(): void;
  annulerMorceau(): void;
  /** Régénère les Charts d'un Mix importé, par son Empreinte (#13). */
  regenererCharts(empreinte: string): void;
  /** La vérification d'un Import avant son ajout (#12) ; titre, artiste, ajout et annulation
   * valent aussi pour la saisie d'un mix.json. */
  saisirTitre(titre: string): void;
  saisirArtiste(artiste: string): void;
  changerBpm(bpm: number): void;
  ecouter(): void;
  arreterEcoute(): void;
  ajouterImport(): void;
  annulerImport(): void;
  /** Le Mix de la Bibliothèque à jouer, par son Empreinte. */
  choisirMix(empreinte: string): void;
  choisirDifficulte(code: number): void;
  /** Demande la suppression d'un Mix, à confirmer. */
  supprimerMix(empreinte: string): void;
  annulerSuppression(): void;
  /** Efface les fichiers du Mix ; ses scores restent. */
  confirmerSuppression(): void;
  jouer(): void;
  reprendre(): void;
  recommencer(): void;
  /** Retour au menu ; dans une Playlist, l'abandonne et revient à l'écran des Playlists. */
  quitter(): void;
  /** L'écran des Playlists (PRD M17, ticket 7), depuis le menu ; Retour y ramène. */
  ouvrirPlaylists(): void;
  fermerPlaylists(): void;
  /** Crée une Playlist vide et la choisit. */
  nouvellePlaylist(): void;
  choisirPlaylist(id: string): void;
  /** Renomme la Playlist choisie. */
  renommerPlaylist(nom: string): void;
  /** Ajoute un Mix à la fin de la Playlist choisie. */
  ajouterMixPlaylist(empreinte: string): void;
  /** Retire le Mix à la place `place` de la Playlist choisie. */
  retirerMixPlaylist(place: number): void;
  /** Échange le Mix à la place `place` avec son voisin : `-1` le monte, `1` le descend. */
  deplacerMixPlaylist(place: number, sens: -1 | 1): void;
  choisirDifficultePlaylist(code: number): void;
  /** Demande la suppression d'une Playlist, à confirmer. */
  supprimerPlaylist(id: string): void;
  annulerSuppressionPlaylist(): void;
  confirmerSuppressionPlaylist(): void;
  /** Télécharge les Mix livrés de la Playlist choisie, puis lance sa première Partie. */
  lancerPlaylist(): void;
  /** La page suivante du récapitulatif d'une Playlist, ou la précédente (`-1`). */
  tournerPage(pas: 1 | -1): void;
  /** L'écran des réglages, depuis le menu ; Échap ou Retour y ramènent. */
  ouvrirReglages(): void;
  fermerReglages(): void;
  /** La prochaine touche ira à `action` ; Échap annule. */
  capturerTouche(action: Action): void;
  toucheParDefaut(): void;
  /** De 0 à 100 %. */
  changerVolume(volume: number): void;
  /** « auto », « en » ou « fr » (PRD M18) : l'interface change de langue à chaud. */
  choisirLangue(langue: string): void;
  /** « auto », ou un niveau de netteté, pour la prochaine Partie. */
  choisirNettete(nettete: string): void;
  /** L'Input Device à rendre actif, par son id ; vide : automatique. */
  choisirInputDevice(valeur: string): void;
  /** Déclare (ou non) la manette `index` de l'API Gamepad comme platine Xbox 360 : il n'y en a qu'une. */
  declarerPlatineXbox(index: number, platine: boolean): void;
  /** Le sélecteur de WebHID pour la platine Wii, dans le geste du joueur (PRD M15, ticket 3). */
  choisirPlatineWii(): void;
  /** Le sélecteur de WebHID pour la platine PS3, dans le geste du joueur (ADR 0018). */
  choisirPlatinePs3(): void;
  /** « Calibrer » : l'écran guidé de la calibration de l'Input Device `id` s'il est connecté, sinon de l'actif
   * (PRD M15, ticket 4). */
  calibrerPlatine(id?: string): void;
  /** « Commencer » : la mesure de l'étape en cours. */
  commencerEtapeCalibration(): void;
  /** « Valider » : l'étape suivante, ou la calibration gardée. */
  validerEtapeCalibration(): void;
  /** Ferme l'écran guidé ; avant la fin, rien n'est gardé. */
  fermerCalibration(): void;
  /** L'export de la sauvegarde, avec les Mix importés si `basculerMixesExport(true)`. */
  exporterSauvegarde(): void;
  basculerMixesExport(avecMixes: boolean): void;
  /** Le zip d'une sauvegarde, à importer. */
  sauvegardeChoisie(zip: File): void;
  fusionnerSauvegarde(): void;
  /** « Remplacer tout » : demande la confirmation. */
  remplacerSauvegarde(): void;
  confirmerRemplacement(): void;
  annulerImportSauvegarde(): void;
}
