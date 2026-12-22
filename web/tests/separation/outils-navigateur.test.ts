// Le choix de WebGPU pour la Séparation (#14) : le modèle est en fp16, que toutes les cartes ou tous
// les navigateurs n'offrent pas.

import { afterEach, describe, expect, it, vi } from "vitest";
import { webgpu } from "../../src/separation/outils-navigateur";

const navigateur = (requestAdapter: () => Promise<unknown>) => vi.stubGlobal("navigator", { gpu: { requestAdapter } });
afterEach(() => vi.unstubAllGlobals());

describe("webgpu", () => {
  it("accepte une carte qui calcule en f16", async () => {
    navigateur(async () => ({ features: new Set(["shader-f16"]) }));
    expect(await webgpu()).toBe(true);
  });

  it("refuse une carte sans f16 : ONNX Runtime n'y ouvre pas le modèle", async () => {
    navigateur(async () => ({ features: new Set(["timestamp-query"]) }));
    expect(await webgpu()).toBe(false);
  });

  it("refuse sans WebGPU, sans carte, ou si la demande échoue", async () => {
    vi.stubGlobal("navigator", {});
    expect(await webgpu()).toBe(false);
    navigateur(async () => null);
    expect(await webgpu()).toBe(false);
    navigateur(async () => Promise.reject(new Error("perdue")));
    expect(await webgpu()).toBe(false);
  });
});
