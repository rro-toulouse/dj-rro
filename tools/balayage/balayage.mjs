// Balayage des termes interdits (PRD M20, ticket 1), en Node sans dépendance.
//
// Le repo ne garde que des empreintes SHA-256 des termes normalisés (`empreintes.txt`) : la liste en
// clair reste chez le mainteneur. Le texte est découpé en mots (lettres et chiffres, sans accents, en
// minuscules) et chaque suite de 1 à 3 mots est hachée puis cherchée dans la liste. Un terme marqué
// `prefixe` touche aussi le début d'un mot plus long. Dans un binaire, seules les chaînes ASCII
// imprimables de 6 caractères ou plus sont lues, et seuls les termes marqués `binaire` (5 caractères
// ou plus, motifs de chemins compris) y sont cherchés.
//
// Le rapport donne l'endroit, la ligne et le début de l'empreinte, jamais le terme : un chemin ou
// un nom de branche qui en contient un est imprimé masqué.
//
//   node tools/balayage/balayage.mjs [--commits <plage>] [--branche <nom>] [--refs] [--liste <f>]
//   node tools/balayage/balayage.mjs ajouter <famille> [--prefixe] [--liste <f>]
//
// `ajouter` lit les termes sur l'entrée, un par ligne (sans écho au clavier) : jamais en argument,
// pour qu'ils ne restent pas dans l'historique du shell.

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

export const LISTE_PAR_DEFAUT = join(dirname(fileURLToPath(import.meta.url)), "empreintes.txt");
export const FAMILLES = ["jeu", "disque", "communaute", "titres", "personnel"];
/** Fichiers jamais balayés : les empreintes `sha512` de package-lock.json contiennent des termes
 * courts par hasard. */
export const EXCLUS = ["package-lock.json"];
const SUITE_MAX = 3;
const CHAINE_BINAIRE_MIN = 6;
const TERME_BINAIRE_MIN = 5;
const MOT = /[\p{L}\p{N}]+/gu;

/** Minuscules, sans accents, mots séparés par une espace. */
export function normaliser(texte) {
  return mots(texte)
    .map((m) => m.mot)
    .join(" ");
}

function mots(texte) {
  const sansAccents = texte.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  // NFD ne change pas la longueur des caractères ASCII : les positions servent au masquage, qui ne
  // vise que des chemins et des noms de refs.
  return [...sansAccents.matchAll(MOT)].map((m) => ({ mot: m[0], debut: m.index, fin: m.index + m[0].length }));
}

export function empreinte(terme) {
  return sha256(normaliser(terme));
}

function sha256(texte) {
  return createHash("sha256").update(texte).digest("hex");
}

/** La ligne de `empreintes.txt` d'un terme : empreinte, famille, options. Jamais le terme. */
export function ligneDeListe(terme, famille, prefixe) {
  const options = [];
  if (prefixe) options.push("prefixe");
  if (normaliser(terme).length >= TERME_BINAIRE_MIN) options.push("binaire");
  return [empreinte(terme), famille, ...options].join(" ");
}

export function lireListe(texte) {
  const termes = new Map();
  for (const brute of texte.split(/\r?\n/)) {
    const ligne = brute.trim();
    if (!ligne || ligne.startsWith("#")) continue;
    const [hash, famille, ...options] = ligne.split(/\s+/);
    if (!/^[0-9a-f]{64}$/.test(hash) || !famille) throw new Error(`ligne de liste invalide : ${ligne.slice(0, 80)}`);
    termes.set(hash, { famille, prefixe: options.includes("prefixe"), binaire: options.includes("binaire") });
  }
  return { termes };
}

/** Les correspondances d'une ligne de texte : empreinte et position des mots touchés. */
function correspondances(ligne, liste, binaire) {
  const ms = mots(ligne);
  const trouvees = [];
  const garder = (h, debut, fin) => {
    const t = liste.termes.get(h);
    if (t && (!binaire || t.binaire)) trouvees.push({ empreinte: h, famille: t.famille, debut, fin });
  };
  for (let i = 0; i < ms.length; i++) {
    for (let n = 1; n <= SUITE_MAX && i + n <= ms.length; n++) {
      const suite = ms.slice(i, i + n);
      garder(sha256(suite.map((m) => m.mot).join(" ")), suite[0].debut, suite[n - 1].fin);
    }
    for (const l of longueursPrefixes(liste)) {
      if (ms[i].mot.length > l) {
        const h = sha256(ms[i].mot.slice(0, l));
        if (liste.termes.get(h)?.prefixe) garder(h, ms[i].debut, ms[i].debut + l);
      }
    }
  }
  return trouvees;
}

