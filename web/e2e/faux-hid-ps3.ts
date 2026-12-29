// Un faux `navigator.hid` avec le dongle USB de la platine PS3 (ADR 0018). Il rejoue les captures de
// engine/tests/hardware/ps3/ en rapports sans identifiant. Comme le vrai (docs/hardware/ps3-webhid.md) :
// - platine éteinte, le dongle reste branché et envoie toujours le même rapport neutre ;
// - débranché, il perd son autorisation : `getDevices` ne le rend plus, et `connect` n'est pas envoyé.
//
// `installerFauxHidPs3` est autonome (aucun import), comme `installerFauxHid`.

export interface LigneFauxHidPs3 {
  tUs: number;
  /** Les 27 octets du rapport. */
  data: number[];
}

/** Ce que les tests pilotent. */
export interface FauxHidPs3 {
  readonly hid: EventTarget;
  readonly dongle: EventTarget & { readonly opened: boolean };
  /** Combien de fois le sélecteur a été ouvert. */
  readonly selecteurs: number;
  /** Le joueur ferme le sélecteur sans rien choisir. */
  annulerSelecteur: boolean;
  /** `open` est rejeté. */
  refuserOuverture: boolean;
  /** Rejoue `lignes`. `immediat` : d'un coup, à la suite des précédentes d'après leurs horodatages ;
   * `reel` : au rythme de la capture. */
  rejouer(lignes: LigneFauxHidPs3[], rythme: "immediat" | "reel"): Promise<void>;
  debrancher(): void;
  /** Rebranche le dongle, sans autorisation. */
  rebrancher(): void;
}

export function installerFauxHidPs3(options: { autorise: boolean; installer: boolean }): FauxHidPs3 {
  const hid = new EventTarget();
  let autorise = options.autorise;
  let branche = true;
  let horloge = 0;
  let selecteurs = 0;
  let dongle = nouveauDongle();

  function evenement(type: string, proprietes: object): Event {
    const e = new Event(type);
    for (const [cle, valeur] of Object.entries(proprietes)) {
      Object.defineProperty(e, cle, { value: valeur });
    }
    return e;
  }

  /** Chrome donne un nouvel objet à chaque branchement. */
  function nouveauDongle(): FauxHidPs3["dongle"] {
    const d = new EventTarget();
    let ouvert = false;
    Object.defineProperties(d, {
      vendorId: { value: 0x12ba },
      productId: { value: 0x0140 },
      productName: { value: "Turntable" },
      opened: { get: () => ouvert && branche },
      open: {
        value: async () => {
          if (faux.refuserOuverture) throw new DOMException("Failed to open the device.", "NotAllowedError");
          ouvert = true;
        },
      },
    });
    return d as FauxHidPs3["dongle"];
  }

  function rapport(octets: number[], timeStamp: number): void {
    if (dongle.opened) {
      const data = new DataView(new Uint8Array(octets).buffer);
      dongle.dispatchEvent(evenement("inputreport", { reportId: 0, data, device: dongle, timeStamp }));
    }
  }

  Object.defineProperties(hid, {
    getDevices: { value: async () => (autorise && branche ? [dongle] : []) },
    requestDevice: {
      value: async (o: { filters: { vendorId: number; productId: number }[] }) => {
        selecteurs++;
        const voit = branche && o.filters.some((f) => f.vendorId === 0x12ba && f.productId === 0x0140);
        if (!voit || faux.annulerSelecteur) return [];
        autorise = true;
        return [dongle];
      },
    },
  });

  const faux: FauxHidPs3 = {
    hid,
    get dongle() {
      return dongle;
    },
    get selecteurs() {
      return selecteurs;
    },
    annulerSelecteur: false,
    refuserOuverture: false,
    async rejouer(lignes, rythme) {
      const debut = Math.max(horloge, performance.now());
      for (const l of lignes) {
        const attente = debut + l.tUs / 1000 - performance.now();
        if (rythme === "reel" && attente > 0) await new Promise((r) => setTimeout(r, attente));
        horloge = debut + l.tUs / 1000;
        rapport(l.data, horloge);
      }
      horloge += 10;
    },
    debrancher() {
      branche = false;
      autorise = false;
      hid.dispatchEvent(evenement("disconnect", { device: dongle }));
    },
    rebrancher() {
      branche = true;
      dongle = nouveauDongle();
    },
  };

  if (options.installer) {
    Object.defineProperty(navigator, "hid", { value: hid, configurable: true });
    (globalThis as unknown as { fauxHidPs3: FauxHidPs3 }).fauxHidPs3 = faux;
  }
  return faux;
}
