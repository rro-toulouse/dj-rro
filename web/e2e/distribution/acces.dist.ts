// La démo en ligne est publique (PRD M20, CA-5) : `RRO_ACCES_URLS` liste `dj-rro.party` et les URL
// `pages.dev` (preview comprises), séparées par des virgules ; sans elle (le container), le test est
// sauté. Chaque URL sert la page du jeu, sans jeton ni page de connexion.

import { expect, test } from "@playwright/test";

const URLS = (process.env.RRO_ACCES_URLS ?? "")
  .split(",")
  .map((u) => u.trim())
  .filter((u) => u !== "");

test("la démo se charge sans jeton", async () => {
  test.skip(URLS.length === 0, "RRO_ACCES_URLS absente : pas de démo à tester.");
  for (const url of URLS) {
    // Sans suivre de redirection : une page de connexion servie après une redirection ne compte pas.
    const r = await fetch(url, { redirect: "manual" });
    expect(r.status, url).toBe(200);
    expect(r.headers.get("content-type") ?? "", url).toContain("text/html");
    const page = await r.text();
    expect(page, url).toContain("<title>dj-rro</title>");
    expect(page, url).toContain('<canvas id="scene">');
  }
});
