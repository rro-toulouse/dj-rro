# Distribution: the online demo

PRD M19, ticket 3 (#302) · ADR 0014, 0016, 0019, 0020.

The demo is the static build of the game, served by Cloudflare Pages at `https://dj-rro.party`. The audio
of the Shipped Mixes is in a public R2 bucket, at `https://content.dj-rro.party`. Until M20, the whole
site is behind Cloudflare Access.

## What is versioned

| File | Role |
|---|---|
| `web/public/_headers` | COOP/COEP and cache, the same as the container's `Caddyfile`. Pages does not serve it. |
| `web/public/404.html` | Page for unknown URLs. Without it, Pages is in SPA mode and answers `index.html` with a 200 for any URL. |
| `infra/r2-cors.json` | CORS rule of the bucket: `GET` and `HEAD` from `https://dj-rro.party`. |
| `.github/workflows/demo.yml` | Build, CORS rule, `wrangler pages deploy`, then the Playwright distribution tests. |

The **Démo** workflow runs on a `v*` tag, the same as the GHCR image's, or by hand
(`workflow_dispatch`):
- started from `main` or on a tag, it deploys to production (`dj-rro.party`);
- started from another branch, it creates a preview at `<hash>.dj-rro.pages.dev`.

The build writes `config.json` with `{ "contenu": "https://content.dj-rro.party/" }`. The game loads
the audio with `fetch()` in CORS mode. With COEP `require-corp`, CORS is enough: the bucket does not need
CORP.

## One-off manual settings

These steps need the Cloudflare dashboard and the repo settings. They are only done
once.

### 1. The domain

1. Add `dj-rro.party` to the Cloudflare account (Cloudflare Registrar, or the registrar's DNS servers
   pointed to Cloudflare).
2. Wait until the zone is **Active**.

### 2. The Pages project

1. **Workers & Pages** > **Create** > **Pages** > **Use direct upload**, project name: `dj-rro`.
   Do not connect it to Git: the workflow deploys.
   Alternatively: `npx wrangler pages project create dj-rro --production-branch main`.
2. Check that the production branch is `main` (**Settings** > **Builds & deployments**).
3. **Custom domains** > **Set up a custom domain** > `dj-rro.party`. Cloudflare creates the DNS
   record.
4. `www` redirects to the bare domain:
   - **DNS** > **Records**: `AAAA`, name `www`, content `100::`, **Proxied**;
   - **Rules** > **Redirect Rules** > template **Redirect from WWW to root**, code 301, keeping the
     path and the query string.

### 3. The audio R2 bucket

1. **R2** > **Create bucket**, name: `dj-rro-content`.
2. In the bucket, **Settings** > **Custom Domains** > **Connect Domain** > `content.dj-rro.party`.
   The bucket is public through this domain only: leave the `r2.dev` URL disabled.
3. The CORS rule is not entered by hand: the workflow applies it from `infra/r2-cors.json`.
4. The audio is immutable: it is uploaded with `Cache-Control: public, max-age=31536000, immutable`
   by `tools/publish-content.mjs` (`docs/content/production.md`).

The bucket stays public even before M20: its content is under a free licence and owes nothing to any
other game (PRD M19).

### 4. Cloudflare Access

Access protects `dj-rro.party` **and** `pages.dev`, preview URLs included. Otherwise, `pages.dev`
bypasses the protection.

1. **Zero Trust** > **Settings** > **Authentication**: enable **One-time PIN**.
2. **Zero Trust** > **Access** > **Service credentials** > **Service Tokens** > **Create Service
   Token**, name `playwright-ci`, any duration. Note the **Client ID** and the **Client Secret**:
   the secret is only shown once.
3. **Zero Trust** > **Access** > **Applications** > **Add an application** > **Self-hosted**,
   name `dj-rro`, with three public domains:
   - `dj-rro.party`;
   - `dj-rro.pages.dev`;
   - `*.dj-rro.pages.dev` (the previews).
4. Two policies on this application:
   - **Allow**, *Include* > *Emails*: the maintainer's address. Login method: One-time PIN;
   - **Service Auth**, *Include* > *Service Token*: `playwright-ci`.
5. The subdomain `content.dj-rro.party` is **not** in the application: the game loads the audio from it
   without an Access cookie.

### 5. The API token and the repo secrets

1. **My Profile** > **API Tokens** > **Create Token** > **Create Custom Token**, name
   `dj-rro-demo`, with two permissions only:
   - *Account* > **Cloudflare Pages** > **Edit** (deployment);
   - *Account* > **Workers R2 Storage** > **Edit** (the bucket's CORS rule).

   *Account Resources*: the project's only account. No zone or user permission.
2. Note the **Account ID** (account home page, right-hand column).
3. In the GitHub repo, **Settings** > **Secrets and variables** > **Actions** > **New repository
   secret**:

   | Secret | Value |
   |---|---|
   | `CLOUDFLARE_API_TOKEN` | the `dj-rro-demo` token |
   | `CLOUDFLARE_ACCOUNT_ID` | the Account ID |
   | `CF_ACCESS_CLIENT_ID` | the Client ID of the `playwright-ci` service token |
   | `CF_ACCESS_CLIENT_SECRET` | its Client Secret |

## First deployment and checks

1. **Actions** > **Démo** > **Run workflow** on `main`. The `deployer` job applies the CORS rule
   and deploys; the `verifier` job runs the distribution tests against `https://dj-rro.party/`.
2. The `verifier` job must be green:
   - the page is `crossOriginIsolated`, the WASM loads, the demonstration plays;
   - no error in the console, and no request outside the page and `content.dj-rro.party`
     (CA-4);
   - COOP/COEP headers, cache and MIME types, 404 on an unknown URL;
   - without a token, `dj-rro.party`, `dj-rro.pages.dev` and the deployment URL redirect to
     `*.cloudflareaccess.com` (CA-5).
3. By hand, in a private window:
   - `https://dj-rro.party` asks for a code received by email, then the game loads;
   - `https://www.dj-rro.party/x?y` redirects to `https://dj-rro.party/x?y`;
   - `https://dj-rro.pages.dev` also asks for the code;
   - in the console: `crossOriginIsolated` is `true`.
4. The CORS rule applied: `npx wrangler r2 bucket cors list dj-rro-content`.

The test of the Shipped Mix played from `content.dj-rro.party` (CA-3) waits for the first Shipped Mix to be
published on R2 (`docs/content/production.md`, PRD M17 ticket 4): until then, it is marked `fixme`.

## Checking locally

`wrangler pages dev` serves a folder like Pages, `_headers` and `404.html` included. Wrangler needs
Node 22.12 or later.

```powershell
cd web; npm run build; Set-Content dist/config.json '{ "contenu": "https://content.dj-rro.party/" }'
```

```powershell
npx wrangler@4.171.1 pages dev dist --port 8788
```

```powershell
$env:RRO_URL = "http://127.0.0.1:8788/"; npx playwright test -c playwright.distribution.config.ts
```

Wrangler only rereads `_headers` at startup: restart it after a change.
