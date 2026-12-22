// Vite du front web (PRD M12, ticket 4). Les SharedArrayBuffer exigent une page isolée : les en-têtes
// COOP/COEP sont envoyés par le serveur de dev et par `vite preview`. La route des golden n'existe
// qu'en dev (Playwright, ticket 5) : elle est absente du build. Svelte sert aux écrans en DOM (PRD
// M14) ; index.html est le jeu (ticket 3), banc.html le banc d'essai du moteur de M12, et
// calibration.html la page de la calibration de la latence (ticket 5). banc.html n'est servi qu'en
// dev : il dépend de la route des golden, et le build de production n'a que le jeu et la
// calibration (PRD M19, ticket 1).
//
// Les Mix livrés (PRD M17, ticket 3) : le build copie content/ (manifeste, `mix.json` et Charts) dans
// dist/content/ ; le serveur de dev le sert sous /content/, sans l'audio. La fixture de e2e/contenu/
// est servie en dev sous /content-test/, que le réglage `contenu` (mode test) donne au jeu : un
// manifeste de Mix golden, avec leurs `mix.json` et Charts sous /content-test/<slug>/ et leur audio
// sous /content-test/<empreinte>/, comme l'origine du contenu. Le dev n'a pas de config.json.

import { createReadStream, readdirSync, readFileSync, statSync } from "node:fs";
import type { ServerResponse } from "node:http";
import { extname, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig, type Plugin } from "vite";
import { versionDuBuild } from "./scripts/version";

const ISOLATION = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
};

const GOLDEN = fileURLToPath(new URL("../engine/tests/golden", import.meta.url));
const CONTENU = fileURLToPath(new URL("../content", import.meta.url));
const FIXTURE_CONTENU = fileURLToPath(new URL("e2e/contenu", import.meta.url));

const TYPES: Record<string, string> = {
  ".json": "application/json",
  ".wav": "audio/wav",
  ".flac": "audio/flac",
  ".opus": "audio/ogg",
};

/** Envoie le fichier `chemin`, avec son type. */
function envoyer(res: ServerResponse, chemin: string): void {
  res.setHeader("Content-Type", TYPES[extname(chemin)] ?? "application/octet-stream");
  createReadStream(chemin).pipe(res);
}

/** `/golden/<chemin>` sert engine/tests/golden/ ; `/golden/index.json` en liste les fichiers. */
function routeGolden(): Plugin {
  return {
    name: "rro-golden",
    apply: "serve",
    configureServer(serveur) {
      serveur.middlewares.use("/golden", (req, res, next) => {
        const url = decodeURIComponent((req.url ?? "/").split("?")[0]);
        if (url === "/index.json") {
          const fichiers = readdirSync(GOLDEN, { recursive: true, withFileTypes: true })
            .filter((f) => f.isFile())
            .map((f) => relative(GOLDEN, resolve(f.parentPath, f.name)).split(sep).join("/"));
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify(fichiers));
          return;
        }
        const chemin = resolve(GOLDEN, `.${url}`);
        if (!chemin.startsWith(GOLDEN + sep) || !statSync(chemin, { throwIfNoEntry: false })?.isFile()) {
          next();
          return;
        }
        envoyer(res, chemin);
      });
    },
  };
}

/** En dev, `/content/` sert content/, `/content-test/` la fixture des Mix livrés (voir l'en-tête),
 * `/content-vide/` un manifeste sans Mix, et
 * `/config.json` n'existe pas. Un fichier absent répond 404, pas index.html. */
