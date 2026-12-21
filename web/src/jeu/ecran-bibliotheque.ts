// L'écran de Bibliothèque (PRD M16, ticket 5), qui remplace le menu de M14 : les Mix importés, triés
// par titre puis par artiste (deux Mix de même titre se distinguent par leur date d'import), avec
// leurs Difficultés et le meilleur score de chacune, retrouvé par son Empreinte de Chart. Jouer lance
// le Mix choisi à sa Difficulté, la plus difficile par défaut. Supprimer demande confirmation.
//
// L'écran ne lit rien lui-même : le jeu lui passe les entrées et les scores du stockage (`charger`),
// et fait les imports et les suppressions.
//
// Les Mix livrés (PRD M17, ticket 3) : le jeu passe aussi le manifeste, fusionné avec les entrées. Un
// Mix livré pas encore téléchargé est listé avec sa taille et ses meilleurs scores, retrouvés par les
// Empreintes de Chart du manifeste ; choisi, il est à télécharger (`aTelecharger`) et ne se joue
// qu'une fois téléchargé. Le supprimer ne vide que son cache : il reste listé.

import { collateur, langue } from "../i18n/i18n.svelte";
import { attribuerLanes } from "../import/choix-stems";
import type { Langue } from "../i18n/langues";
import { DIFFICULTES } from "../moteur/chargement";
import type { Licence } from "../bibliotheque/licence";
import type { MixLivre } from "../distribution/manifeste";
import type { MixDisponible } from "./ecran-playlists";
import type { EntreeBibliotheque, Score } from "../sauvegarde/stockage";

/** Une Difficulté d'un Mix de la liste. */
export interface DifficulteBibliotheque {
  /** 1 à 5 : Beginner à Expert. */
  code: number;
  /** Le nom affiché de la Difficulté. */
  nom: string;
  /** Le meilleur score de son Empreinte de Chart, `null` sans Partie finie. */
  meilleur: number | null;
}

/** Une ligne de la liste. */
export interface LigneBibliotheque {
  empreinte: string;
  titre: string;
  artiste: string;
  /** L'auteur et la licence du Mix, pour l'attribution (PRD M17), `null` s'il n'en a pas. */
  licence: Licence | null;
  /** La date d'import, écrite dans la langue de l'interface ; vide pour un Mix livré. */
  importeLe: string;
  /** Un Mix livré avec le jeu. */
  livre: boolean;
  /** Ses fichiers sont dans l'OPFS : faux pour un Mix livré pas encore téléchargé. */
  telecharge: boolean;
  /** La taille à télécharger, écrite dans la langue de l'interface ; vide une fois téléchargé. */
  taille: string;
  /** De la plus facile à la plus difficile. */
  difficultes: DifficulteBibliotheque[];
}

export interface VueBibliotheque {
  mixes: LigneBibliotheque[];
  /** L'Empreinte du Mix choisi. */
  choisi: string | null;
  difficulte: number | null;
  jouer: boolean;
  /** Le Mix dont la suppression attend confirmation ; pour un Mix livré, elle vide son cache. */
  suppression: { empreinte: string; titre: string; livre: boolean } | null;
  /** Le Mix livré en cours de téléchargement. */
  telechargement: { empreinte: string; pourcent: number } | null;
  /** Les trois fichiers d'un Import de Stems, avec la Lane de chacun (#11). */
  stems: { nom: string; lane: number }[] | null;
  /** Un Import tourne : un seul à la fois, et aucune Partie pendant ce temps. */
  importEnCours: boolean;
}

/** Ce qu'il faut pour lancer une Partie. */
export interface DemandePartie {
  /** L'Empreinte du Mix : ses fichiers sont dans l'OPFS, sous `mixes/<empreinte>/`. */
  empreinte: string;
  titre: string;
  /** 1 à 5 : Beginner à Expert. */
  difficulte: number;
  /** La clé du score de la Partie. */
  empreinteChart: string;
}

export interface OptionsEcranBibliotheque {
  /** Le fuseau horaire des dates (IANA) ; celui du navigateur par défaut. */
  fuseau?: string;
}

/** Nom affiché d'une Difficulté : son nom, avec une majuscule. */
const nom = (n: string) => n[0].toUpperCase() + n.slice(1);

/** Comparaison des titres et des artistes, sans la casse ni les accents, dans la langue de l'interface. */
const comparer = (a: string, b: string) => collateur().compare(a, b);

const MO = 1024 * 1024;

