// L'Import d'un morceau entier (#14), avec un faux modèle : quatre graphes ONNX qui multiplient leur
// entrée par une constante, servis avec le WASM d'ONNX Runtime à la place de l'origine du contenu. Le
// reste est réel : ONNX Runtime dans son Worker, la recomposition, les Charts, l'Opus, l'OPFS.

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";

// Un ONNX minimal, en protobuf.
const varint = (n: number): number[] => (n < 128 ? [n] : [(n % 128) + 128, ...varint(Math.floor(n / 128))]);
const champ = (no: number, v: number | string | number[]): number[] => {
  if (typeof v === "number") return [...varint(no * 8), ...varint(v)];
  const octets = typeof v === "string" ? [...Buffer.from(v)] : v;
  return [...varint(no * 8 + 2), ...varint(octets.length), ...octets];
};

/** `y = x * k`, avec `x` et `y` en `[2, blocs, 512, 1024]`. */
function graphe(k: number): Buffer {
  const dims = [2, "blocs", 512, 1024].flatMap((d) => champ(1, champ(typeof d === "number" ? 1 : 2, d)));
  const valeur = (nom: string) => [...champ(1, nom), ...champ(2, champ(1, [...champ(1, 1), ...champ(2, dims)]))];
  const octets = Buffer.alloc(4);
  octets.writeFloatLE(k);
  const g = [
    ...champ(1, [...champ(1, "x"), ...champ(1, "k"), ...champ(2, "y"), ...champ(4, "Mul")]),
    ...champ(2, "faux"),
    ...champ(5, [...champ(1, 1), ...champ(2, 1), ...champ(8, "k"), ...champ(9, [...octets])]),
    ...champ(11, valeur("x")),
    ...champ(12, valeur("y")),
  ];
  return Buffer.from([...champ(1, 8), ...champ(7, g), ...champ(8, champ(2, 17))]);
}

const WASM = readFileSync(fileURLToPath(new URL("../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.wasm", import.meta.url)));
const FICHIERS = new Map<string, Buffer>([
  ["vocals.fp16.onnx", graphe(3)],
  ["drums.fp16.onnx", graphe(1)],
  ["bass.fp16.onnx", graphe(1)],
  ["other.fp16.onnx", graphe(2)],
  ["ort-wasm-simd-threaded.asyncify.wasm", WASM],
]);
const MODELE = readFileSync(fileURLToPath(new URL("../src/separation/modele.json", import.meta.url)), "utf8");
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const MANIFESTE = { fichiers: [...FICHIERS].map(([nom, b]) => ({ nom, taille: b.length, sha256: sha(b) })) };

/** Sert le faux modèle ; `abimer` change un octet du premier fichier. */
async function servirLeModele(page: Page, abimer = false): Promise<void> {
  await page.route("**/content-vide/separation.json", (r) => r.fulfill({ json: MANIFESTE }));
  await page.route("**/content-vide/modeles/**", (r) => {
    const nom = r.request().url().split("/").at(-1)!;
    let corps = FICHIERS.get(nom)!;
    if (abimer && nom === "vocals.fp16.onnx") corps = Buffer.concat([corps, Buffer.from([0])]);
    return r.fulfill({ body: corps });
  });
}

