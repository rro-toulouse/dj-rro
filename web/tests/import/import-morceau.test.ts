// L'Import d'un morceau entier (#14) : les étapes avant et pendant la Séparation. Le décodage, le modèle
// et la Séparation sont factices.

import { describe, expect, it, vi } from "vitest";
import { ImportMorceau, type OutilsMorceau, type VueMorceau } from "../../src/import/import-morceau";
import type { ImportPrepare } from "../../src/import/importer-stems";

const canaux = (secondes: number, frequence: number) => ({
  gauche: new Float32Array(secondes * frequence),
  droite: new Float32Array(secondes * frequence),
});
const PRET = {} as ImportPrepare;
const fichier = new File(["abc"], "Mon morceau.mp3");

function outils(plus: Partial<OutilsMorceau> = {}): OutilsMorceau {
  let temps = 0;
  return {
    dejaImporte: vi.fn(async () => null),
    decoder: vi.fn(async (_f, frequence) => canaux(30, frequence)),
    webgpu: vi.fn(async () => "fp16" as const),
    modele: vi.fn(async (_precision, progres) => {
      progres(1, 2);
      return new Map<string, ArrayBuffer>();
    }),
    separer: vi.fn(async (_m, _modele, _ep, progres) => {
      temps = 10_000;
      progres(1, 4);
      return [0, 1, 2].map(() => canaux(30, 44_100));
    }),
    reechantillonner: vi.fn(async () => canaux(30, 48_000)),
    preparer: vi.fn(async () => PRET),
    tags: vi.fn(async () => ({})),
    maintenant: () => temps,
    ...plus,
  };
}

function suivi(o: OutilsMorceau) {
  const vues: VueMorceau[] = [];
  const i: ImportMorceau = new ImportMorceau(o, () => {
    const v = i.vue();
    if (v) vues.push(v);
  });
  return { i, vues };
}
/** Attend que l'Import pose sa question. */
const attendre = (i: ImportMorceau, etape: string) => vi.waitFor(() => expect(i.vue()?.etape).toBe(etape));

describe("ImportMorceau", () => {
  it("sépare sur WebGPU et prépare la vérification, avec l'avancement et le temps restant", async () => {
    const o = outils();
    const { i, vues } = suivi(o);

    expect(await i.lancer(fichier)).toBe(PRET);

    expect(o.decoder).toHaveBeenCalledWith(fichier, 44_100);
    expect(vi.mocked(o.separer).mock.calls[0][2]).toBe("webgpu");
    expect(vi.mocked(o.modele).mock.calls[0][0]).toBe("fp16");
    // SHA-256 de « abc ».
    expect(vi.mocked(o.preparer).mock.calls[0][1]).toEqual({
      titre: "Mon morceau",
      artiste: "",
      morceau: "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    });
    expect(vues).toContainEqual({ etape: "modele", pourcent: 50 });
    expect(vues).toContainEqual({ etape: "separation", pourcent: 25, restant: 30 });
    expect(i.vue()).toBeNull();
  });

  it.each([29, 601])("refuse %i s avant tout calcul", async (secondes) => {
    const o = outils({ decoder: async (_f, frequence) => canaux(secondes, frequence) });
    await expect(suivi(o).i.lancer(fichier)).rejects.toMatchObject({ cle: expect.stringMatching(/tropCourt|tropLong/) });
    expect(o.modele).not.toHaveBeenCalled();
    expect(o.webgpu).not.toHaveBeenCalled();
  });

  it("prévient d'un morceau déjà importé, puis continue ou s'arrête", async () => {
    const o = outils({ dejaImporte: async () => "Ancien" });
    const { i } = suivi(o);

    const refuse = i.lancer(fichier);
    await attendre(i, "dejaImporte");
    expect(i.vue()).toEqual({ etape: "dejaImporte", titre: "Ancien" });
    i.annuler();
    expect(await refuse).toBeNull();
    expect(o.separer).not.toHaveBeenCalled();

    const accepte = i.lancer(fichier);
    await attendre(i, "dejaImporte");
    i.confirmer();
    expect(await accepte).toBe(PRET);
  });

  it("sans WebGPU, demande avant de lancer sur le processeur, avec une durée estimée", async () => {
    const o = outils({ webgpu: async () => null, decoder: async (_f, frequence) => canaux(300, frequence) });
    const { i } = suivi(o);
    const fin = i.lancer(fichier);
    await attendre(i, "sansWebgpu");
    expect(i.vue()).toEqual({ etape: "sansWebgpu", minutes: 2 });
    expect(o.modele).not.toHaveBeenCalled();
    i.confirmer();
    await fin;
    expect(vi.mocked(o.separer).mock.calls[0][2]).toBe("wasm");
    expect(vi.mocked(o.modele).mock.calls[0][0]).toBe("fp16");
  });

  it("sur une carte sans f16, sépare sur WebGPU avec le modèle en fp32, sans rien demander", async () => {
    const o = outils({ webgpu: async () => "fp32" });
    const { i, vues } = suivi(o);
    expect(await i.lancer(fichier)).toBe(PRET);
    expect(vi.mocked(o.modele).mock.calls[0][0]).toBe("fp32");
    expect(vi.mocked(o.separer).mock.calls[0][2]).toBe("webgpu");
    expect(vues.map((v) => v.etape)).not.toContain("sansWebgpu");
  });

  it("annulé pendant la Séparation, ne prépare rien", async () => {
    const o = outils({
      separer: (_m, _modele, _ep, _p, signal) =>
        new Promise((_, refuser) => signal.addEventListener("abort", () => refuser(new DOMException("annulé", "AbortError")))),
    });
    const { i } = suivi(o);
    const fin = i.lancer(fichier);
    await attendre(i, "separation");
    i.annuler();
    expect(await fin).toBeNull();
    expect(o.preparer).not.toHaveBeenCalled();
    expect(i.vue()).toBeNull();
  });
});
