// L'Enregistrement d'une Partie (PRD M16, ticket 3) : son format binaire compressé, et le rejeu du
// Judge sur ses ticks. Le rejeu du moteur hors ligne est testé par Playwright (CA-5).

import { describe, expect, it } from "vitest";
import { encodeur } from "../../src/moteur/commandes";
import * as F from "../../src/moteur/format";
import {
  decoderEnregistrement,
  type DonneesEnregistrement,
  encoderEnregistrement,
} from "../../src/partie/enregistrement";
import type { EtatJuge, Juge, SortieJuge } from "../../src/partie/partie";
import { rejouerJuge } from "../../src/partie/rejeu";

function commandes(n: number): Int32Array {
  const mots = new Int32Array(n * F.MOTS_COMMANDE);
  const cmd = encodeur();
  for (let i = 0; i < n; i++) {
    mots.set(cmd.input(i * F.BLOC_WORKLET, { buttons: i % 8, platterSpeed: 0.5, crossfader: -1, effectsDial: 0 }), i * F.MOTS_COMMANDE);
  }
  return mots;
}

const donnees = (): DonneesEnregistrement => ({
  commandes: commandes(300),
  evenements: Uint32Array.from([0, 2, 1, 0]),
  positions: Float64Array.from([Number.MIN_SAFE_INTEGER, -96_000.5, 0, 4096]),
  offsets: { audio: 48, video: -12 },
  latence: 1_536,
  fin: 160_128,
  complet: true,
});

describe("format de l'Enregistrement", () => {
  it("se relit à l'identique après compression", () => {
    const d = donnees();
    expect(decoderEnregistrement(encoderEnregistrement(d))).toEqual(d);
  });

  it("garde le drapeau d'un Enregistrement incomplet", () => {
    const d = { ...donnees(), complet: false };
    expect(decoderEnregistrement(encoderEnregistrement(d)).complet).toBe(false);
  });

  it("est compressé", () => {
    const d = donnees();
    const brut = d.commandes.byteLength + d.evenements.byteLength + d.positions.byteLength;
    expect(encoderEnregistrement(d).byteLength).toBeLessThan(brut / 4);
  });

  it("refuse des octets qui ne sont pas un Enregistrement", () => {
    expect(() => decoderEnregistrement(new Uint8Array([1, 2, 3]))).toThrow();
  });
});

const ETAT: EtatJuge = {
  score: 0,
  streak: 0,
  multiplier: 1,
  euphoriaSegments: 0,
  euphoriaActive: false,
  rewindCharges: 0,
  replaying: false,
  resultatsJetes: 0,
  meilleurStreak: 0,
  euphoriaPhrase: 0,
  euphoriaTemps: 0,
};

/** Faux Judge : son score est la somme des `arg` des Engine Events jugés ; il garde ce qu'il a jugé. */
class FauxJuge implements Juge {
  readonly appels: { args: number[]; position: number }[] = [];
  private score = 0;

  juger(events: Int32Array, n: number, position: number): SortieJuge {
    const args: number[] = [];
    for (let i = 0; i < n; i++) {
      args.push(events[i * F.MOTS_EVENT + 1]);
    }
    this.score += args.reduce((a, b) => a + b, 0);
    this.appels.push({ args, position });
    // Une commande du Judge, que le rejeu ne renvoie à aucun moteur : elle est dans le journal.
    return { resultats: [], commandes: [{ kind: 7, word: 0 }], etat: { ...ETAT, score: this.score } };
  }
}

/** Le flot d'Engine Events rendu par le moteur : `arg` = rang. */
function flot(n: number): Int32Array {
  const mots = new Int32Array(n * F.MOTS_EVENT);
  for (let i = 0; i < n; i++) {
    mots[i * F.MOTS_EVENT] = F.EVT_BUTTON_DOWN;
    mots[i * F.MOTS_EVENT + 1] = i + 1;
  }
  return mots;
}

describe("rejeu du Judge", () => {
  it("rejoue chaque tick : le même nombre d'Engine Events, dans l'ordre, et la même Song Position", () => {
    const juge = new FauxJuge();
    const etat = rejouerJuge(donnees(), flot(5), 5, juge);

    expect(juge.appels).toEqual([
      { args: [], position: Number.MIN_SAFE_INTEGER },
      { args: [1, 2], position: -96_000.5 },
      { args: [3], position: 0 },
      { args: [], position: 4096 },
    ]);
    expect(etat?.score).toBe(6);
  });

  it("échoue si le moteur a rendu moins d'Engine Events que les ticks n'en ont lu", () => {
    expect(() => rejouerJuge(donnees(), flot(2), 2, new FauxJuge())).toThrow(/Engine Events/);
  });
});