/** Les longueurs de préfixe à essayer. Les empreintes ne disent pas la longueur des termes : on
 * essaie toutes les longueurs plausibles d'un préfixe court. */
function longueursPrefixes(liste) {
  if (!liste.prefixes) {
    liste.prefixes = [...liste.termes.values()].some((t) => t.prefixe) ? [2, 3, 4, 5, 6, 7, 8] : [];
  }
  return liste.prefixes;
}

/** Un contenu est binaire s'il contient un octet nul dans ses 8000 premiers octets (comme Git). */
export function estBinaire(octets) {
  return octets.subarray(0, 8000).includes(0);
}

/** Les occurrences d'un texte ou d'un binaire : ligne (0 dans un binaire), empreinte, famille. */
export function balayerTexte(contenu, liste, { binaire = false } = {}) {
  if (binaire) {
    const chaines = Buffer.from(contenu).toString("latin1").match(new RegExp(`[\\x20-\\x7e]{${CHAINE_BINAIRE_MIN},}`, "g")) ?? [];
    return chaines.flatMap((c) => correspondances(c, liste, true).map((o) => ({ ligne: 0, empreinte: o.empreinte, famille: o.famille })));
  }
  const texte = typeof contenu === "string" ? contenu : Buffer.from(contenu).toString("utf8");
  return texte.split("\n").flatMap((l, i) =>
    correspondances(l, liste, false).map((o) => ({ ligne: i + 1, empreinte: o.empreinte, famille: o.famille })),
  );
}

/** Le texte avec chaque terme trouvé remplacé par des astérisques. */
export function masquer(texte, liste) {
  let masque = texte;
  for (const o of correspondances(texte, liste, false)) {
    masque = masque.slice(0, o.debut) + "*".repeat(o.fin - o.debut) + masque.slice(o.fin);
  }
  return masque;
}

function git(racine, ...args) {
  return execFileSync("git", args, { cwd: racine, encoding: "utf8", maxBuffer: 1 << 30 });
}

/** Un auteur accepté : une adresse `noreply` de GitHub (CA-2), d'un compte, d'un bot ou de GitHub. */
export function estNoreply(adresse) {
  return /@users\.noreply\.github\.com$/i.test(adresse) || /^noreply@github\.com$/i.test(adresse);
}

/**
 * Balaie un repo : chemins et contenus des fichiers suivis, puis, si demandé, les messages, auteurs
 * et committers d'une plage de commits, un nom de branche et les refs. Renvoie les occurrences et
 * les commits dont l'auteur n'est pas une adresse `noreply`.
 */
export function balayerDepot({ racine, liste, commits, branche, refs = false }) {
  const occurrences = [];
  const noter = (ou, trouvees) => occurrences.push(...trouvees.map((o) => ({ ou, ...o })));

  for (const chemin of git(racine, "ls-files", "-z").split("\0").filter(Boolean)) {
    if (EXCLUS.includes(basename(chemin))) continue;
    noter(chemin, balayerTexte(chemin, liste).map((o) => ({ ...o, ligne: 0 })));
    const fichier = join(racine, chemin);
    if (!existsSync(fichier)) continue;
    let octets;
    try {
      octets = readFileSync(fichier);
    } catch {
      continue; // un dossier (sous-module) ou un lien illisible
    }
    noter(chemin, balayerTexte(octets, liste, { binaire: estBinaire(octets) }));
  }

  const auteurs = [];
  if (commits) {
    const log = git(racine, "log", "-z", "--format=%H%x1f%an%x1f%ae%x1f%cn%x1f%ce%x1f%B", commits, "--");
    for (const brut of log.split("\0").filter((c) => c.trim())) {
      const [sha, an, ae, cn, ce, message] = brut.replace(/^\n/, "").split("\x1f");
      noter(`commit ${sha} (message)`, balayerTexte(message, liste));
      noter(`commit ${sha} (auteur)`, balayerTexte(`${an} <${ae}>`, liste).map((o) => ({ ...o, ligne: 0 })));
      noter(`commit ${sha} (committer)`, balayerTexte(`${cn} <${ce}>`, liste).map((o) => ({ ...o, ligne: 0 })));
      if (!estNoreply(ae)) auteurs.push(sha);
    }
  }

  const noms = [];
  if (branche) noms.push(`branche ${branche}`);
  if (refs) {
    for (const r of git(racine, "for-each-ref", "--format=%(refname)", "refs/heads", "refs/remotes", "refs/tags").split("\n")) {
      if (r) noms.push(`ref ${r}`);
    }
  }
  for (const nom of noms) noter(nom, balayerTexte(nom, liste).map((o) => ({ ...o, ligne: 0 })));

  return { occurrences, auteurs };
}

