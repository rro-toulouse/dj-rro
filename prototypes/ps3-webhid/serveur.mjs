// Sert la page du prototype sur 127.0.0.1 et écrit les captures dans engine/tests/hardware/ps3/.
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";

const PORT = Number(process.env.PORT ?? 8091);
const ORIGINE = `http://127.0.0.1:${PORT}`;
const SORTIE = process.env.RRO_CAPTURES ?? join(import.meta.dirname, "../../engine/tests/hardware/ps3");
const PAGES = {
  "/": ["index.html", "text/html"],
  "/page.js": ["page.js", "text/javascript"],
  "/rapport.js": ["rapport.js", "text/javascript"],
};
const FICHIERS = new Set([
  ...["repos", "crossfader", "platine-horaire", "platine-antihoraire", "boutons", "dial", "eteinte"].map((n) => `${n}.jsonl`),
  "verdict.json",
]);
const TAILLE_MAX = 16 * 1024 * 1024;

createServer(async (req, res) => {
  const repondre = (code, texte, type = "text/plain") =>
    res.writeHead(code, { "Content-Type": `${type}; charset=utf-8`, "Cache-Control": "no-store" }).end(texte);
  try {
    if (req.headers.host !== `127.0.0.1:${PORT}`) {
      return repondre(403, `Ouvre ${ORIGINE}`);
    }
    if (req.method === "GET" && Object.hasOwn(PAGES, req.url)) {
      const [fichier, type] = PAGES[req.url];
      return repondre(200, await readFile(join(import.meta.dirname, fichier)), type);
    }
    const nom = req.url.replace(/^\/captures\//, "");
    if (req.method === "POST" && req.headers.origin === ORIGINE && FICHIERS.has(nom)) {
      const morceaux = [];
      let taille = 0;
      for await (const m of req) {
        taille += m.length;
        if (taille > TAILLE_MAX) {
          return repondre(413, "Trop gros");
        }
        morceaux.push(m);
      }
      await mkdir(SORTIE, { recursive: true });
      if (nom.endsWith(".jsonl")) {
        // Une capture refaite garde la précédente.
        await rename(join(SORTIE, nom), join(SORTIE, nom.replace(".jsonl", `.${Date.now()}.jsonl`))).catch((e) => {
          if (e.code !== "ENOENT") {
            throw e;
          }
        });
      }
      await writeFile(join(SORTIE, nom), Buffer.concat(morceaux));
      console.log(`écrit : ${nom} (${taille} octets)`);
      return repondre(200, "ok");
    }
    repondre(404, "Introuvable");
  } catch (e) {
    console.error(e);
    repondre(500, "Erreur");
  }
}).listen(PORT, "127.0.0.1", () => console.log(`Prototype : ${ORIGINE} (Chrome ou Edge)`));
