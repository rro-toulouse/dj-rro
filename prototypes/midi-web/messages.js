// Lecture des messages MIDI et mesures du prototype : rien ici ne touche au navigateur.

export const hexa = (octets) => [...octets].map((o) => o.toString(16).padStart(2, "0")).join(" ");

/** Horloge, active sensing et autres messages temps réel : aucun contrôle. */
export const tempsReel = (octets) => octets[0] >= 0xf8;

/** Le contrôle d'un message et sa valeur ; `null` pour un message système. */
export function lire(octets) {
  const [statut, a = 0, b = 0] = octets;
  if (!(statut >= 0x80 && statut < 0xf0)) {
    return null;
  }
  const canal = (statut & 0x0f) + 1;
  switch (statut & 0xf0) {
    case 0x80:
      return { cle: `note ${a}, canal ${canal}`, valeur: 0 };
    case 0x90:
      return { cle: `note ${a}, canal ${canal}`, valeur: b };
    case 0xb0:
      return { cle: `CC ${a}, canal ${canal}`, valeur: b };
    case 0xe0:
      return { cle: `pitch bend, canal ${canal}`, valeur: (b << 7) | a };
    case 0xa0:
      return { cle: `pression note ${a}, canal ${canal}`, valeur: b };
    case 0xc0:
      return { cle: `programme, canal ${canal}`, valeur: a };
    default:
      return { cle: `pression, canal ${canal}`, valeur: a };
  }
}

/** Ce que chaque contrôle a envoyé. `sommeCentree` et `sommeSignee` sont le total des pas si le CC
 * est relatif, centré sur 64 ou en complément à deux. */
export class Controles {
  #par = new Map();

  ajouter(octets) {
    const m = lire(octets);
    if (!m) {
      return;
    }
    const v = m.valeur;
    const c = this.#par.get(m.cle) ?? { messages: 0, min: v, max: v, derniere: v, sommeCentree: 0, sommeSignee: 0 };
    c.messages++;
    c.min = Math.min(c.min, v);
    c.max = Math.max(c.max, v);
    c.derniere = v;
    c.sommeCentree += v - 64;
    c.sommeSignee += v >= 64 ? v - 128 : v;
    // Remis en fin de liste : le contrôle touché en dernier.
    this.#par.delete(m.cle);
    this.#par.set(m.cle, c);
  }

  /** Les contrôles, du plus récent au plus ancien. */
  liste() {
    return [...this.#par].reverse().map(([cle, c]) => ({ cle, ...c }));
  }

  resume() {
    return Object.fromEntries(
      [...this.#par].map(([cle, { sommeCentree, sommeSignee, ...c }]) => [
        cle,
        cle.startsWith("CC") ? { ...c, sommeCentree, sommeSignee } : c,
      ]),
    );
  }
}

const TROU_MS = 100;
const RAFALE_MESSAGES = 5;
const RAFALE_MS = 5;

/** La régularité du flux. Un contrôleur MIDI se tait dès que rien ne bouge : un trou seul ne prouve
 * donc rien. Un gel, lui, se voit au retard d'un message sur son horodatage, ou à un trou suivi d'une
 * rafale de messages retenus. */
export class Flux {
  messages = 0;
  retardMaxMs = 0;
  trous = 0;
  rafales = 0;
  #dernier = null;
  #reprise = null; // { t, n } depuis la fin du dernier trou
  #actifMs = 0;

  ajouter(t, recu) {
    this.messages++;
    this.retardMaxMs = Math.max(this.retardMaxMs, recu - t);
    const ecart = this.#dernier === null ? 0 : t - this.#dernier;
    if (ecart > TROU_MS) {
      this.trous++;
      this.#reprise = { t, n: 1 };
    } else {
      this.#actifMs += ecart;
      if (this.#reprise && t - this.#reprise.t <= RAFALE_MS) {
        if (++this.#reprise.n === RAFALE_MESSAGES) {
          this.rafales++;
        }
      } else {
        this.#reprise = null;
      }
    }
    this.#dernier = t;
  }

  resume() {
    return {
      messages: this.messages,
      actifS: Math.round(this.#actifMs / 1000),
      retardMaxMs: Math.round(this.retardMaxMs * 10) / 10,
      trous: this.trous,
      rafales: this.rafales,
    };
  }
}

export function systeme(userAgent) {
  return /Windows/.test(userAgent) ? "windows" : /Mac/.test(userAgent) ? "mac" : "linux";
}

/** Le dossier des captures d'un contrôleur sur un système. */
export function dossier(sys, port) {
  const nom = port
    .normalize("NFD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 40)
    .replace(/^-+|-+$/g, "");
  return `${sys}-${nom || "sans-nom"}`;
}