/** Un Mix de la liste : une entrée de la Bibliothèque, ou un Mix livré pas encore téléchargé. */
interface Element {
  entree: EntreeBibliotheque;
  livre: boolean;
  telecharge: boolean;
  /** En octets, pour un Mix livré pas encore téléchargé. */
  taille: number | null;
}
export class EcranBibliotheque {
  private readonly fuseau: string | undefined;
  private dates: { langue: Langue; format: Intl.DateTimeFormat } | null = null;
  private tailles: { langue: Langue; format: Intl.NumberFormat } | null = null;
  /** La langue des dates et des tailles de `lignes`. */
  private langueDesLignes: Langue | null = null;
  private elements: Element[] = [];
  private lignes: LigneBibliotheque[] = [];
  private choisi: Element | null = null;
  private difficulte: number | null = null;
  private suppression: Element | null = null;
  private telechargement: VueBibliotheque["telechargement"] = null;
  private stems: { fichier: File; lane: number }[] | null = null;
  importEnCours = false;

  constructor(options: OptionsEcranBibliotheque = {}) {
    this.fuseau = options.fuseau;
  }

  /**
   * Les entrées de la Bibliothèque, tous les scores et les Mix livrés du manifeste ; le Mix choisi le
   * reste s'il y est encore.
   */
  charger(entrees: readonly EntreeBibliotheque[], scores: readonly Score[], livres: readonly MixLivre[] = []): void {
    const meilleurs = new Map<string, number>();
    for (const s of scores) {
      meilleurs.set(s.empreinteChart, Math.max(s.score, meilleurs.get(s.empreinteChart) ?? -Infinity));
    }
    const presentes = new Set(entrees.map((e) => e.empreinte));
    this.elements = [
      ...entrees.map((entree) => ({ entree, livre: entree.origine === "livre", telecharge: true, taille: null })),
      ...livres
        .filter((l) => !presentes.has(l.empreinte))
        .map((l) => ({
          entree: { empreinte: l.empreinte, titre: l.titre, artiste: l.artiste, licence: l.licence, charts: l.charts, importeLe: 0, origine: "livre" as const },
          livre: true,
          telecharge: false,
          taille: l.taille,
        })),
    ].sort(
      ({ entree: a }, { entree: b }) => comparer(a.titre, b.titre) || comparer(a.artiste, b.artiste) || a.importeLe - b.importeLe,
    );
    this.lignes = this.elements.map(({ entree: e, livre, telecharge, taille }) => ({
      empreinte: e.empreinte,
      titre: e.titre,
      artiste: e.artiste,
      licence: e.licence ?? null,
      importeLe: livre ? "" : this.date(e.importeLe),
      livre,
      telecharge,
      taille: taille === null ? "" : this.taille(taille),
      difficultes: e.charts
        .map((c) => ({ code: DIFFICULTES.indexOf(c.difficulte as (typeof DIFFICULTES)[number]) + 1, nom: nom(c.difficulte), meilleur: meilleurs.get(c.empreinteChart) ?? null }))
        .filter((d) => d.code > 0)
        .sort((a, b) => a.code - b.code),
    }));
    this.langueDesLignes = langue();
    const choisi = this.choisi && this.element(this.choisi.entree.empreinte);
    if (choisi) {
      this.choisi = choisi;
    } else {
      this.choisi = null;
      this.difficulte = null;
    }
    const suppression = this.suppression && this.element(this.suppression.entree.empreinte);
    this.suppression = suppression?.telecharge ? suppression : null;
  }

  /** Choisit le Mix `empreinte`, à sa Difficulté la plus difficile. */
  choisir(empreinte: string): void {
    const element = this.element(empreinte);
    if (element) {
      this.choisi = element;
      this.difficulte = this.ligne(empreinte)?.difficultes.at(-1)?.code ?? null;
    }
  }

  choisirDifficulte(code: number): void {
    if (this.choisi && this.ligne(this.choisi.entree.empreinte)?.difficultes.some((d) => d.code === code)) {
      this.difficulte = code;
    }
  }

  demanderSuppression(empreinte: string): void {
    const element = this.element(empreinte);
    this.suppression = element?.telecharge ? element : null;
  }

  annulerSuppression(): void {
    this.suppression = null;
  }

  /** L'Empreinte du Mix à supprimer, une fois confirmée, ou `null` sans demande en cours. */
  confirmerSuppression(): string | null {
    const empreinte = this.suppression?.entree.empreinte ?? null;
    this.suppression = null;
    return empreinte;
  }

  /** L'Empreinte du Mix choisi s'il est un Mix livré pas encore téléchargé, sinon `null`. */
  aTelecharger(): string | null {
    return this.choisi && !this.choisi.telecharge ? this.choisi.entree.empreinte : null;
  }

