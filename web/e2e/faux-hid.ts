// Un faux `navigator.hid` avec une Wiimote et sa platine Wii (PRD M15, ticket 3, CA-2 et CA-7).
// Il répond à l'init de rro-adapters comme la vraie (docs/hardware/wii-webhid.md : accusé 0x22,
// identifiant en `data[5..11]` de 0x21, rapport d'état 0x20 sur 0x15), garde la valeur écrite en
// 0xA400FB (la LED d'Euphoria), puis rejoue les captures de engine/tests/hardware/wii/webhid/ en
// rapports 0x32.
//
// `installerFauxHid` est autonome (aucun import) : Playwright la passe telle quelle à
// `page.addInitScript`, pour que le jeu trouve le faux avant de démarrer. Vitest l'appelle sans
// l'installer.

export interface LigneFauxHid {
  tUs: number;
  /** Les 6 octets de l'extension. */
  ext: number[];
}

export interface OptionsFauxHid {
  /** La Wiimote est déjà autorisée : `getDevices` la rend. */
  autorisee: boolean;
  /** Remplace `navigator.hid` et expose le faux en `window.fauxHid`. */
  installer: boolean;
}

/** Ce que les tests pilotent. */
export interface FauxHid {
  readonly hid: EventTarget & {
    getDevices(): Promise<EventTarget[]>;
    requestDevice(o: { filters: { vendorId: number; productId: number }[] }): Promise<EventTarget[]>;
  };
  readonly wiimote: EventTarget & { readonly opened: boolean };
  /** Rapports reçus par la Wiimote, dans l'ordre. */
  readonly envoyes: { reportId: number; data: number[] }[];
  /** Dernière valeur écrite en 0xA400FB : 1, LED allumée. */
  readonly led: number;
  /** Mode de rapport demandé par 0x12 (0 avant). */
  readonly mode: number;
  /** Identifiant d'extension que la Wiimote donne. */
  identifiant: number[];
  /** Rejoue `lignes` en rapports 0x32. `immediat` : d'un coup, horodatés à `t0 + tUs` ; `reel` : au
   * rythme de la capture, en boucle pendant `dureeMs` (une fois par défaut). */
  rejouer(lignes: LigneFauxHid[], rythme: "immediat" | "reel", dureeMs?: number): Promise<number>;
  /** Un rapport d'état 0x20, comme après un débranchement de l'extension. */
  envoyerEtat(): void;
  /** La Wiimote s'éteint : `sendReport` est rejeté, puis `disconnect` si `annoncer` (oui par défaut). */
  eteindre(annoncer?: boolean): void;
  /** Un bouton la rallume : `connect`, appareil fermé. */
  rallumer(): void;
}

export function installerFauxHid(options: OptionsFauxHid): FauxHid {
  const ID_PLATINE = [0x03, 0x00, 0xa4, 0x20, 0x01, 0x03];
  const hid = new EventTarget();
  const wiimote = new EventTarget();
  let autorisee = options.autorisee;
  let ouverte = false;
  let allumee = true;
  let led = 0;
  let mode = 0;
  const envoyes: { reportId: number; data: number[] }[] = [];

  function evenement<T extends object>(type: string, proprietes: T): Event & T {
    const e = new Event(type);
    for (const [cle, valeur] of Object.entries(proprietes)) {
      Object.defineProperty(e, cle, { value: valeur });
    }
    return e as Event & T;
  }

  function rapport(reportId: number, octets: number[], timeStamp?: number): void {
    if (!ouverte || !allumee) {
      return;
    }
    const data = new Uint8Array(21);
    data.set(octets);
    const proprietes: Record<string, unknown> = { reportId, data: new DataView(data.buffer), device: wiimote };
    if (timeStamp !== undefined) {
      proprietes.timeStamp = timeStamp;
    }
    wiimote.dispatchEvent(evenement("inputreport", proprietes));
  }

  function repondre(reportId: number): void {
    if (reportId === 0x15) {
      rapport(0x20, [0, 0, 0x02, 0, 0, 0x80]);
    } else if (reportId === 0x16) {
      rapport(0x22, [0, 0, 0x16, 0x00]);
    } else if (reportId === 0x17) {
      rapport(0x21, [0, 0, 0x50, 0x00, 0xfa, ...faux.identifiant]);
    }
  }

  Object.defineProperties(wiimote, {
    vendorId: { value: 0x057e },
    productId: { value: 0x0306 },
    productName: { value: "Nintendo RVL-CNT-01" },
    opened: { get: () => ouverte },
    open: {
      value: async () => {
        if (!allumee) throw new DOMException("Failed to open the device.", "NotAllowedError");
        ouverte = true;
      },
    },
    close: { value: async () => void (ouverte = false) },
    sendReport: {
      value: async (reportId: number, data: Uint8Array) => {
        if (!allumee || !ouverte) {
          throw new DOMException("Failed to write the report.", "NotAllowedError");
        }
        envoyes.push({ reportId, data: [...data] });
        if (reportId === 0x16 && data[1] === 0xa4 && data[3] === 0xfb) {
          led = data[5];
        } else if (reportId === 0x12) {
          mode = data[1];
        }
        setTimeout(() => repondre(reportId), 0);
      },
    },
  });

  Object.defineProperties(hid, {
    getDevices: { value: async () => (autorisee ? [wiimote] : []) },
    requestDevice: {
      value: async (o: { filters: { vendorId: number; productId: number }[] }) => {
        const voit = o.filters.some((f) => f.vendorId === 0x057e && f.productId === 0x0306);
        autorisee ||= voit;
        return voit ? [wiimote] : [];
      },
    },
  });

  const faux: FauxHid = {
    hid: hid as FauxHid["hid"],
    wiimote: wiimote as FauxHid["wiimote"],
    envoyes,
    get led() {
      return led;
    },
    get mode() {
      return mode;
    },
    identifiant: ID_PLATINE,
    async rejouer(lignes, rythme, dureeMs) {
      const pas = (l: LigneFauxHid) => [0, 0, ...l.ext, 0, 0];
      if (rythme === "immediat") {
        const t0 = Math.floor(performance.now());
        for (const l of lignes) rapport(0x32, pas(l), t0 + l.tUs / 1000);
        return lignes.length;
      }
      const tour = lignes[lignes.length - 1].tUs / 1000 + 10;
      const duree = dureeMs ?? tour;
      const debut = performance.now();
      let compte = 0;
      for (let n = 0; ; n++) {
        for (const l of lignes) {
          const a = n * tour + l.tUs / 1000;
          if (a >= duree) return compte;
          const attente = debut + a - performance.now();
          if (attente > 0) await new Promise((r) => setTimeout(r, attente));
          rapport(0x32, pas(l));
          compte++;
        }
      }
    },
    envoyerEtat: () => rapport(0x20, [0, 0, 0x02, 0, 0, 0x80]),
    eteindre(annoncer = true) {
      allumee = false;
      ouverte = false;
      if (annoncer) {
        hid.dispatchEvent(evenement("disconnect", { device: wiimote }));
      }
    },
    rallumer() {
      allumee = true;
      hid.dispatchEvent(evenement("connect", { device: wiimote }));
    },
  };

  if (options.installer) {
    Object.defineProperty(navigator, "hid", { value: hid, configurable: true });
    (globalThis as unknown as { fauxHid: FauxHid }).fauxHid = faux;
  }
  return faux;
}
