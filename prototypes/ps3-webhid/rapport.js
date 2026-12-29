// Lecture d'un rapport de la platine PS3, d'après PlasticBand (Docs/Instruments/Turntable/PS3.md) :
// 27 octets, sans identifiant. Hypothèse à vérifier par les captures.

export const TAILLE_RAPPORT = 27;

/** Les champs bruts d'un rapport, ou `null` s'il est trop court. */
export function lire(octets) {
  if (octets.length < TAILLE_RAPPORT) {
    return null;
  }
  const u16 = (i) => octets[i] | (octets[i + 1] << 8);
  const plateau = u16(23);
  return {
    // Carré, croix, rond, triangle (Euphoria).
    boutons: octets[0] & 0x0f,
    // Select (bit 0), start (bit 1), PS (bit 4).
    systeme: octets[1],
    croix: octets[2] & 0x0f,
    // Vitesses, + = sens horaire ; repos supposé à 128.
    plateauGauche: octets[5] - 128,
    plateauDroit: octets[6] - 128,
    molette: u16(19) & 0x3ff,
    // 0 à gauche, 1023 à droite.
    crossfader: u16(21) & 0x3ff,
    // Vert, rouge, bleu : bits 0 à 2.
    boutonsDroite: plateau & 0x07,
    boutonsGauche: (plateau >> 4) & 0x07,
  };
}

/** Le rapport de sortie de la lumière d'Euphoria (allumée ou éteinte, sans intensité). */
export function rapportLumiere(allumee) {
  return new Uint8Array([0x91, 0x01, allumee ? 1 : 0, 0, 0, 0, 0, 0]);
}

export function hexa(octets) {
  return Array.from(octets, (o) => o.toString(16).toUpperCase().padStart(2, "0")).join(" ");
}

/** Cadence, écart-type et trous d'une suite d'instants, en ms. */
export class Cadence {
  n = 0;
  premier = 0;
  dernier = 0;
  somme2 = 0;
  max = 0;
  trous = 0;

  ajouter(t) {
    if (this.n === 0) {
      this.premier = t;
    } else {
      const dt = t - this.dernier;
      this.somme2 += dt * dt;
      this.trou(dt);
    }
    this.dernier = t;
    this.n++;
  }

  /** À la fin : compte aussi le silence depuis le dernier rapport. */
  finir(t) {
    this.trou(t - this.dernier);
  }

  trou(dt) {
    this.max = Math.max(this.max, dt);
    if (dt > 100) {
      this.trous++;
    }
  }

  resume() {
    const k = this.n - 1;
    if (k < 1) {
      return { rapports: this.n, hz: 0, ecartTypeMs: 0, trouMaxMs: this.max, trous: this.trous };
    }
    const moyenne = (this.dernier - this.premier) / k;
    const variance = Math.max(0, this.somme2 / k - moyenne * moyenne);
    const r = (x) => Math.round(x * 100) / 100;
    return {
      rapports: this.n,
      hz: moyenne > 0 ? r(1000 / moyenne) : 0,
      ecartTypeMs: r(Math.sqrt(variance)),
      trouMaxMs: r(this.max),
      trous: this.trous,
    };
  }
}
