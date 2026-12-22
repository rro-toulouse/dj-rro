// Le jeu tel qu'il est distribué (PRD M19, CA-1 à CA-4) : servi isolé, sans erreur dans la console,
// sans requête hors de la liste blanche des origines, avec les en-têtes de cache et les types MIME du
// `Caddyfile` (et de `_headers` sur la démo). Lancés par `npx playwright test -c
// playwright.distribution.config.ts`, contre `RRO_URL`.
//
// Le jeu se charge, le WASM aussi, la démonstration joue, et un Mix livré se télécharge et se joue.

import { expect, test, type Page } from "@playwright/test";

/** Origines permises en plus de celle de la page (CA-4). */
const ORIGINES = (process.env.RRO_ORIGINES ?? "")
  .split(",")
  .map((o) => o.trim())
  .filter((o) => o !== "");

/** Suit la page : erreurs de la console et requêtes hors de la liste blanche. */
function surveiller(page: Page, base: string) {
  const erreurs: string[] = [];
  const horsListe: string[] = [];
  const permises = new Set([new URL(base).origin, ...ORIGINES.map((o) => new URL(o).origin)]);
  page.on("pageerror", (e) => erreurs.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") erreurs.push(m.text());
  });
  page.on("request", (r) => {
    const url = new URL(r.url());
    if (url.protocol === "data:" || url.protocol === "blob:") return;
    if (!permises.has(url.origin)) horsListe.push(r.url());
  });
  return { erreurs, horsListe };
}

test("la page du jeu est isolée et charge le WASM", async ({ page, baseURL }) => {
  const suivi = surveiller(page, baseURL ?? "");
  await page.goto("/");

  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true);
  for (const wasm of ["rro_web.wasm", "rro_page.wasm"]) {
    const exports = await page.evaluate(
      async (url) => WebAssembly.Module.exports(await WebAssembly.compileStreaming(fetch(url))).length,
      `/${wasm}`,
    );
    expect(exports, wasm).toBeGreaterThan(0);
  }
  await expect(page.getByRole("alert")).toBeEmpty();
  expect(suivi.erreurs).toEqual([]);
  expect(suivi.horsListe).toEqual([]);
});

test("la démonstration joue sans erreur ni requête hors de la liste blanche", async ({ page, baseURL }) => {
  const suivi = surveiller(page, baseURL ?? "");
  await page.goto("/?demo&test");
  const compteur = page.getByTestId("notes-rendues");

  await expect.poll(async () => Number(await compteur.textContent()), { timeout: 30_000 }).toBeGreaterThan(0);
  await expect(page.getByRole("alert")).toBeEmpty();
  expect(suivi.erreurs).toEqual([]);
  expect(suivi.horsListe).toEqual([]);
});

// La version du build publié : le tag Git, donné par le workflow. Sans `RRO_VERSION`, non vérifiée.
test("les Réglages affichent le tag de la version", async ({ page }) => {
  const version = process.env.RRO_VERSION ?? "";
  test.skip(version === "", "RRO_VERSION absent : pas de version attendue.");
  await page.goto("/");
  await page.getByTestId("ecran-titre").click();
  await page.getByRole("button", { name: "Réglages" }).click();
  await expect(page.getByTestId("version")).toHaveText(version);
});

test("la page de calibration est servie isolée", async ({ page }) => {
  await page.goto("/calibration.html");

  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true);
});

test("le banc d'essai n'est pas distribué", async ({ request }) => {
  expect((await request.get("/banc.html")).status()).toBe(404);
});

// Sans page 404, Cloudflare Pages renverrait index.html avec un 200 à toute URL inconnue.
test("une URL inconnue renvoie 404, et `_headers` n'est pas servi", async ({ request }) => {
  expect((await request.get("/pas-de-page-ici")).status()).toBe(404);
  expect((await request.get("/_headers")).status()).toBe(404);
});

test("les en-têtes de cache et les types MIME", async ({ request, page }) => {
  const html = await request.get("/");
  expect(html.headers()["cross-origin-opener-policy"]).toBe("same-origin");
  expect(html.headers()["cross-origin-embedder-policy"]).toBe("require-corp");
  expect(html.headers()["cache-control"]).toContain("no-cache");

  for (const wasm of ["/rro_web.wasm", "/rro_page.wasm"]) {
    const r = await request.get(wasm);
    expect(r.headers()["content-type"], wasm).toBe("application/wasm");
    expect(r.headers()["cache-control"], wasm).toContain("no-cache");
  }

  const config = await request.get("/config.json");
  expect(config.headers()["cache-control"]).toContain("no-cache");

  // Le manifeste des Mix livrés change à chaque version (PRD M17, ticket 3).
  const manifeste = await request.get("/content/manifeste.json");
  expect(manifeste.status()).toBe(200);
  expect(manifeste.headers()["cache-control"]).toContain("no-cache");
  expect(manifeste.headers()["cache-control"]).not.toContain("immutable");

  await page.goto("/");
  const script = await page.locator("script[src^='/assets/']").first().getAttribute("src");
  const asset = await request.get(script ?? "");
  expect(asset.status()).toBe(200);
  expect(asset.headers()["cache-control"]).toContain("immutable");
});

// Le premier lot de Mix livrés (#332), publié sur R2 : choisi dans la Bibliothèque, Ascend se
// télécharge (depuis `content.dj-rro.party` sur la démo, depuis l'image dans le container) et se
// joue. Le jeu n'a pas de réglage `?mix=<id>` : le Mix se choisit dans le menu, comme le fait le
// joueur.
//
// Sur une preview `pages.dev`, rien ne se télécharge : la règle CORS du bucket
// (`infra/r2-cors.json`) n'admet que `https://dj-rro.party`.
test("un Mix livré se télécharge et se joue, et des Notes défilent", async ({ page, baseURL }) => {
  const base = new URL(baseURL ?? "http://localhost/");
  test.skip(base.hostname.endsWith(".pages.dev"), "preview pages.dev : le bucket n'admet que dj-rro.party (CORS).");
  const suivi = surveiller(page, base.href);
  await page.goto("/?test");
  const ascend = page
    .getByTestId("mix")
    .filter({ has: page.getByTestId("titre").getByText("Ascend", { exact: true }) });

  await ascend.getByRole("button", { name: /^Ascend/ }).click({ timeout: 60_000 });
  await expect(page.getByTestId("fiche").getByTestId("livre")).toHaveText("Mix livré", { timeout: 60_000 });
  await expect(page.getByRole("button", { name: "Jouer" })).toBeEnabled();
  await page.getByRole("button", { name: "Jouer" }).click();
  await expect(page.getByTestId("hud")).toBeVisible({ timeout: 60_000 });
  const compteur = page.getByTestId("notes-rendues");
  await expect.poll(async () => Number(await compteur.textContent()), { timeout: 60_000 }).toBeGreaterThan(0);

  await expect(page.getByRole("alert")).toBeEmpty();
  expect(suivi.erreurs).toEqual([]);
  expect(suivi.horsListe).toEqual([]);
});
