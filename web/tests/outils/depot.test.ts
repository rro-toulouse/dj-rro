// Les garde-fous du dépôt public (PRD M20, ticket 6) : plus de Git LFS, donc aucun fichier suivi
// au-delà de 5 Mo (`tools/check-file-size.mjs`, lancé par la CI), et des `.blend` d'`art/` sans
// chemin absolu du poste (`tools/blend-paths.mjs`).

import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { zstdCompressSync } from "node:zlib";
import { afterEach, describe, expect, it } from "vitest";
import { cheminsAbsolus, contenuBlend } from "../../../tools/blend-paths.mjs";
import { LIMITE, fichiersTropGros } from "../../../tools/check-file-size.mjs";

const RACINE = fileURLToPath(new URL("../../../", import.meta.url));
const OUTIL = join(RACINE, "tools", "check-file-size.mjs");

const temporaires: string[] = [];
afterEach(() => {
  for (const dossier of temporaires.splice(0)) rmSync(dossier, { recursive: true, force: true });
});

/** Un dépôt Git de test, dont l'index suit les fichiers donnés (taille en octets, par chemin). */
function depot(fichiers: Record<string, number>): string {
  const dossier = mkdtempSync(join(tmpdir(), "depot-"));
  temporaires.push(dossier);
  execFileSync("git", ["init", "-q"], { cwd: dossier });
  for (const [chemin, taille] of Object.entries(fichiers)) writeFileSync(join(dossier, chemin), Buffer.alloc(taille, 7));
  execFileSync("git", ["add", "."], { cwd: dossier });
  return dossier;
}

/** Lance `tools/check-file-size.mjs` dans `cwd` : son code de sortie et sa sortie d'erreur. */
function lancer(cwd: string): { code: number; stderr: string } {
  try {
    execFileSync(process.execPath, [OUTIL], { cwd, stdio: "pipe" });
    return { code: 0, stderr: "" };
  } catch (e) {
    const err = e as { status: number; stderr: Buffer };
    return { code: err.status, stderr: err.stderr.toString("utf8") };
  }
}

describe("garde-fou de taille des fichiers suivis", () => {
  it("fixe la limite à 5 Mo", () => {
    expect(LIMITE).toBe(5_000_000);
  });

  it("ne relève que les fichiers de l'index au-delà de la limite", () => {
    const dossier = depot({ "petit.bin": 10, "juste.bin": LIMITE, "gros.wav": LIMITE + 1 });
    writeFileSync(join(dossier, "non-suivi.bin"), Buffer.alloc(LIMITE + 1));

    expect(fichiersTropGros(dossier)).toEqual([{ chemin: "gros.wav", taille: LIMITE + 1 }]);
  });

  it("fait échouer la CI sur un fichier trop gros, en le nommant", () => {
    const { code, stderr } = lancer(depot({ "petit.bin": 10, "gros.wav": LIMITE + 1 }));

    expect(code).toBe(1);
    expect(stderr).toContain("gros.wav");
  });

  it("laisse passer un dépôt sous la limite", () => {
    expect(lancer(depot({ "petit.bin": 10 })).code).toBe(0);
  });

  it("laisse passer ce dépôt", () => {
    expect(fichiersTropGros(RACINE)).toEqual([]);
  });
});

/** Un `.blend` compressé comme ceux de Blender 5 : des trames zstd et la table du format seekable. */
function blendCompresse(trames: string[]): Buffer {
  const compressees = trames.map((t) => zstdCompressSync(Buffer.from(t, "latin1")));
  const table = Buffer.alloc(8 * trames.length + 9);
  compressees.forEach((c, i) => {
    table.writeUInt32LE(c.length, 8 * i);
    table.writeUInt32LE(trames[i].length, 8 * i + 4);
  });
  table.writeUInt32LE(trames.length, 8 * trames.length);
  table.writeUInt8(0, 8 * trames.length + 4);
  table.writeUInt32LE(0x8f92eab1, 8 * trames.length + 5);
  const entete = Buffer.alloc(8);
  entete.writeUInt32LE(0x184d2a5e, 0);
  entete.writeUInt32LE(table.length, 4);
  return Buffer.concat([...compressees, entete, table]);
}

describe("chemins des .blend", () => {
  it("lit un .blend compressé, trame par trame", () => {
    expect(contenuBlend(blendCompresse(["BLENDER17-01v050", "abc", "def"])).toString("latin1")).toBe("BLENDER17-01v050abcdef");
  });

  it("lit un .blend non compressé tel quel", () => {
    const brut = Buffer.from("BLENDER17-01v050xyz", "latin1");
    expect(contenuBlend(brut)).toEqual(brut);
  });

  it("relève les chemins absolus Windows, macOS et Linux", () => {
    const blend = blendCompresse(["BLENDER17-01v050", "\0E:\\Documents\\art\0//textures/a.png\0", "\0/Users/rro/art\0/home/rro/x\0D:/travail\0"]);

    expect(cheminsAbsolus(blend)).toEqual(["E:\\Documents\\art", "/Users/rro/art", "/home/rro/x", "D:/travail"]);
  });

  it("accepte les chemins relatifs", () => {
    expect(cheminsAbsolus(blendCompresse(["BLENDER17-01v050", "\0//textures/a.png\0//\0"]))).toEqual([]);
  });

  const blends = readdirSync(join(RACINE, "art"), { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile() && f.name.endsWith(".blend"))
    .map((f) => relative(RACINE, join(f.parentPath, f.name)).split(sep).join("/"));

  it("trouve les .blend d'art/", () => {
    expect(blends.length).toBeGreaterThan(0);
  });

  it.each(blends)("%s n'a que des chemins relatifs", (blend) => {
    expect(cheminsAbsolus(readFileSync(join(RACINE, blend)))).toEqual([]);
  });
});
