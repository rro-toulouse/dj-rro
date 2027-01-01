// Sert la page du prototype sur 127.0.0.1 et écrit les captures dans engine/tests/hardware/midi/.
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { GESTES } from "./gestes.js";

const PORT = Number(process.env.PORT ?? 8092);
const ORIGINE = `http://127.0.0.1:${PORT}`;
const SORTIE = process.env.RRO_CAPTURES ?? join(import.meta.dirname, "../../engine/tests/hardware/midi");
const PAGES = {
  "/": ["index.html", "text/html"],
  "/page.js": ["page.js", "text/javascript"],
  "/gestes.js": ["gestes.js", "text/javascript"],
  "/messages.js": ["messages.js", "text/javascript"],
};
const FICHIERS = new Set([...GESTES.map(([nom]) => `${nom}.jsonl`), "verdict.json"]);
const CHEMIN = /^\/captures\/((?:mac|windows|linux)-[a-z0-9-]{1,40})\/([a-z-]+\.jsonl?)$/;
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
    const [, dossier, nom] = CHEMIN.exec(req.url) ?? [];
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
      const cible = join(SORTIE, dossier);
      await mkdir(cible, { recursive: true });
      if (nom.endsWith(".jsonl")) {
        // Une capture refaite garde la précédente.
        await rename(join(cible, nom), join(cible, nom.replace(".jsonl", `.${Date.now()}.jsonl`))).catch((e) => {
          if (e.code !== "ENOENT") {
            throw e;
          }
        });
      }
      await writeFile(join(cible, nom), Buffer.concat(morceaux));
      console.log(`écrit : ${dossier}/${nom} (${taille} octets)`);
      return repondre(200, "ok");
    }
    repondre(404, "Introuvable");
  } catch (e) {
    console.error(e);
    repondre(500, "Erreur");
  }
}).listen(PORT, "127.0.0.1", () => console.log(`Prototype : ${ORIGINE} (Chrome)`));
