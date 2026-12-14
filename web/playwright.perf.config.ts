// Mesure de performance du jeu (PRD M14, CA-5) : `npm run perf`, sur le poste de dev seulement, dans
// le Chrome installé (pas le Chromium de Playwright), avec affichage et le GPU du poste. La CI ne
// mesure aucune performance (pas de GPU sur les runners). Le Mix de 64 s est écrit dans
// target/mix-perf par `gen-test-mix perf` avant le lancement (script npm `perf`).

import { defineConfig } from "@playwright/test";

const PORT = 5198;

export default defineConfig({
  testDir: "e2e",
  testMatch: "*.perf.ts",
  timeout: 300_000,
  reporter: "list",
  workers: 1,
  use: { baseURL: `http://localhost:${PORT}/`, browserName: "chromium", channel: "chrome", headless: false, locale: "fr-FR" },
  webServer: {
    command: `npm run dev -- --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/`,
    reuseExistingServer: true,
  },
});
