// Captures des écrans en anglais et en français, en 16:9 et en 32:9 (PRD M18, CA-4, `manuel`) :
// `npm run captures`, à la demande, jamais dans la CI. Les PNG vont dans web/captures/ (ignoré par
// git). Le port est à part (5197), pour tourner à côté de `npm run e2e` ou d'un serveur de dev.

import { defineConfig } from "@playwright/test";

const PORT = Number(process.env.RRO_CAPTURES_PORT ?? 5197);

export default defineConfig({
  testDir: "e2e",
  testMatch: "*.captures.ts",
  timeout: 240_000,
  reporter: "list",
  workers: 2,
  use: { baseURL: `http://localhost:${PORT}/`, browserName: "chromium", headless: true },
  webServer: {
    command: `npm run dev -- --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/`,
    reuseExistingServer: false,
  },
});
