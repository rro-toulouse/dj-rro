// Playwright de la distribution (PRD M19) : les mêmes tests contre le container local (CA-1),
// l'image tirée de GHCR (CA-2) et la démo en ligne (CA-3), sans `webServer` : le serveur est déjà
// lancé ailleurs. Variables d'environnement :
// - `RRO_URL` : l'URL du jeu, `http://localhost:8080/` par défaut (`docker compose up --build`) ;
// - `RRO_ORIGINES` : les origines permises en plus de celle de la page, séparées par des virgules
//   (`https://content.dj-rro.party` pour la démo) ;
// - `RRO_ACCESS_ID` et `RRO_ACCESS_SECRET` : le jeton de service de Cloudflare Access, pour la démo.

import { defineConfig } from "@playwright/test";

const id = process.env.RRO_ACCESS_ID;
const secret = process.env.RRO_ACCESS_SECRET;

export default defineConfig({
  testDir: "e2e/distribution",
  testMatch: "*.dist.ts",
  timeout: 120_000,
  reporter: "list",
  use: {
    baseURL: process.env.RRO_URL ?? "http://localhost:8080/",
    browserName: "chromium",
    headless: true,
    // L'interface en français (PRD M18), celle que lisent les tests.
    locale: "fr-FR",
    extraHTTPHeaders: id && secret ? { "CF-Access-Client-Id": id, "CF-Access-Client-Secret": secret } : undefined,
  },
});