function routeContenuDeTest(): Plugin {
  const lire = (nom: string) => JSON.parse(readFileSync(resolve(FIXTURE_CONTENU, nom), "utf8"));
  return {
    name: "rro-contenu-de-test",
    apply: "serve",
    configureServer(serveur) {
      serveur.middlewares.use("/config.json", (_req, res) => {
        res.statusCode = 404;
        res.end();
      });
      serveur.middlewares.use("/content/", (req, res) => {
        const chemin = resolve(CONTENU, `.${decodeURIComponent((req.url ?? "/").split("?")[0])}`);
        if (!chemin.startsWith(CONTENU + sep) || !statSync(chemin, { throwIfNoEntry: false })?.isFile()) {
          res.statusCode = 404;
          res.end();
          return;
        }
        envoyer(res, chemin);
      });
      // Un contenu sans Mix livré, pour les tests qui partent d'une Bibliothèque vide.
      serveur.middlewares.use("/content-vide/", (req, res) => {
        if ((req.url ?? "").split("?")[0] === "/manifeste.json") {
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ format: 1, mixes: [] }));
          return;
        }
        res.statusCode = 404;
        res.end();
      });
      serveur.middlewares.use("/content-test/", (req, res) => {
        const url = decodeURIComponent((req.url ?? "/").split("?")[0]);
        // Relus à chaque requête : la fixture se modifie sans redémarrer le serveur.
        const manifeste = lire("manifeste.json") as { mixes: { slug: string; empreinte: string; audio: string[] }[] };
        const golden = lire("golden.json") as Record<string, string>;
        if (url === "/manifeste.json") {
          envoyer(res, resolve(FIXTURE_CONTENU, "manifeste.json"));
          return;
        }
        const [, dossier, ...reste] = url.split("/");
        const fichier = reste.join("/");
        const parSlug = manifeste.mixes.find((m) => m.slug === dossier);
        const parEmpreinte = manifeste.mixes.find((m) => m.empreinte === dossier);
        const servi =
          parSlug && /^(mix|chart_\w+)\.json$/.test(fichier)
            ? golden[parSlug.slug]
            : parEmpreinte && parEmpreinte.audio.includes(fichier)
              ? golden[parEmpreinte.slug]
              : undefined;
        const chemin = servi === undefined ? undefined : resolve(GOLDEN, servi, fichier);
        if (!chemin || !chemin.startsWith(GOLDEN + sep) || !statSync(chemin, { throwIfNoEntry: false })?.isFile()) {
          res.statusCode = 404;
          res.end();
          return;
        }
        envoyer(res, chemin);
      });
    },
  };
}

/** Au build, content/ est copié tel quel dans dist/content/ (voir l'en-tête). */
function copieDuContenu(): Plugin {
  return {
    name: "rro-copie-du-contenu",
    apply: "build",
    generateBundle() {
      if (!statSync(resolve(CONTENU, "manifeste.json"), { throwIfNoEntry: false })?.isFile()) {
        this.error(`${CONTENU}/manifeste.json manque : le jeu n'aurait pas de Mix livrés.`);
      }
      for (const f of readdirSync(CONTENU, { recursive: true, withFileTypes: true }).filter((f) => f.isFile())) {
        const chemin = resolve(f.parentPath, f.name);
        this.emitFile({ type: "asset", fileName: `content/${relative(CONTENU, chemin).split(sep).join("/")}`, source: readFileSync(chemin) });
      }
    },
  };
}

/** Le WASM d'ONNX Runtime ne part pas avec le jeu : il dépasse la taille de fichier de Cloudflare
 * Pages, et vient de l'origine du contenu avec le modèle (src/separation/modele.ts). */
function sansWasmOnnx(): Plugin {
  return {
    name: "rro-sans-wasm-onnx",
    apply: "build",
    generateBundle(_options, bundle) {
      for (const nom of Object.keys(bundle).filter((n) => /ort-wasm.*\.wasm$/.test(n))) {
        delete bundle[nom];
      }
    },
  };
}

export default defineConfig({
  define: { __RRO_VERSION__: JSON.stringify(versionDuBuild()) },
  plugins: [svelte(), routeGolden(), routeContenuDeTest(), copieDuContenu(), sansWasmOnnx()],
  // Les Workers ne prennent pas les plugins du jeu : ils importent i18n, dont les runes Svelte se compilent.
  worker: { plugins: () => [svelte(), sansWasmOnnx()] },
  optimizeDeps: { exclude: ["onnxruntime-web"] },
  build: {
    rollupOptions: {
      input: {
        index: fileURLToPath(new URL("index.html", import.meta.url)),
        calibration: fileURLToPath(new URL("calibration.html", import.meta.url)),
      },
    },
  },
  server: { headers: ISOLATION },
  preview: { headers: ISOLATION },
});
