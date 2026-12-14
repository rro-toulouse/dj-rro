// L'export et l'import de la sauvegarde depuis l'écran des réglages (PRD M16, ticket 6). L'export
// prend, au choix, les Mix importés. L'import d'un profil vierge se fait tout de suite ; dans un
// profil non vierge, le joueur choisit entre la fusion (par défaut) et « Remplacer tout », qui
// demande une confirmation. Le zip et l'écriture sont dans src/sauvegarde/archive.ts.

import { texteErreur } from "../i18n/erreurs";
import { message, type Message } from "../i18n/message";
import type { ModeImport, SauvegardeLue } from "../sauvegarde/archive";

/** Ce que le flux demande au jeu. */
export interface OperationsSauvegarde {
  /** Construit le zip et le donne au joueur. */
  exporter(avecMixes: boolean): Promise<void>;
  lire(zip: Blob): Promise<SauvegardeLue>;
  vierge(): Promise<boolean>;
  /** Écrit la sauvegarde dans le profil ; renvoie les messages pour le joueur. */
  appliquer(lue: SauvegardeLue, mode: ModeImport): Promise<string[]>;
}

/** `repos` ; `occupe` : un export ou un import en cours ; `choix` : fusion ou « Remplacer tout » ;
 * `confirmation` : « Remplacer tout » attend sa confirmation. */
export type EtapeSauvegarde = "repos" | "occupe" | "choix" | "confirmation";

export interface VueSauvegarde {
  etape: EtapeSauvegarde;
  /** Exporter les Mix importés. */
  avecMixes: boolean;
  /** Où en est l'export ou l'import, dans le catalogue `reglages` (PRD M18). */
  message: Message | null;
  /** Les lignes que l'import ajoute au message : sections ignorées, Mix non restaurés. */
  details: string[];
  erreur: string;
}

/** Ce qu'un export ou un import dit au joueur une fois fini. */
interface Compte {
  message: Message | null;
  details: string[];
}

export class FluxSauvegarde {
  private etape: EtapeSauvegarde = "repos";
  private avecMixes = false;
  private message: Message | null = null;
  private details: string[] = [];
  /** L'erreur de la dernière opération, traduite à l'affichage ; `null` sans erreur. */
  private erreur: unknown = null;
  /** La sauvegarde lue qui attend le choix du joueur. */
  private enAttente: SauvegardeLue | null = null;

  constructor(private readonly operations: OperationsSauvegarde) {}

  vue(): VueSauvegarde {
    return {
      etape: this.etape,
      avecMixes: this.avecMixes,
      message: this.message,
      details: this.details,
      erreur: this.erreur === null ? "" : texteErreur(this.erreur),
    };
  }

  basculerMixes(avecMixes: boolean): void {
    this.avecMixes = avecMixes;
  }

  async exporter(): Promise<void> {
    if (this.etape !== "repos") {
      return;
    }
    await this.occuper(message("reglages.sauvegarde.exportEnCours"), async () => {
      await this.operations.exporter(this.avecMixes);
      return { message: message("reglages.sauvegarde.exportee"), details: [] };
    });
  }

  /** Lit la sauvegarde `zip` : l'importe dans un profil vierge, sinon demande le mode. */
  async choisir(zip: Blob): Promise<void> {
    if (this.etape === "occupe") {
      return;
    }
    this.enAttente = null;
    await this.occuper(message("reglages.sauvegarde.lecture"), async () => {
      const lue = await this.operations.lire(zip);
      if (await this.operations.vierge()) {
        return this.appliquer(lue, "fusion");
      }
      this.enAttente = lue;
      return { message: null, details: [] };
    });
    if (this.enAttente) {
      this.etape = "choix";
      this.message = message("reglages.sauvegarde.choix");
    }
  }

  async fusionner(): Promise<void> {
    await this.importer("fusion");
  }

  remplacerTout(): void {
    if (this.etape === "choix") {
      this.etape = "confirmation";
      this.message = message("reglages.sauvegarde.confirmation");
    }
  }

  async confirmer(): Promise<void> {
    if (this.etape === "confirmation") {
      await this.importer("remplacer");
    }
  }

  annuler(): void {
    if (this.etape === "choix" || this.etape === "confirmation") {
      this.enAttente = null;
      this.etape = "repos";
      this.message = null;
    }
  }

  private async importer(mode: ModeImport): Promise<void> {
    const lue = this.enAttente;
    if (!lue || (mode === "fusion" ? this.etape !== "choix" : this.etape !== "confirmation")) {
      return;
    }
    this.enAttente = null;
    await this.occuper(message("reglages.sauvegarde.importEnCours"), () => this.appliquer(lue, mode));
  }

  private async appliquer(lue: SauvegardeLue, mode: ModeImport): Promise<Compte> {
    const messages = await this.operations.appliquer(lue, mode);
    return { message: message("reglages.sauvegarde.importee"), details: [...lue.messages, ...messages] };
  }

  /** Passe en `occupe` le temps de `travail`, puis montre son message, ou son erreur. */
  private async occuper(enCours: Message, travail: () => Promise<Compte>): Promise<void> {
    this.etape = "occupe";
    this.message = enCours;
    this.details = [];
    this.erreur = null;
    try {
      ({ message: this.message, details: this.details } = await travail());
    } catch (e) {
      this.message = null;
      this.erreur = e;
    }
    this.etape = "repos";
  }
}