/** Un WAV mono 16 bits à 44,1 kHz : une note qui reprend deux fois par seconde. */
function morceau(secondes: number): { name: string; mimeType: string; buffer: Buffer } {
  const sr = 44_100;
  const n = secondes * sr;
  const b = Buffer.alloc(44 + 2 * n);
  b.write("RIFF", 0);
  b.writeUInt32LE(36 + 2 * n, 4);
  b.write("WAVEfmt ", 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(sr, 24);
  b.writeUInt32LE(2 * sr, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write("data", 36);
  b.writeUInt32LE(2 * n, 40);
  for (let i = 0; i < n; i++) {
    const t = i % (sr / 2);
    b.writeInt16LE(Math.round(20_000 * Math.exp(-t / 2000) * Math.sin((2 * Math.PI * 60 * t) / sr)), 44 + 2 * i);
  }
  return { name: "Ma chanson.wav", mimeType: "audio/wav", buffer: b };
}

async function choisir(page: Page, secondes = 30): Promise<void> {
  await page.getByTestId("morceau").setInputFiles(morceau(secondes));
}

/** Sans carte graphique, le jeu demande avant de tourner sur le processeur. */
async function surProcesseurSiDemande(page: Page): Promise<void> {
  const bouton = page.getByRole("button", { name: "Lancer sur le processeur" });
  const verification = page.getByTestId("verification");
  await expect(bouton.or(verification).or(page.getByTestId("separation"))).toBeVisible({ timeout: 60_000 });
  if (await bouton.isVisible()) await bouton.click();
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "gpu", { value: undefined }));
  await page.goto("/?test&contenu=/content-vide/");
});

test("un morceau devient un Mix jouable, et un second Import est signalé", async ({ page }) => {
  test.setTimeout(180_000);
  await servirLeModele(page);
  await choisir(page);
  await expect(page.getByTestId("sans-webgpu")).toBeVisible();
  await surProcesseurSiDemande(page);

  // La vérification (#12) : BPM ×2, écoute au métronome, titre et artiste corrigés.
  await expect(page.getByTestId("verification-titre")).toHaveValue("Ma chanson", { timeout: 120_000 });
  const bpm = page.getByTestId("verification-bpm");
  const detecte = Number(await bpm.inputValue());
  await page.getByRole("button", { name: "×2" }).click();
  await expect.poll(async () => Number(await bpm.inputValue())).toBeCloseTo(2 * detecte, 1);
  await page.getByRole("button", { name: "Écouter avec métronome" }).click();
  await expect(page.getByRole("button", { name: "Arrêter" })).toBeEnabled();
  await page.getByTestId("verification-titre").fill("Essai corrigé");
  await page.getByTestId("verification-artiste").fill("Moi");
  await page.getByRole("button", { name: "Ajouter à la Bibliothèque" }).click();
  await expect(page.getByRole("button", { pressed: true }).getByTestId("titre")).toHaveText("Essai corrigé", { timeout: 60_000 });
  await expect(page.getByTestId("difficulte").getByRole("radio")).toHaveCount(5);

  // Régénérer les Charts (#13) : le BPM choisi est repris, puis divisé par deux.
  await page.getByRole("button", { name: "Actions" }).click();
  await page.getByRole("button", { name: "Régénérer les Charts" }).click();
  await expect(bpm).toBeVisible({ timeout: 60_000 });
  expect(Number(await bpm.inputValue())).toBeCloseTo(2 * detecte, 1);
  await expect(page.getByTestId("avertissement-remplacement")).toBeVisible();
  await page.getByRole("button", { name: "÷2" }).click();
  await expect.poll(async () => Number(await bpm.inputValue())).toBeCloseTo(detecte, 1);
  await page.getByRole("button", { name: "Remplacer les Charts" }).click();
  await expect(page.getByTestId("verification")).toBeHidden();
  await expect(page.getByRole("button", { pressed: true }).getByTestId("titre")).toHaveText("Essai corrigé", { timeout: 60_000 });
  await expect(page.getByTestId("mix")).toHaveCount(1);

  await page.getByRole("button", { name: "Jouer" }).click();
  await expect(page.getByTestId("hud")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("fin")).toBeVisible({ timeout: 60_000 });
  await page.reload();

  await choisir(page);
  await expect(page.getByTestId("deja-importe")).toContainText("Essai corrigé");
  await page.getByTestId("import-morceau").getByRole("button", { name: "Annuler" }).click();
  await expect(page.getByTestId("import-morceau")).toBeHidden();
  await expect(page.getByTestId("mix")).toHaveCount(1);
});

