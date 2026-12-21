// L'encodage d'un Stem en Opus dans Chrome (#10) : le fichier relu par `decodeAudioData` a la durée
// de la source à la frame près, sans décalage, et lui reste proche ; rro_page.wasm accepte le Mix.

import { expect, test, type Page } from "@playwright/test";

type Banc = typeof import("./encodage-opus");

/** Appelle `nom` du banc dans la page. */
async function banc<K extends keyof Banc>(page: Page, nom: K, ...args: unknown[]): Promise<Awaited<ReturnType<Banc[K]>>> {
  return page.evaluate(
    async ([nom, args]) => {
      const chemin = "/e2e/encodage-opus.ts";
      const b = await import(/* @vite-ignore */ chemin);
      return b[nom](...args);
    },
    [nom, args] as const,
  );
}

const mesurer = (page: Page, source: { golden: string } | { frames: number }) =>
  page.evaluate(async (s) => {
    const chemin = "/e2e/encodage-opus.ts";
    const b = (await import(/* @vite-ignore */ chemin)) as Banc;
    return b.mesurer("golden" in s ? await b.golden(s.golden) : b.son(s.frames));
  }, source);

test.beforeEach(({ page }) => page.goto("/banc.html"));

for (const lane of ["green", "blue", "red"]) {
  test(`le Stem golden ${lane} garde sa durée, sans décalage`, async ({ page }) => {
    const m = await mesurer(page, { golden: `mixes/sinus-3-lanes/${lane}.flac` });
    expect(m.decodees).toBe(m.frames);
    // Red est fait de créneaux, que l'Opus rend mal quel que soit l'encodeur : la mesure est celle
    // d'ffmpeg, à 160 kbit/s. Un décalage d'une frame suffirait à la dépasser sur green et blue.
    expect(m.ecart).toBeLessThan(1.5 * (await banc(page, "ecartDeFfmpeg", lane)));
  });
}

// 5 s ; fin à la dernière frame d'un paquet, puis une frame après.
for (const frames of [5 * 48_000, 150 * 960 - 312, 150 * 960 - 311]) {
  test(`un son de ${frames} frames revient aligné et entier`, async ({ page }) => {
    const m = await mesurer(page, { frames });
    expect(m.decodees).toBe(frames);
    expect(m.decalage).toBe(0);
    expect(m.ecart).toBeLessThan(0.06);
    expect(m.ecartFinal).toBeLessThan(0.06);
  });
}

test("trois Stems encodés à la fois font un Mix valide, à la frame près", async ({ page }) => {
  expect(await banc(page, "framesDuMix", 123_457)).toBe(123_457);
});

test("le même son donne les mêmes octets", async ({ page }) => {
  expect(await banc(page, "reproductible")).toBe(true);
});

test("un encodage raté donne une erreur lisible", async ({ page }) => {
  expect(await banc(page, "erreurDe", 0, 0)).toMatch(/^L'encodage du Stem a échoué/);
  expect(await banc(page, "erreurDe", 960, 480)).toMatch(/^L'encodage du Stem a échoué/);
});

test("un navigateur qui n'encode pas l'Opus le dit", async ({ page }) => {
  await page.evaluate(() => {
    AudioEncoder.isConfigSupported = async (config) => ({ supported: false, config });
  });
  expect(await banc(page, "erreurDe", 960, 960)).toMatch(/ne sait pas encoder l'Opus/);
  await page.evaluate(() => Reflect.deleteProperty(window, "AudioEncoder"));
  expect(await banc(page, "erreurDe", 960, 960)).toMatch(/ne sait pas encoder l'Opus/);
});
