// Seam : chargerMix, le chargement d'un Mix côté worklet, hors de process() (PRD M12, ticket 4),
// sur le vrai rro_web.wasm. Le message est celui que le thread principal transfère par le port.

import { describe, expect, it } from "vitest";
import { encodeur } from "../src/moteur/commandes";
import type { MessageChargement } from "../src/moteur/chargement";
import * as F from "../src/moteur/format";
import { MoteurWorklet } from "../src/temps-reel/moteur-worklet";
import { chargerMix } from "../src/worklet/chargement";
import { nouveauMoteur, sabs } from "./aide";

const octets = (texte: string) => new TextEncoder().encode(texte).buffer as ArrayBuffer;

/** Un Stem stéréo de `frames` frames, constant sur chaque canal. */
function stem(slot: number, frames: number, gauche: number, droite: number) {
  return {
    slot,
    frames,
    canaux: [new Float32Array(frames).fill(gauche), new Float32Array(frames).fill(droite)],
  };
}

describe("chargerMix", () => {
  it("écrit le Mix dans le WASM, canaux entrelacés, et le moteur le joue", () => {
    // 3 s par Stem : la mémoire du WASM grandit entre deux allocations.
    const frames = 3 * 48_000;
    const message: MessageChargement = {
      difficulte: 0,
      fichiers: [{ slot: F.SLOT_MIX_JSON, octets: octets('{"format": 1}') }],
      audios: [
        stem(F.SLOT_GREEN, frames, 0.25, 0),
        stem(F.SLOT_BLUE, frames, 0, 0),
        stem(F.SLOT_RED, frames, 0, 0),
      ],
    };
    const { ex, engine } = nouveauMoteur();

    expect(chargerMix(ex, engine, message)).toBeNull();

    const { sabs: s, principal } = sabs();
    const worklet = new MoteurWorklet(ex, engine, s);
    principal.commandes.ecrire(encodeur().play(0), 0);
    const gauche = new Float32Array(128);
    const droite = new Float32Array(128);
    let creteGauche = 0;
    let creteDroite = 0;
    // Pré-roll de 2 s, puis 1 s du Mix.
    for (let bloc = 0; bloc < (3 * 48_000) / 128; bloc++) {
      worklet.process(gauche, droite);
      for (let i = 0; i < 128; i++) {
        creteGauche = Math.max(creteGauche, Math.abs(gauche[i]));
        creteDroite = Math.max(creteDroite, Math.abs(droite[i]));
      }
    }
    expect(creteGauche).toBeGreaterThan(0.1);
    expect(creteDroite).toBe(0);
  });

  it("rend l'erreur du moteur en texte, accents compris", () => {
    const message: MessageChargement = {
      difficulte: 0,
      fichiers: [{ slot: F.SLOT_MIX_JSON, octets: octets('{"format": 1}') }],
      audios: [
        stem(F.SLOT_GREEN, 48_000, 0, 0),
        stem(F.SLOT_BLUE, 24_000, 0, 0),
        stem(F.SLOT_RED, 48_000, 0, 0),
      ],
    };
    const { ex, engine } = nouveauMoteur();

    expect(chargerMix(ex, engine, message)).toBe(
      "Mix invalide : durées inégales : Stem green a 48000 frames, Stem blue en a 24000",
    );
  });
});