/** Le rapport : une ligne par occurrence, puis le compte par famille. Aucun terme en clair. */
export function rapport({ occurrences, auteurs }, liste) {
  const lignes = occurrences.map((o) => `${masquer(o.ou, liste)}:${o.ligne} ${o.empreinte.slice(0, 12)} ${o.famille}`);
  lignes.push(...auteurs.map((sha) => `commit ${sha} : auteur hors noreply`));
  const parFamille = new Map();
  for (const o of occurrences) parFamille.set(o.famille, (parFamille.get(o.famille) ?? 0) + 1);
  const resume = [
    `${occurrences.length} occurrence(s) de termes interdits, ${auteurs.length} auteur(s) hors noreply.`,
    ...[...parFamille].sort().map(([f, n]) => `  ${f} : ${n}`),
  ];
  return { lignes, resume };
}

function options(argv) {
  const o = { positionnels: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--prefixe" || a === "--refs") o[a.slice(2)] = true;
    else if (a.startsWith("--")) o[a.slice(2)] = argv[++i];
    else o.positionnels.push(a);
  }
  return o;
}

async function lireTermes() {
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: process.stdin.isTTY });
  if (process.stdin.isTTY) {
    process.stdout.write("Terme (un par ligne, Ctrl+D pour finir) : ");
    rl._writeToOutput = () => {}; // pas d'écho
  }
  const termes = [];
  for await (const ligne of rl) if (ligne.trim()) termes.push(ligne.trim());
  return termes;
}

async function ajouter(o) {
  const [famille] = o.positionnels.slice(1);
  if (!FAMILLES.includes(famille)) throw new Error(`famille attendue : ${FAMILLES.join(", ")}`);
  const fichier = o.liste ?? LISTE_PAR_DEFAUT;
  const liste = lireListe(existsSync(fichier) ? readFileSync(fichier, "utf8") : "");
  for (const terme of await lireTermes()) {
    const ligne = ligneDeListe(terme, famille, Boolean(o.prefixe));
    const h = ligne.slice(0, 64);
    if (liste.termes.has(h)) {
      console.log(`déjà dans la liste : ${h.slice(0, 12)}`);
      continue;
    }
    appendFileSync(fichier, ligne + "\n");
    liste.termes.set(h, {});
    console.log(`empreinte ajoutée : ${h.slice(0, 12)} ${ligne.slice(65)}`);
  }
}

function balayer(o) {
  const racine = git(process.cwd(), "rev-parse", "--show-toplevel").trim();
  const liste = lireListe(readFileSync(o.liste ?? LISTE_PAR_DEFAUT, "utf8"));
  const resultat = balayerDepot({ racine, liste, commits: o.commits, branche: o.branche, refs: Boolean(o.refs) });
  const { lignes, resume } = rapport(resultat, liste);
  for (const l of lignes) console.log(l);
  console.log(resume.join("\n"));
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Balayage des termes interdits\n\n\`\`\`\n${resume.join("\n")}\n\`\`\`\n`);
  }
  return resultat.occurrences.length + resultat.auteurs.length === 0 ? 0 : 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const o = options(process.argv.slice(2));
  try {
    process.exitCode = o.positionnels[0] === "ajouter" ? (await ajouter(o), 0) : balayer(o);
  } catch (e) {
    console.error(`balayage : ${e.message}`);
    process.exitCode = 2;
  }
}
