// L'Import de trois Stems séparés dans Chrome (#11) : des fichiers de formats différents, décodés
// par `decodeAudioData`, deviennent un Mix de cinq Difficultés, qui se joue jusqu'au bout.

import { expect, test } from "@playwright/test";

/** Un WAV PCM 16 bits de `secondes` s : un coup grave par temps à 120 BPM. */
function wav(secondes: number, frequence: number, canaux: number): Buffer {
  const frames = secondes * frequence;
  const b = Buffer.alloc(44 + frames * canaux * 2);
  b.write("RIFF", 0);
  b.writeUInt32LE(b.length - 8, 4);
  b.write("WAVEfmt ", 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(canaux, 22);
  b.writeUInt32LE(frequence, 24);
  b.writeUInt32LE(frequence * canaux * 2, 28);
  b.writeUInt16LE(canaux * 2, 32);
  b.writeUInt16LE(16, 34);
  b.write("data", 36);
  b.writeUInt32LE(frames * canaux * 2, 40);
  for (let i = 0; i < frames; i++) {
    const t = (i % (frequence / 2)) / frequence;
    const x = Math.round(20_000 * Math.exp(-t * 24) * Math.sin(2 * Math.PI * 60 * t));
    for (let c = 0; c < canaux; c++) b.writeInt16LE(x, 44 + (i * canaux + c) * 2);
  }
  return b;
}

const fichier = (name: string, buffer: Buffer) => ({ name, mimeType: "audio/wav", buffer });

test("trois fichiers deviennent un Mix de cinq Difficultés, jouable jusqu'au bout", async ({ page }) => {
  const erreurs: string[] = [];
  page.on("pageerror", (e) => erreurs.push(e.message));
  await page.goto("/?test&contenu=/content-vide/");

  await page.getByTestId("stems-mix").setInputFiles([
    fichier("Essai_drums.wav", wav(30, 48_000, 2)),
    // 44,1 kHz et mono : rééchantillonnés et dédoublés. 100 ms de moins : complétés par du silence.
    fichier("Essai_vocals.wav", wav(30, 44_100, 1).subarray(0, 44 + (30 * 44_100 - 4_000) * 2)),
    fichier("Essai_other.wav", wav(30, 48_000, 2)),
  ]);
  const lanes = page.getByTestId("lane");
  await expect(lanes).toHaveCount(3);
  await expect(lanes.nth(0)).toHaveValue("2");
  await expect(lanes.nth(1)).toHaveValue("0");
  await expect(lanes.nth(2)).toHaveValue("1");
  await page.getByRole("button", { name: "Importer", exact: true }).click();

  // La vérification (#12) : BPM ×2, écoute au métronome, titre et artiste corrigés.
  const bpm = page.getByTestId("verification-bpm");
  await expect(bpm).toBeVisible({ timeout: 60_000 });
  const detecte = Number(await bpm.inputValue());
  expect(detecte).toBeCloseTo(120, 0);
  await expect(page.getByTestId("verification-titre")).toHaveValue("Essai");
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
  expect(erreurs).toEqual([]);
});

test("une durée refusée laisse la Bibliothèque vide, avec le message", async ({ page }) => {
  await page.goto("/?test&contenu=/content-vide/");
  await page.getByTestId("stems-mix").setInputFiles(["a.wav", "b.wav", "c.wav"].map((n) => fichier(n, wav(5, 48_000, 2))));
  await page.getByRole("button", { name: "Importer", exact: true }).click();
  await expect(page.getByText("dure moins de 30 s")).toBeVisible();
  await expect(page.getByTestId("bibliotheque-vide")).toBeVisible();
});

test("annuler la vérification ne laisse rien", async ({ page }) => {
  await page.goto("/?test&contenu=/content-vide/");
  await page.getByTestId("stems-mix").setInputFiles(["a.wav", "b.wav", "c.wav"].map((n) => fichier(n, wav(30, 48_000, 2))));
  await page.getByRole("button", { name: "Importer", exact: true }).click();
  await expect(page.getByTestId("verification")).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: "Annuler" }).click();
  await expect(page.getByTestId("verification")).toBeHidden();
  await expect(page.getByTestId("bibliotheque-vide")).toBeVisible();
  await expect(page.getByRole("button", { name: "Importer trois Stems" })).toBeEnabled();
});
