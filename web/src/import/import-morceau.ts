// L'Import d'un morceau entier (#14, ADR 0016) : sa durée est contrôlée avant tout calcul, puis le
// joueur confirme un morceau déjà importé, ou la Séparation sur le processeur sans WebGPU. Viennent le
// modèle, la Séparation, et la préparation de l'Import de ses trois Stems. Rien n'est écrit dans la
// Bibliothèque avant l'ajout.

import { ErreurJoueur } from "../i18n/erreurs";
import type { Precision } from "../separation/modele";
import type { Tags } from "./id3";
import { DUREE_MAX, DUREE_MIN, type Canaux, type ImportPrepare } from "./importer-stems";

/** La fréquence du modèle de Séparation. */
const FREQUENCE_MODELE = 44_100;
/** La durée de Séparation sur un processeur, rapportée à celle du morceau : large, 0,1 sur un i9. */
const DUREE_PROCESSEUR = 0.3;

export type Executeur = "webgpu" | "wasm";

export type VueMorceau =
  | { etape: "lecture" }
  | { etape: "dejaImporte"; titre: string }
  | { etape: "sansWebgpu"; minutes: number }
  | { etape: "modele"; pourcent: number }
  | { etape: "separation"; pourcent: number; restant: number | null }
  | { etape: "preparation" };

export interface OutilsMorceau {
  /** Le titre du Mix de la Bibliothèque tiré du morceau de ce SHA-256, ou `null`. */
  dejaImporte(morceau: string): Promise<string | null>;
  decoder(fichier: File, frequence: number): Promise<Canaux>;
  /** La précision du modèle sur WebGPU, ou `null` sans WebGPU. */
  webgpu(): Promise<Precision | null>;
  modele(precision: Precision, progres: (recus: number, total: number) => void, signal: AbortSignal): Promise<Map<string, ArrayBuffer>>;
  /** Les Lanes green, blue et red, à la fréquence de `morceau`. */
  separer(
    morceau: Canaux,
    modele: Map<string, ArrayBuffer>,
    executeur: Executeur,
    progres: (fait: number, total: number) => void,
    signal: AbortSignal,
  ): Promise<Canaux[]>;
  /** De 44,1 à 48 kHz. */
  reechantillonner(canaux: Canaux): Promise<Canaux>;
  preparer(lanes: Canaux[], meta: { titre: string; artiste: string; morceau: string }): Promise<ImportPrepare>;
  tags(fichier: File): Promise<Tags>;
  /** En millisecondes. */
  maintenant(): number;
}

async function sha256(fichier: File): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", await fichier.arrayBuffer()));
  return Array.from(h, (o) => o.toString(16).padStart(2, "0")).join("");
}

export class ImportMorceau {
  private etat: VueMorceau | null = null;
  private arret = new AbortController();
  /** La réponse à la question posée. */
  private repondre: ((oui: boolean) => void) | null = null;

  constructor(
    private readonly outils: OutilsMorceau,
    private readonly changement: () => void = () => {},
  ) {}

  vue(): VueMorceau | null {
    return this.etat;
  }

  confirmer(): void {
    this.repondre?.(true);
  }

  annuler(): void {
    this.arret.abort();
    this.repondre?.(false);
  }

  /** L'Import de `fichier`, prêt à être vérifié, ou `null` s'il est annulé. */
  async lancer(fichier: File): Promise<ImportPrepare | null> {
    this.arret = new AbortController();
    const { signal } = this.arret;
    try {
      const pret = await this.etapes(fichier, signal);
      if (pret && signal.aborted) {
        pret.annuler();
        return null;
      }
      return pret;
    } catch (e) {
      if (signal.aborted) return null;
      throw e;
    } finally {
      this.montrer(null);
    }
  }

  private montrer(etat: VueMorceau | null): void {
    this.etat = etat;
    this.changement();
  }

  private demander(etat: VueMorceau): Promise<boolean> {
    return new Promise((resolve) => {
      this.repondre = (oui) => {
        this.repondre = null;
        resolve(oui);
      };
      this.montrer(etat);
    });
  }

  private async etapes(fichier: File, signal: AbortSignal): Promise<ImportPrepare | null> {
    const { outils } = this;
    this.montrer({ etape: "lecture" });
    let morceau: Canaux;
    try {
      morceau = await outils.decoder(fichier, FREQUENCE_MODELE);
    } catch (e) {
      throw new ErreurJoueur("erreurs.import.illisible", { fichier: fichier.name, detail: e instanceof Error ? e.message : String(e) });
    }
    const duree = morceau.gauche.length / FREQUENCE_MODELE;
    if (duree < DUREE_MIN) throw new ErreurJoueur("erreurs.import.tropCourt", { fichier: fichier.name });
    if (duree > DUREE_MAX) throw new ErreurJoueur("erreurs.import.tropLong", { fichier: fichier.name });

    const empreinte = await sha256(fichier);
    const titreConnu = await outils.dejaImporte(empreinte);
    if (signal.aborted) return null;
    if (titreConnu !== null && !(await this.demander({ etape: "dejaImporte", titre: titreConnu }))) return null;

    const webgpu = await outils.webgpu();
    if (signal.aborted) return null;
    const minutes = Math.ceil((duree * DUREE_PROCESSEUR) / 60);
    if (!webgpu && !(await this.demander({ etape: "sansWebgpu", minutes }))) return null;

    this.montrer({ etape: "modele", pourcent: 0 });
    const modele = await outils.modele(
      webgpu ?? "fp16", // sur le processeur, le plus petit
      (recus, total) => this.montrer({ etape: "modele", pourcent: Math.floor((100 * recus) / total) }),
      signal,
    );
    if (signal.aborted) return null;

    this.montrer({ etape: "separation", pourcent: 0, restant: null });
    const debut = outils.maintenant();
    const lanes = await outils.separer(
      morceau,
      modele,
      webgpu ? "webgpu" : "wasm",
      (fait, total) => {
        const restant = Math.round(((outils.maintenant() - debut) * (total - fait)) / fait / 1000);
        this.montrer({ etape: "separation", pourcent: Math.floor((100 * fait) / total), restant });
      },
      signal,
    );
    if (signal.aborted) return null;

    this.montrer({ etape: "preparation" });
    const reechantillonnees: Canaux[] = [];
    for (const lane of lanes) reechantillonnees.push(await outils.reechantillonner(lane));
    const tags = await outils.tags(fichier);
    if (signal.aborted) return null;
    return outils.preparer(reechantillonnees, {
      titre: tags.titre ?? fichier.name.replace(/\.[^.]*$/, ""),
      artiste: tags.artiste ?? "",
      morceau: empreinte,
    });
  }
}
