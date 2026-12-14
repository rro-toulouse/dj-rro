// Le balayage des termes interdits (PRD M20, ticket 1) : `tools/balayage/balayage.mjs`, en Node sans
// dépendance. Le repo ne garde que des empreintes SHA-256 des termes normalisés ; les termes de ces
// tests sont factices (`zorglub`, `bidule truc`...), jamais ceux de la vraie liste.

import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  type Liste,
  balayerDepot,
  balayerTexte,
  empreinte,
  estBinaire,
  lireListe,
  ligneDeListe,
  normaliser,
} from "../../../tools/balayage/balayage.mjs";

const SCRIPT = fileURLToPath(new URL("../../../tools/balayage/balayage.mjs", import.meta.url));

/** Une liste de termes factices, telle que `ajouter` l'écrirait. */
function liste(...termes: [string, string, { prefixe?: boolean }?][]): Liste {
  return lireListe(termes.map(([t, famille, o]) => ligneDeListe(t, famille, o?.prefixe ?? false)).join("\n"));
}

const LISTE = liste(
  ["zorglub", "jeu"],
  ["zgb", "jeu", { prefixe: true }],
  ["bidule truc", "jeu"],
  ["Hélène Dupont", "personnel"],
  ["X:\\Bureau", "personnel"],
);

describe("normaliser et empreinte", () => {
  it("met en minuscules, retire les accents et découpe en mots", () => {
    expect(normaliser("  Hélène-DUPONT ")).toBe("helene dupont");
    expect(normaliser("X:\\Bureau\\")).toBe("x bureau");
    expect(normaliser("zgb_bpy.py")).toBe("zgb bpy py");
  });

  it("hache le terme normalisé en SHA-256", () => {
    expect(empreinte("ZORGLUB")).toBe(empreinte("zorglub"));
    expect(empreinte("zorglub")).toMatch(/^[0-9a-f]{64}$/);
    expect(empreinte("Bidule  TRUC")).toBe(empreinte("bidule truc"));
  });

  it("écrit une ligne de liste sans le terme : empreinte, famille, options", () => {
    const ligne = ligneDeListe("zgb", "jeu", true);
    expect(ligne).not.toContain("zgb");
    expect(ligne).toBe(`${empreinte("zgb")} jeu prefixe`);
    expect(ligneDeListe("zorglub", "jeu", false)).toBe(`${empreinte("zorglub")} jeu binaire`);
  });

  it("lit la liste en ignorant les commentaires et les lignes vides", () => {
    const l = lireListe(`# commentaire\n\n${empreinte("zorglub")} jeu binaire\n`);
    expect(l.termes.get(empreinte("zorglub"))).toEqual({ famille: "jeu", prefixe: false, binaire: true });
  });
});