test("un modèle abîmé est refusé, sans rien ajouter", async ({ page }) => {
  await servirLeModele(page, true);
  await choisir(page);
  await surProcesseurSiDemande(page).catch(() => {});
  await expect(page.locator("p.erreur")).toContainText("abîmé");
  await expect(page.getByTestId("bibliotheque-vide")).toBeVisible();
  await expect(page.getByRole("button", { name: "Importer un morceau" })).toBeEnabled();
});

test("annuler pendant le téléchargement du modèle ne laisse rien", async ({ page }) => {
  await page.route("**/content-vide/separation.json", (r) => r.fulfill({ json: MANIFESTE }));
  await page.route("**/content-vide/modeles/**", () => {}); // jamais de réponse
  await choisir(page);
  await page.getByRole("button", { name: "Lancer sur le processeur" }).click();
  await expect(page.getByRole("button", { name: "Jouer" })).toBeDisabled();
  await page.getByTestId("import-morceau").getByRole("button", { name: "Annuler" }).click();
  await expect(page.getByTestId("import-morceau")).toBeHidden();
  await expect(page.getByRole("button", { name: "Importer un morceau" })).toBeEnabled();
});

test("un morceau trop court est refusé avant le modèle", async ({ page }) => {
  let demandes = 0;
  await page.route("**/content-vide/modeles/**", (r) => (demandes++, r.abort()));
  await choisir(page, 29);
  await expect(page.locator("p.erreur")).toContainText("moins de 30 s");
  expect(demandes).toBe(0);
});

// Avec le vrai modèle, en local : RRO_MODELE=<dossier des quatre .onnx> npx playwright test separation.
test("avec le vrai modèle, la somme des trois Stems redonne le morceau", async ({ page }) => {
  const dossier = process.env.RRO_MODELE;
  test.skip(!dossier, "RRO_MODELE absent");
  test.setTimeout(600_000);
  const source = morceau(30);
  await page.route("**/content-vide/separation.json", (r) => r.fulfill({ body: MODELE, contentType: "application/json" }));
  await page.route("**/content-vide/modeles/**", (r) => {
    const nom = r.request().url().split("/").at(-1)!;
    return r.fulfill(nom.endsWith(".wasm") ? { body: WASM } : { path: `${dossier}/${nom}` });
  });
  await page.route("**/source.wav", (r) => r.fulfill({ body: source.buffer }));
  await page.getByTestId("morceau").setInputFiles(source);
  await surProcesseurSiDemande(page);
  await page.getByRole("button", { name: "Ajouter à la Bibliothèque" }).click({ timeout: 500_000 });
  await expect(page.getByTestId("mix")).toHaveCount(1, { timeout: 60_000 });

  // Le rapport entre le morceau et ce qui le sépare de la somme des Stems, en dB ; l'Opus y compte.
  const rapport = await page.evaluate(async () => {
    const lire = async (octets: ArrayBuffer) => (await new OfflineAudioContext(2, 1, 48_000).decodeAudioData(octets)).getChannelData(0);
    const mixes = await (await navigator.storage.getDirectory()).getDirectoryHandle("mixes");
    let mix!: FileSystemDirectoryHandle;
    for await (const d of (mixes as unknown as { values(): AsyncIterable<FileSystemDirectoryHandle> }).values()) mix = d;
    const stems = await Promise.all(
      ["green", "blue", "red"].map(async (nom) => lire(await (await (await mix.getFileHandle(`${nom}.opus`)).getFile()).arrayBuffer())),
    );
    const attendu = await lire(await (await fetch("/source.wav")).arrayBuffer());
    let signal = 0;
    let ecart = 0;
    for (let i = 0; i < Math.min(attendu.length, stems[0].length); i++) {
      signal += attendu[i] ** 2;
      ecart += (attendu[i] - stems[0][i] - stems[1][i] - stems[2][i]) ** 2;
    }
    return 10 * Math.log10(signal / ecart);
  });
  console.log(`somme des Stems contre le morceau : ${rapport.toFixed(1)} dB`);
  expect(rapport).toBeGreaterThan(15);
});
