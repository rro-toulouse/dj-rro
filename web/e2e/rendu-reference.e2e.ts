// Images de référence du rendu (PRD M14, CA-4, ticket 6) : la démonstration figée à huit instants
// de la Timeline de démonstration, un en Euphoria (réglage `instant`), caméra fixe de M8, fenêtre de 1280 × 720 à
// une densité de 1. Le rendu WebGL est forcé en logiciel (SwiftShader) : il ne dépend pas du GPU du
// poste, et la tolérance couvre les écarts d'arrondi du rendu logiciel.
//
// Les images sont produites par le runner de la CI, jamais sur le poste de dev : voir
// docs/web/images-de-reference.md. Leur nom porte la plateforme du runner : `-linux`, celle des
// runners de GitHub (ADR 0020).

import { expect, test } from "@playwright/test";

test.use({
  viewport: { width: 1280, height: 720 },
  deviceScaleFactor: 1,
  launchOptions: { args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] },
});

/** Instants figés, en secondes depuis le début de la lecture, et ce qu'ils montrent. */
const INSTANTS = [
  { instant: 3, nom: "taps-accord-tenue" },
  { instant: 8.25, nom: "scratch-crossfades-spike" },
  { instant: 12.2, nom: "zone-freestyle" },
  { instant: 14, nom: "freestyle-euphoria-effet" },
  { instant: 17.6, nom: "zones-effets-sample" },
  { instant: 20.3, nom: "zone-scratch" },
  { instant: 22.7, nom: "zone-centre-force" },
  { instant: 8.25, nom: "euphorie", reglage: "&euphorie" },
];

for (const { instant, nom, reglage = "" } of INSTANTS) {
  test(`rendu figé à ${instant} s : ${nom}`, async ({ page }) => {
    const erreurs: string[] = [];
    page.on("pageerror", (e) => erreurs.push(e.message));
    await page.goto(`/?instant=${instant}&test${reglage}`);
    await expect.poll(async () => Number(await page.getByTestId("notes-rendues").textContent()), { timeout: 30_000 }).toBeGreaterThan(0);
    // Le compteur du mode test n'est pas le rendu : caché plutôt que masqué (un masque de
    // Playwright laisserait un rectangle magenta dans l'image).
    await page.addStyleTag({ content: "#compteur { visibility: hidden; }" });
    // Deux captures identiques de suite font une image stable : en rendu logiciel, sur les 2 cœurs
    // d'un runner Linux, chacune prend plusieurs secondes.
    await expect(page).toHaveScreenshot(`${nom}.png`, { timeout: 30_000 });
    expect(erreurs).toEqual([]);
  });
}