describe("balayerTexte", () => {
  it("trouve un terme d'un mot, quelle que soit la casse, avec sa ligne et son empreinte", () => {
    expect(balayerTexte("rien\nun ZorGlub ici\n", LISTE)).toEqual([
      { ligne: 2, empreinte: empreinte("zorglub"), famille: "jeu" },
    ]);
  });

  it("trouve les suites de 2 et 3 mots, à travers la ponctuation", () => {
    expect(balayerTexte("le Bidule-Truc", LISTE).map((o) => o.empreinte)).toEqual([empreinte("bidule truc")]);
    expect(balayerTexte("chemin X:\\Bureau\\dj", LISTE).map((o) => o.empreinte)).toEqual([empreinte("x:\\bureau")]);
    expect(balayerTexte("Hélène Dupont <a@b>", LISTE).map((o) => o.empreinte)).toEqual([empreinte("helene dupont")]);
  });

  it("ne trouve pas un terme d'un mot à l'intérieur d'un mot", () => {
    expect(balayerTexte("zorglubien azorglub", LISTE)).toEqual([]);
  });

  it("trouve un terme préfixe au début d'un mot", () => {
    expect(balayerTexte("ZGB2006 et Zgb.Judge et zgb_bpy", LISTE)).toHaveLength(3);
    expect(balayerTexte("azgb", LISTE)).toEqual([]);
  });

  it("ne signale pas les faux positifs connus", () => {
    // Des termes en mot qui sont des morceaux de mots autorisés : seuls les préfixes touchent
    // l'intérieur d'un mot, et le découpage ne coupe pas le camelCase.
    const enMots = liste(["style", "jeu"], ["isolated", "jeu"], ["mote", "jeu"], ["origin", "jeu"]);
    expect(balayerTexte("Zone de crossfade freestyle, crossOriginIsolated, wiimote", enMots)).toEqual([]);
  });

  it("dans un binaire, ne cherche que les chaînes ASCII de 6 caractères ou plus et les termes de 5 ou plus", () => {
    const zgb = liste(["zgb", "jeu", { prefixe: true }], ["zorglub", "jeu"], ["X:\\Bureau", "personnel"]);
    const octets = Buffer.concat([
      Buffer.from("\x00\x01zgb2006\x00"), // terme de 3 lettres : ignoré dans un binaire
      Buffer.from("\x00zorglub\x00"), // 7 caractères : trouvé
      Buffer.from("\x00zorgl\x00"),
      Buffer.from("\x02X:\\Bureau\\a.rs\x03"), // motif de chemin : trouvé
      Buffer.from("\xffzorglu\x01b\x00"), // coupé par un octet non imprimable
    ]);
    expect(estBinaire(octets)).toBe(true);
    expect(balayerTexte(octets, zgb, { binaire: true }).map((o) => o.empreinte)).toEqual([
      empreinte("zorglub"),
      empreinte("x bureau"),
    ]);
  });

  it("ne trouve rien dans une chaîne de moins de 6 caractères d'un binaire", () => {
    const l = liste(["zorgl", "jeu"]);
    expect(balayerTexte(Buffer.from("\x00zorgl\x00"), l, { binaire: true })).toEqual([]);
  });
});

/** Un repo Git de test, avec un commit par auteur donné. */
function depot(fichiers: Record<string, string | Buffer>, auteur = "dev <1+dev@users.noreply.github.com>"): string {
  const racine = mkdtempSync(join(tmpdir(), "balayage-"));
  const git = (...args: string[]) => execFileSync("git", args, { cwd: racine, stdio: "pipe" });
  git("init", "-q", "-b", "main");
  git("config", "user.name", "dev");
  git("config", "user.email", "1+dev@users.noreply.github.com");
  git("config", "commit.gpgsign", "false");
  for (const [chemin, contenu] of Object.entries(fichiers)) {
    mkdirSync(dirname(join(racine, chemin)), { recursive: true });
    writeFileSync(join(racine, chemin), contenu);
  }
  git("add", "-A");
  git("commit", "-q", "-m", "premier commit", `--author=${auteur}`);
  return racine;
}

function commiter(racine: string, message: string, auteur: string, branche?: string) {
  const git = (...args: string[]) => execFileSync("git", args, { cwd: racine, stdio: "pipe" });
  if (branche) git("checkout", "-q", "-b", branche);
  writeFileSync(join(racine, `f${Date.now()}${Math.random()}.txt`), "x");
  git("add", "-A");
  git("commit", "-q", "-m", message, `--author=${auteur}`);
}

