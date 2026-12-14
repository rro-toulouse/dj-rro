// Playwright (PRD M12, ticket 5) : Chrome sans affichage, sur le serveur de dev de Vite, seul à
// servir la route /golden/. `npm run e2e` construit rro_web.wasm d'abord.
//
// Images de référence (PRD M14, CA-4) : dans e2e/__images__/, suffixées par la plateforme du runner
// qui les a produites. Tolérance du rendu logiciel : 0,2 par pixel (YIQ) et 1 % de pixels différents.
//
// Langue (PRD M18) : le navigateur est en fr-FR, l'interface (réglage « auto ») en français, celle que
// les tests existants lisent. Les tests de langue (langue.e2e.ts) changent de locale.

import { defineConfig } from "@playwright/test";

// Port du serveur de dev : `RRO_E2E_PORT` permet de lancer deux `npm run e2e` en même temps sur une
// machine (deux worktrees, ou deux runners) sans qu'ils se disputent le port, 5199 par défaut.
const PORT = Number(process.env.RRO_E2E_PORT ?? 5199);

export default defineConfig({
  testDir: "e2e",
  testMatch: "*.e2e.ts",
  timeout: 120_000,
  reporter: "list",
  snapshotPathTemplate: "{testDir}/__images__/{testFileName}/{arg}-{platform}{ext}",
  expect: { toHaveScreenshot: { threshold: 0.2, maxDiffPixelRatio: 0.01 } },
  use: { baseURL: `http://localhost:${PORT}/`, browserName: "chromium", headless: true, locale: "fr-FR" },
  webServer: {
    command: `npm run dev -- --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/`,
    reuseExistingServer: !process.env.CI,
  },
});
