// Seam : preparerMix, le chargement d'un Mix côté thread principal (PRD M12, ticket 4). Le décodeur
// est injecté : dans la page, c'est decodeAudioData d'un AudioContext à 48 kHz.

import { describe, expect, it } from "vitest";
import {
  type AudioDecode,
  difficultesDisponibles,
  type MessageChargement,
  lireMix,
  preparerMix,
} from "../src/moteur/chargement";
import * as F from "../src/moteur/format";

const texte = (t: string) => new Blob([t]);

/** Faux décodeur : le fichier « audio » contient son nom, rendu en 2 canaux de 3 frames. */
function fauxDecodeur() {
  const decodes: string[] = [];
  const canaux = new Map<string, Float32Array[]>();
  const decoder = async (octets: ArrayBuffer): Promise<AudioDecode> => {
    const nom = new TextDecoder().decode(octets);
    decodes.push(nom);
    const c = [new Float32Array([1, 2, 3]), new Float32Array([4, 5, 6])];
    canaux.set(nom, c);
    return { numberOfChannels: 2, length: 3, getChannelData: (i: number) => c[i] };
  };
  return { decoder, decodes, canaux };
}

const dossier = () =>
  new Map<string, Blob>([
    ["mix.json", texte('{"format": 1}')],
    ["chart_easy.json", texte("easy")],
    ["chart_expert.json", texte("expert")],
    ["green.flac", texte("green")],
    ["blue.flac", texte("blue")],
    ["red.flac", texte("red")],
    ["samples/01.wav", texte("s1")],
    ["samples/12.wav", texte("s12")],
    ["notes.txt", texte("notes")],
    ["pochette.png", texte("png")],
  ]);

const textes = (m: MessageChargement) =>
  m.fichiers
    .map((f) => [f.slot, new TextDecoder().decode(f.octets)] as const)
    .sort((a, b) => a[0] - b[0]);

describe("preparerMix", () => {
  it("range chaque fichier du Mix dans son slot, avec le Chart de la Difficulté", async () => {
    const { decoder, decodes, canaux } = fauxDecodeur();

    const { message, enveloppes } = preparerMix(await lireMix(dossier(), 5, decoder));
    expect(Object.keys(enveloppes)).toEqual(["green", "blue", "red"]);

    expect(message.difficulte).toBe(5);
    expect(textes(message)).toEqual([
      [F.SLOT_MIX_JSON, '{"format": 1}'],
      [F.SLOT_CHART, "expert"],
    ]);
    expect(decodes.sort()).toEqual(["blue", "green", "red", "s1", "s12"]);
    const audios = [...message.audios].sort((a, b) => a.slot - b.slot);
    expect(audios.map((a) => [a.slot, a.frames])).toEqual([
      [F.SLOT_GREEN, 3],
      [F.SLOT_BLUE, 3],
      [F.SLOT_RED, 3],
      [F.SLOT_SAMPLE + 1, 3],
      [F.SLOT_SAMPLE + 12, 3],
    ]);
    // Les canaux décodés eux-mêmes, sans copie.
    expect(audios[0].canaux[0]).toBe(canaux.get("green")?.[0]);
    expect(audios[0].canaux[1]).toBe(canaux.get("green")?.[1]);
  });

  it("range les Stems en Opus dans le slot de leur Lane (PRD M17)", async () => {
    const opus = new Map([
      ["mix.json", texte('{"format": 1}')],
      ["green.opus", texte("green")],
      ["blue.opus", texte("blue")],
      ["red.opus", texte("red")],
    ]);
    const { message } = preparerMix(await lireMix(opus, 0, fauxDecodeur().decoder));
    expect(message.audios.map((a) => a.slot).sort()).toEqual([F.SLOT_GREEN, F.SLOT_BLUE, F.SLOT_RED]);
  });

  it("sans Difficulté, ne transmet aucun Chart", async () => {
    const { message } = preparerMix(await lireMix(dossier(), 0, fauxDecodeur().decoder));

    expect(textes(message)).toEqual([[F.SLOT_MIX_JSON, '{"format": 1}']]);
  });

  it("liste pour le transfert chaque tampon du message", async () => {
    const { message, transfert } = preparerMix(await lireMix(dossier(), 2, fauxDecodeur().decoder));

    const attendus = [
      ...message.fichiers.map((f) => f.octets),
      ...message.audios.flatMap((a) => a.canaux.map((c) => c.buffer)),
    ];
    expect(transfert).toHaveLength(2 + 5 * 2);
    expect(new Set(transfert)).toEqual(new Set(attendus));
  });
});

describe("difficultesDisponibles", () => {
  it("donne, dans l'ordre, les Difficultés dont le dossier a le Chart", () => {
    expect(difficultesDisponibles(["chart_hard.json", "mix.json", "chart_easy.json", "chart_x.json"])).toEqual([
      { code: 2, nom: "easy" },
      { code: 4, nom: "hard" },
    ]);
  });
});