describe("balayerDepot", () => {
  it("balaie le contenu et les chemins des fichiers suivis, sauf package-lock.json", () => {
    const racine = depot({
      "a.txt": "ligne\nzorglub\n",
      "docs/bidule-truc.md": "rien",
      "web/package-lock.json": "zorglub",
      "image.bin": Buffer.from("\x00\x00zorglub!!\x00"),
    });
    writeFileSync(join(racine, "non-suivi.txt"), "zorglub");
    const { occurrences } = balayerDepot({ racine, liste: LISTE });
    expect(occurrences.map((o) => [o.ou, o.ligne])).toEqual([
      ["a.txt", 2],
      ["docs/bidule-truc.md", 0],
      ["image.bin", 0],
    ]);
  });

  it("balaie les messages, auteurs et branches des commits demandés, et exige des auteurs noreply", () => {
    const racine = depot({ "a.txt": "rien" });
    commiter(racine, "ajout\n\ncorrige Zorglub", "Hélène Dupont <helene@exemple.org>", "zgb-branche");
    const { occurrences, auteurs } = balayerDepot({ racine, liste: LISTE, commits: "main..HEAD", branche: "zgb-branche" });
    expect(occurrences.map((o) => [o.ou.replace(/[0-9a-f]{40}/, "<sha>"), o.ligne, o.famille])).toEqual([
      ["commit <sha> (message)", 3, "jeu"],
      ["commit <sha> (auteur)", 0, "personnel"],
      ["branche zgb-branche", 0, "jeu"],
    ]);
    expect(auteurs).toHaveLength(1);
    expect(auteurs[0]).toMatch(/^[0-9a-f]{40}$/);
  });

  it("accepte les auteurs noreply de GitHub, y compris les bots", () => {
    const racine = depot({ "a.txt": "rien" });
    commiter(racine, "bot", "bot <41898282+github-actions[bot]@users.noreply.github.com>");
    expect(balayerDepot({ racine, liste: LISTE, commits: "HEAD" }).auteurs).toEqual([]);
  });
});

describe("ligne de commande", () => {
  it("rapporte fichier, ligne et empreinte sans jamais imprimer le terme, et sort en erreur", () => {
    const racine = depot({ "a.txt": "un zorglub\n", "docs/zorglub.md": "rien" });
    commiter(racine, "zorglub", "x <x@exemple.org>");
    const fichierListe = join(racine, "..", `liste-${Date.now()}.txt`);
    writeFileSync(fichierListe, ligneDeListe("zorglub", "jeu", false) + "\n");
    const r = spawnSync(process.execPath, [SCRIPT, "--liste", fichierListe, "--commits", "HEAD"], {
      cwd: racine,
      encoding: "utf8",
    });
    expect(r.status).toBe(1);
    const sortie = r.stdout + r.stderr;
    expect(sortie).toContain(`a.txt:1 ${empreinte("zorglub").slice(0, 12)} jeu`);
    expect(sortie).toContain("docs/*******.md:0");
    expect(sortie).toMatch(/auteur hors noreply/);
    expect(sortie).toMatch(/jeu : 3/);
    expect(sortie.toLowerCase()).not.toContain("zorglub");
    expect(sortie).not.toContain("exemple.org");
  });

  it("sort sans erreur quand rien n'est trouvé", () => {
    const racine = depot({ "a.txt": "rien\n" });
    const fichierListe = join(racine, "..", `liste-${Date.now()}-vide.txt`);
    writeFileSync(fichierListe, ligneDeListe("zorglub", "jeu", false) + "\n");
    const r = spawnSync(process.execPath, [SCRIPT, "--liste", fichierListe], { cwd: racine, encoding: "utf8" });
    expect(r.status).toBe(0);
  });

  it("ajoute l'empreinte d'un terme lu sur l'entrée, sans le terme", () => {
    const fichierListe = join(mkdtempSync(join(tmpdir(), "liste-")), "empreintes.txt");
    writeFileSync(fichierListe, "# liste\n");
    const r = spawnSync(process.execPath, [SCRIPT, "ajouter", "jeu", "--prefixe", "--liste", fichierListe], {
      input: "Zgb\n",
      encoding: "utf8",
    });
    expect(r.status).toBe(0);
    const l = lireListe(readFileSync(fichierListe, "utf8"));
    expect(l.termes.get(empreinte("zgb"))).toEqual({ famille: "jeu", prefixe: true, binaire: false });
    expect(r.stdout.toLowerCase()).not.toContain("zgb");
  });
});
