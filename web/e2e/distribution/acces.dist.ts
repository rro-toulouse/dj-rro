// Cloudflare Access devant la démo en ligne (PRD M19, CA-5 ; PRD M20, CA-5). `RRO_ACCES_URLS` liste
// `dj-rro.party` et les URL `pages.dev` (preview comprises), séparées par des virgules ; sans elle
// (le container), les tests sont sautés. `RRO_ACCES` dit ce qui est attendu sans jeton :
// - `protegee` (par défaut), jusqu'à la bascule de M20 : chaque URL renvoie vers la page de connexion
//   d'Access ;
// - `publique`, à partir de la bascule (Access retiré) : chaque URL sert la page du jeu.

import { expect, test } from "@playwright/test";

const URLS = (process.env.RRO_ACCES_URLS ?? "")
  .split(",")
  .map((u) => u.trim())
  .filter((u) => u !== "");

const ACCES = process.env.RRO_ACCES?.trim() || "protegee";
if (ACCES !== "protegee" && ACCES !== "publique") {
  throw new Error(`RRO_ACCES vaut « ${ACCES} » : attendu « protegee » ou « publique ».`);
}

// Le `fetch` de Node, pas `request.newContext()` : sous le runner, ce dernier reprend les
// `extraHTTPHeaders` de la configuration, donc le jeton de service.

test("sans jeton, la démo renvoie vers la page d'Access", async () => {
  test.skip(URLS.length === 0, "RRO_ACCES_URLS absente : pas de démo à tester.");
  test.skip(ACCES !== "protegee", "RRO_ACCES=publique : la démo n'est plus derrière Access.");
  for (const url of URLS) {
    const r = await fetch(url, { redirect: "manual" });
    expect(r.status, url).toBeGreaterThanOrEqual(300);
    expect(r.status, url).toBeLessThan(400);
    expect(new URL(r.headers.get("location") ?? "", url).hostname, url).toMatch(/\.cloudflareaccess\.com$/);
  }
});

test("sans jeton, la démo se charge", async () => {
  test.skip(URLS.length === 0, "RRO_ACCES_URLS absente : pas de démo à tester.");
  test.skip(ACCES !== "publique", "RRO_ACCES=protegee : la démo est encore derrière Access.");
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
