// Seam : le serveur de Vite (vite.config.ts), par son API (PRD M12, ticket 4). La page doit être
// isolée (COOP/COEP) sur le serveur de dev comme sur `vite preview`, pour les SharedArrayBuffer ;
// la route des golden n'existe qu'en dev, pour Playwright. Les Mix livrés (PRD M17, ticket 3) : le
// build copie content/ dans dist/content/ ; en dev, /content/ sert content/, et /content-test/ la
// fixture de e2e/contenu/.

import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { build, createServer, preview, type PreviewServer, type ViteDevServer } from "vite";

const racine = fileURLToPath(new URL("..", import.meta.url));
const options = { root: racine, configFile: join(racine, "vite.config.ts"), logLevel: "silent" as const };
const golden = (chemin: string) => readFileSync(new URL(`../../engine/tests/golden/${chemin}`, import.meta.url), "utf8");
const goldenBrut = (chemin: string) => new Uint8Array(readFileSync(new URL(`../../engine/tests/golden/${chemin}`, import.meta.url)));
const CONTENU = fileURLToPath(new URL("../../content/", import.meta.url));
const fixture = (chemin: string) => readFileSync(new URL(`../e2e/contenu/${chemin}`, import.meta.url), "utf8");
/** Le premier Mix livré de la fixture : celui du golden judge/taps. */
const TAPS = (JSON.parse(fixture("manifeste.json")) as { mixes: { slug: string; empreinte: string }[] }).mixes[0];

function attendreIsolation(r: Response) {
  expect(r.status).toBe(200);
  expect(r.headers.get("cross-origin-opener-policy")).toBe("same-origin");
  expect(r.headers.get("cross-origin-embedder-policy")).toBe("require-corp");
}

describe("serveur de dev", () => {
  let serveur: ViteDevServer;
  let url: string;

  beforeAll(async () => {
    // Ces tests ne chargent aucun module : sans découverte des dépendances, close() n'attend pas le
    // pré-bundling de celles du jeu (three et ses addons), qui dépassait le délai sur la CI.
    serveur = await createServer({
      ...options,
      server: { port: 0, strictPort: true },
      optimizeDeps: { noDiscovery: true, include: [] },
    });
    await serveur.listen();
    url = serveur.resolvedUrls?.local[0] ?? "";
  });
  afterAll(() => serveur.close());

  it("isole la page (COOP/COEP)", async () => {
    attendreIsolation(await fetch(url));
  });

  it("sert les fichiers de engine/tests/golden/", async () => {
    const r = await fetch(`${url}golden/crossfade/script.json`);

    expect(r.status).toBe(200);
    expect(await r.text()).toBe(golden("crossfade/script.json"));
  });

  it("liste les fichiers des golden dans /golden/index.json", async () => {
    const liste = (await (await fetch(`${url}golden/index.json`)).json()) as string[];

    expect(liste).toContain("crossfade/script.json");
    expect(liste).toContain("mixes/fx/samples/01.wav");
    expect(liste).not.toContain("mixes");
  });

  it("sert content/ sous /content/, et 404 pour un fichier absent", async () => {
    const r = await fetch(`${url}content/manifeste.json`);

    expect(r.status).toBe(200);
    expect(await r.text()).toBe(readFileSync(join(CONTENU, "manifeste.json"), "utf8"));
    expect((await fetch(`${url}content/pas-la.json`)).status).toBe(404);
  });

  it("sert le manifeste de la fixture des Mix livrés sous /content-test/", async () => {
    const r = await fetch(`${url}content-test/manifeste.json`);

    expect(r.status).toBe(200);
    expect(await r.text()).toBe(fixture("manifeste.json"));
  });

  it("sert le mix.json et les Charts d'un Mix livré de la fixture sous /content-test/<slug>/, depuis son golden", async () => {
    expect(TAPS.slug).toBe("judge-taps");
    expect(await (await fetch(`${url}content-test/${TAPS.slug}/chart_expert.json`)).text()).toBe(golden("mixes/judge/taps/chart_expert.json"));
    expect(await (await fetch(`${url}content-test/${TAPS.slug}/mix.json`)).text()).toBe(golden("mixes/judge/taps/mix.json"));
    expect((await fetch(`${url}content-test/${TAPS.slug}/green.flac`)).status).toBe(404);
  });

  it("sert l'audio d'un Mix livré de la fixture sous /content-test/<empreinte>/", async () => {
    const r = await fetch(`${url}content-test/${TAPS.empreinte}/green.flac`);

    expect(r.status).toBe(200);
    expect(new Uint8Array(await r.arrayBuffer())).toEqual(goldenBrut("mixes/judge/taps/green.flac"));
    expect((await fetch(`${url}content-test/${TAPS.empreinte}/chart_expert.json`)).status).toBe(404);
  });

  it("n'a pas de config.json", async () => {
    expect((await fetch(`${url}config.json`)).status).toBe(404);
  });

  it("ne sert rien hors des golden", async () => {
    const r = await fetch(`${url}golden/%2e%2e%2f%2e%2e%2f..%2fweb%2fpackage.json`);

    expect(await r.text()).not.toContain("dj-rro-web");
  });
});

describe("build", () => {
  const dist = mkdtempSync(join(tmpdir(), "rro-dist-"));
  let serveur: PreviewServer;
  let url: string;

  beforeAll(async () => {
    await build({ ...options, build: { outDir: dist, emptyOutDir: true } });
    serveur = await preview({ ...options, build: { outDir: dist }, preview: { port: 0, strictPort: true } });
    url = serveur.resolvedUrls?.local[0] ?? "";
  }, 120_000);
  afterAll(async () => {
    await serveur.close();
    rmSync(dist, { recursive: true, force: true });
  });

  it("contient les pages, rro_web.wasm, les assets et le processeur, sans les golden", () => {
    const fichiers = readdirSync(dist, { recursive: true, encoding: "utf8" }).map((f) => f.replaceAll("\\", "/"));

    expect(fichiers).toContain("index.html");
    expect(fichiers).toContain("art/Turntable/SM_Turntable.glb");
    expect(fichiers).toContain("rro_web.wasm");
    expect(fichiers.some((f) => /processeur.*\.js$/.test(f))).toBe(true);
    expect(fichiers.filter((f) => f.includes("golden") || f.endsWith(".flac"))).toEqual([]);
  });

  it("contient content/, copié tel quel dans dist/content/ (PRD M17, ticket 3)", () => {
    const contenu = readdirSync(CONTENU, { recursive: true, withFileTypes: true }).filter((f) => f.isFile());

    expect(contenu.map((f) => f.name)).toContain("manifeste.json");
    for (const f of contenu) {
      const chemin = relative(CONTENU, join(f.parentPath, f.name));
      expect(readFileSync(join(dist, "content", chemin), "utf8"), chemin).toBe(readFileSync(join(CONTENU, chemin), "utf8"));
    }
  });

  it("contient la page de calibration (PRD M14, ticket 5)", () => {
    expect(readdirSync(dist)).toContain("calibration.html");
  });

  it("n'a pas le banc d'essai, qui dépend de la route des golden (PRD M19, ticket 1)", () => {
    expect(readdirSync(dist)).not.toContain("banc.html");
  });

  it("est servi isolé par vite preview (COOP/COEP)", async () => {
    attendreIsolation(await fetch(url));
  });

  it("n'a pas la route des golden", async () => {
    const r = await fetch(`${url}golden/index.json`);

    expect(await r.text()).not.toContain("crossfade/script.json");
  });
});
