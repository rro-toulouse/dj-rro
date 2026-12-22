// Playwright de la distribution (PRD M19) : les mêmes tests contre le container local (CA-1),
// l'image tirée de GHCR (CA-2) et la démo en ligne (CA-3), sans `webServer` : le serveur est déjà
// lancé ailleurs. Variables d'environnement :
// - `RRO_URL` : l'URL du jeu, `http://localhost:8080/` par défaut (`docker compose up --build`) ;
// - `RRO_ORIGINES` : les origines permises en plus de celle de la page, séparées par des virgules
//   (`https://content.dj-rro.party` pour la démo) ;
// - `RRO_VERSION` : le tag que les Réglages doivent afficher ; vide, il n'est pas vérifié ;
// - `RRO_ACCES_URLS` : les URL de la démo qui doivent servir le jeu sans jeton (acces.dist.ts).

import { defineConfig } from "@playwright/test";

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
  },
});
