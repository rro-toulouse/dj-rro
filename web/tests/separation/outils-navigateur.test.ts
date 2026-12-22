// La précision du modèle de Séparation (#14) sur WebGPU : fp16 si la carte calcule en f16, fp32 sinon
// (une GTX 1070 Ti, par exemple).

import { afterEach, describe, expect, it, vi } from "vitest";
import { webgpu } from "../../src/separation/outils-navigateur";

const navigateur = (requestAdapter: () => Promise<unknown>) => vi.stubGlobal("navigator", { gpu: { requestAdapter } });
afterEach(() => vi.unstubAllGlobals());

describe("webgpu", () => {
  it("choisit fp16 sur une carte qui calcule en f16", async () => {
    navigateur(async () => ({ features: new Set(["shader-f16"]) }));
    expect(await webgpu()).toBe("fp16");
  });

  it("choisit fp32 sur une carte sans f16 : ONNX Runtime n'y ouvre pas le modèle en fp16", async () => {
    navigateur(async () => ({ features: new Set(["timestamp-query"]) }));
    expect(await webgpu()).toBe("fp32");
  });

  it("refuse une carte émulée : le processeur va plus vite sans elle", async () => {
    navigateur(async () => ({ features: new Set(["shader-f16"]), info: { isFallbackAdapter: true } }));
    expect(await webgpu()).toBeNull();
  });

  it("refuse sans WebGPU, sans carte, ou si la demande échoue", async () => {
    vi.stubGlobal("navigator", {});
    expect(await webgpu()).toBeNull();
    navigateur(async () => null);
    expect(await webgpu()).toBeNull();
    navigateur(async () => Promise.reject(new Error("perdue")));
    expect(await webgpu()).toBeNull();
  });
});
