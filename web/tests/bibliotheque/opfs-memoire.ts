// Un OPFS en mémoire, pour Vitest : la part de FileSystemDirectoryHandle dont la Bibliothèque se sert.
// `quota` borne la somme des tailles des fichiers : au-delà, l'écriture lève QuotaExceededError,
// comme le navigateur.

type Noeud = DossierMemoire | FichierMemoire;

export class FichierMemoire {
  readonly kind = "file";
  contenu = new Blob([]);
  constructor(
    readonly name: string,
    private readonly disque: Disque,
  ) {}

  async getFile(): Promise<File> {
    return new File([this.contenu], this.name);
  }

  async createWritable() {
    const morceaux: Blob[] = [];
    return {
      write: async (donnees: Blob) => {
        const ajout = morceaux.reduce((n, m) => n + m.size, 0) + donnees.size;
        if (this.disque.utilise() - this.contenu.size + ajout > this.disque.quota) {
          throw new DOMException("quota dépassé", "QuotaExceededError");
        }
        morceaux.push(donnees);
      },
      close: async () => {
        this.contenu = new Blob(morceaux);
      },
      abort: async () => {},
    };
  }
}

export class DossierMemoire {
  readonly kind = "directory";
  readonly enfants = new Map<string, Noeud>();
  constructor(
    readonly name: string,
    readonly disque: Disque,
  ) {}

  async getDirectoryHandle(nom: string, options: { create?: boolean } = {}): Promise<DossierMemoire> {
    const enfant = this.enfants.get(nom);
    if (enfant instanceof DossierMemoire) return enfant;
    if (enfant) throw new DOMException(nom, "TypeMismatchError");
    if (!options.create) throw new DOMException(nom, "NotFoundError");
    const dossier = new DossierMemoire(nom, this.disque);
    this.enfants.set(nom, dossier);
    return dossier;
  }

  async getFileHandle(nom: string, options: { create?: boolean } = {}): Promise<FichierMemoire> {
    const enfant = this.enfants.get(nom);
    if (enfant instanceof FichierMemoire) return enfant;
    if (enfant) throw new DOMException(nom, "TypeMismatchError");
    if (!options.create) throw new DOMException(nom, "NotFoundError");
    const fichier = new FichierMemoire(nom, this.disque);
    this.enfants.set(nom, fichier);
    return fichier;
  }

  async removeEntry(nom: string, options: { recursive?: boolean } = {}): Promise<void> {
    const enfant = this.enfants.get(nom);
    if (!enfant) throw new DOMException(nom, "NotFoundError");
    if (enfant instanceof DossierMemoire && enfant.enfants.size > 0 && !options.recursive) {
      throw new DOMException(nom, "InvalidModificationError");
    }
    this.enfants.delete(nom);
  }

  async *values(): AsyncIterableIterator<Noeud> {
    yield* [...this.enfants.values()];
  }

  /** Les chemins des fichiers sous ce dossier, triés. */
  chemins(prefixe = ""): string[] {
    return [...this.enfants.values()]
      .flatMap((n) => (n instanceof DossierMemoire ? n.chemins(`${prefixe}${n.name}/`) : [`${prefixe}${n.name}`]))
      .sort();
  }

  taille(): number {
    return [...this.enfants.values()].reduce((s, n) => s + (n instanceof DossierMemoire ? n.taille() : n.contenu.size), 0);
  }
}

export class Disque {
  readonly racine: DossierMemoire;
  constructor(public quota = Infinity) {
    this.racine = new DossierMemoire("", this);
  }

  utilise(): number {
    return this.racine.taille();
  }

  /** La racine, vue comme l'OPFS du navigateur. */
  get opfs(): FileSystemDirectoryHandle {
    return this.racine as unknown as FileSystemDirectoryHandle;
  }

  /** `navigator.storage`, sur ce disque. */
  stockage(persistant = false) {
    const etat = { persistant, demandes: 0 };
    return {
      etat,
      persisted: async () => etat.persistant,
      persist: async () => {
        etat.demandes++;
        etat.persistant = true;
        return true;
      },
      estimate: async () => ({ quota: this.quota, usage: this.utilise() }),
    };
  }
}
