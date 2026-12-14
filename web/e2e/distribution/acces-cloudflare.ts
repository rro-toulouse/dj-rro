// Le jeton de service de Cloudflare Access pour la démo (`RRO_ACCESS_ID`, `RRO_ACCESS_SECRET`).
// Il passe par `extraHTTPHeaders` pour `request`, mais le navigateur ne l'envoie qu'à l'origine du
// jeu : sur une autre origine (le bucket de l'audio), ces en-têtes déclencheraient un preflight CORS
// refusé.

import { test as base } from "@playwright/test";

export { expect, type Page } from "@playwright/test";

export const test = base.extend({
  context: async ({ context, baseURL, extraHTTPHeaders }, use) => {
    if (extraHTTPHeaders && baseURL) {
      const origine = new URL(baseURL).origin;
      await context.setExtraHTTPHeaders({});
      await context.route(
        (url) => url.origin === origine,
        (route) => route.continue({ headers: { ...route.request().headers(), ...extraHTTPHeaders } }),
      );
    }
    await use(context);
  },
});