  /** Le téléchargement du Mix livré `empreinte` a reçu `recus` octets sur `total`. */
  progression(empreinte: string, recus: number, total: number): void {
    this.telechargement = { empreinte, pourcent: total > 0 ? Math.floor((100 * recus) / total) : 0 };
  }

  finTelechargement(): void {
    this.telechargement = null;
  }

  /** Les trois fichiers choisis, chacun avec la Lane que son nom suggère. */
  choisirStems(fichiers: readonly File[]): void {
    const lanes = attribuerLanes(fichiers.map((f) => f.name));
    this.stems = fichiers.map((fichier, i) => ({ fichier, lane: lanes[i] }));
  }

  /** Donne la Lane `lane` au fichier `i` ; celui qui l'avait prend la sienne. */
  choisirLane(i: number, lane: number): void {
    const choisi = this.stems?.[i];
    const autre = this.stems?.find((s) => s.lane === lane);
    if (choisi && autre) {
      autre.lane = choisi.lane;
      choisi.lane = lane;
    }
  }

  annulerStems(): void {
    this.stems = null;
  }

  /** Les fichiers à importer, dans l'ordre des Lanes, ou `null` sans choix en cours. */
  confirmerStems(): File[] | null {
    const stems = this.stems;
    this.stems = null;
    return stems && [...stems].sort((a, b) => a.lane - b.lane).map((s) => s.fichier);
  }

  /** Les Mix de la liste, pour l'écran des Playlists (PRD M17, ticket 7). */
  disponibles(): MixDisponible[] {
    return this.elements.map(({ entree: e, livre, telecharge }) => ({
      empreinte: e.empreinte,
      titre: e.titre,
      artiste: e.artiste,
      charts: e.charts,
      livre,
      telecharge,
    }));
  }

  /** La Partie à lancer, ou `null` sans Mix choisi, ou s'il n'est pas encore téléchargé. */
  demande(): DemandePartie | null {
    const choisi = this.choisi?.telecharge ? this.choisi.entree : null;
    if (!choisi || this.difficulte === null || this.importEnCours) {
      return null;
    }
    const chart = choisi.charts.find((c) => c.difficulte === DIFFICULTES[this.difficulte! - 1]);
    return chart ? { empreinte: choisi.empreinte, titre: choisi.titre, difficulte: this.difficulte, empreinteChart: chart.empreinteChart } : null;
  }

  /** Une date d'import, dans la langue de l'interface. */
  private date(instant: number): string {
    const l = langue();
    if (this.dates?.langue !== l) {
      this.dates = { langue: l, format: new Intl.DateTimeFormat(l, { dateStyle: "short", timeStyle: "short", timeZone: this.fuseau }) };
    }
    return this.dates.format.format(instant);
  }

  /** Une taille en octets, en mégaoctets dans la langue de l'interface (« 1,3 Mo », « 1.3 MB »). */
  private taille(octets: number): string {
    const l = langue();
    if (this.tailles?.langue !== l) {
      this.tailles = {
        langue: l,
        format: new Intl.NumberFormat(l, { style: "unit", unit: "megabyte", minimumFractionDigits: 1, maximumFractionDigits: 1 }),
      };
    }
    return this.tailles.format.format(octets / MO);
  }

  /** Les lignes, leurs dates et leurs tailles réécrites si la langue a changé depuis le chargement. */
  private lignesDansLaLangue(): LigneBibliotheque[] {
    if (this.langueDesLignes !== langue()) {
      this.lignes = this.lignes.map((l, i) => {
        const { entree, livre, taille } = this.elements[i];
        return { ...l, importeLe: livre ? "" : this.date(entree.importeLe), taille: taille === null ? "" : this.taille(taille) };
      });
      this.langueDesLignes = langue();
    }
    return this.lignes;
  }

  vue(): VueBibliotheque {
    return {
      mixes: this.lignesDansLaLangue(),
      choisi: this.choisi?.entree.empreinte ?? null,
      difficulte: this.difficulte,
      jouer: this.demande() !== null,
      suppression: this.suppression && {
        empreinte: this.suppression.entree.empreinte,
        titre: this.suppression.entree.titre,
        livre: this.suppression.livre,
      },
      telechargement: this.telechargement,
      stems: this.stems?.map((s) => ({ nom: s.fichier.name, lane: s.lane })) ?? null,
      importEnCours: this.importEnCours,
    };
  }

  private element(empreinte: string): Element | undefined {
    return this.elements.find((e) => e.entree.empreinte === empreinte);
  }

  private ligne(empreinte: string): LigneBibliotheque | undefined {
    return this.lignes.find((l) => l.empreinte === empreinte);
  }
}
