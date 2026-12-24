// Les Playlists dans Chrome (PRD M17, ticket 7), sur la fixture des Mix livrés que le serveur de dev
// sert sous /content-test/ (Judge Taps : Easy et Expert ; Effets : Expert seul). CA-4 : une Playlist
// de trois Mix (un Mix y figure deux fois) se joue d'affilée, à une seule Difficulté, celle que tous
// ses Mix possèdent, avec un score total. Les Mix livrés se téléchargent avant la première Partie ;
// à la fin d'une Partie, la suivante part d'elle-même, sans écran entre les deux, avec un
// décompte. Le récapitulatif montre le total, puis chaque Mix. Le Passage de
// Playlist est enregistré avec ses trois Parties, et l'écran de la Playlist affiche le meilleur total.
//
// Les Parties de Judge Taps sont jouées par le script de la Partie golden `taps`, recalé par le
// harnais du mode test (`window.rroJeu.scripter`) ; celle d'Effets, sans entrée.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { entreesDuScript } from "./script";

const golden = (chemin: string) => fileURLToPath(new URL(`../../engine/tests/golden/${chemin}`, import.meta.url));
const module = new WebAssembly.Module(
  readFileSync(new URL("../../target/wasm32-unknown-unknown/release/rro_web.wasm", import.meta.url)),
);
const TAPS = entreesDuScript(module, readFileSync(golden("judge/taps/script.json"), "utf8"));

function erreursDe(page: Page): string[] {
  const erreurs: string[] = [];
  page.on("pageerror", (e) => erreurs.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") erreurs.push(m.text());
  });
  return erreurs;
}

/** Le nombre affiché par `id`, écrit en français (`1 234`, espaces fines comprises). */
const nombre = async (page: Page, id: string) => Number((await page.getByTestId(id).textContent())?.replace(/\s/g, ""));

/** `n` tel que le jeu l'écrit en français. */
const ecrit = (n: number) => new Intl.NumberFormat("fr-FR").format(n);

/** Les Passages de Playlist et les scores de l'IndexedDB du joueur. */
async function stockage(page: Page): Promise<{ passages: { difficulte: string; parties: string[]; total: number }[]; scores: { partie: string; score: number }[] }> {
  return page.evaluate(async () => {
    const { Stockage } = await import("/src/sauvegarde/stockage.ts" as string);
    const s = await Stockage.ouvrir();
    const passages = await s.tousLesPassages();
    const scores = await s.tousLesScores();
    s.fermer();
    return { passages, scores };
  });
}

/** Attend une Partie de la Playlist et la joue (scriptée si `script`). */
async function jouer(page: Page, script: number[] | null): Promise<void> {
  await expect(page.getByTestId("hud")).toBeVisible({ timeout: 60_000 });
  if (script) {
    expect(await page.evaluate((mots) => window.rroJeu!.scripter(mots), script)).toBe(0);
  }
}

/** Attend que la Playlist passe à la Partie suivante, la `rang`-ième : son décompte commence. */
async function suivante(page: Page, rang: number): Promise<void> {
  await expect.poll(async () => (await decompte(page)).filter((c) => c.chiffre === "3").length, { timeout: 60_000 }).toBe(rang);
}

/** Note dans `window.chiffres` les chiffres du décompte, avec l'instant de leur arrivée, et
 * dans `window.sansHud` si le HUD a quitté l'écran entre la première Partie et le récapitulatif. */
async function noterLeDecompte(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const chiffres: { chiffre: string; a: number }[] = ((window as unknown as { chiffres: unknown }).chiffres = []);
    let dernier = "";
    const lire = (): void => {
      const element = document.querySelector("[data-testid=decompte]");
      const chiffre = element?.textContent?.trim() ?? "";
      if (chiffre !== dernier && chiffre) chiffres.push({ chiffre, a: performance.now() });
      if (chiffres.length > 0 && !document.querySelector("[data-testid=hud], [data-testid=recapitulatif], [data-testid=playlist]")) {
        (window as unknown as { sansHud: boolean }).sansHud = true;
      }
      dernier = chiffre;
      requestAnimationFrame(lire);
    };
    lire();
  });
}

const decompte = (page: Page) => page.evaluate(() => (window as unknown as { chiffres: { chiffre: string; a: number }[] }).chiffres);

test("CA-4 : une Playlist de trois Mix se joue d'affilée, à une seule Difficulté, avec un score total", async ({ page }) => {
  test.setTimeout(240_000);
  const erreurs = erreursDe(page);
  await noterLeDecompte(page);
  // Netteté basse : sans carte graphique, la haute ralentit trop une Partie jouée en temps réel.
  await page.goto("/?test&contenu=/content-test/&nettete=basse");
  await page.waitForFunction(() => window.rroJeu !== undefined, undefined, { timeout: 60_000 });
  await expect(page.getByTestId("titre")).toHaveText(["Effets", "Judge Taps"], { timeout: 30_000 });

  // Création : Judge Taps, Effets, puis Judge Taps de nouveau.
  await page.getByRole("button", { name: "Playlists" }).click();
  await page.getByRole("button", { name: "Nouvelle Playlist" }).click();
  await page.getByTestId("nom-playlist").fill("Soirée");
  await page.getByTestId("nom-playlist").press("Enter");
  for (const titre of ["Judge Taps", "Effets", "Judge Taps"]) {
    await page.getByTestId("mix-a-ajouter").selectOption({ label: titre });
    await page.getByRole("button", { name: "Ajouter" }).click();
  }
  await expect(page.getByTestId("mix-playlist").getByTestId("titre")).toHaveText(["Judge Taps", "Effets", "Judge Taps"]);
  await expect(page.getByTestId("playlist").getByTestId("nom")).toHaveText(["Soirée"]);

  // Seule Expert est commune aux deux Mix.
  await expect(page.getByTestId("difficulte-playlist").getByRole("radio")).toHaveText([/Expert/]);
  await expect(page.getByTestId("meilleur-total-expert")).toHaveText("–");

  // Lancement : les Mix livrés se téléchargent d'abord.
  await page.getByRole("button", { name: "Lancer" }).click();
  await jouer(page, TAPS);
  // Les suivantes partent sans rien valider ; le HUD montre le total.
  await suivante(page, 2);
  const premier = await nombre(page, "total");
  expect(premier).toBeGreaterThan(0);
  await suivante(page, 3);
  const deuxieme = (await nombre(page, "total")) - premier;
  await jouer(page, TAPS);

  // Le récapitulatif : le total, puis une page par Mix.
  await expect(page.getByTestId("recapitulatif")).toBeVisible({ timeout: 60_000 });
  const total = await nombre(page, "playlist-cumul");
  const troisieme = total - premier - deuxieme;
  expect(troisieme).toBeGreaterThan(0);
  await expect(page.getByTestId("recapitulatif-mix")).toHaveText([`Judge Taps ${ecrit(premier)}`, `Effets ${ecrit(deuxieme)}`, `Judge Taps ${ecrit(troisieme)}`]);
  await page.getByRole("button", { name: "Suivante" }).click();
  await expect(page.getByTestId("fin-titre")).toHaveText("1 / 3 · Judge Taps");
  await expect(page.getByTestId("fin-score")).toHaveText(ecrit(premier));
  // La première seconde, les derniers gestes de la Partie ne tournent pas les pages.
  await page.waitForTimeout(1_000);
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(page.getByTestId("fin-titre")).toHaveText("3 / 3 · Judge Taps");
  await expect(page.getByTestId("fin-score")).toHaveText(ecrit(troisieme));
  await expect(page.getByRole("button", { name: "Suivante" })).toBeDisabled();
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByTestId("recapitulatif-page")).toHaveText("3 / 4");

  // Un décompte par Partie. En rendu logiciel, une image peut durer des centaines de ms : bornes larges,
  // la seconde exacte est vérifiée par decompte.test.ts.
  const chiffres = await decompte(page);
  expect(chiffres.map((c) => c.chiffre).join("")).toBe("321321321");
  // Jamais d'écran entre deux Mix.
  expect(await page.evaluate(() => (window as unknown as { sansHud?: boolean }).sansHud ?? false)).toBe(false);
  const ecarts = [1, 2, 4, 5, 7, 8].map((i) => Math.round(chiffres[i].a - chiffres[i - 1].a));
  expect(ecarts.filter((ecart) => ecart < 300 || ecart > 3_000), `écarts : ${ecarts.join(", ")} ms`).toEqual([]);

  // Le Passage regroupe les trois Parties, chacune avec son score.
  await expect.poll(async () => (await stockage(page)).passages.length, { timeout: 10_000 }).toBe(1);
  const { passages, scores } = await stockage(page);
  expect(passages[0]).toMatchObject({ difficulte: "expert", total });
  expect(passages[0].parties.map((id) => scores.find((s) => s.partie === id)?.score)).toEqual([premier, deuxieme, troisieme]);

  await page.getByRole("button", { name: "Playlists" }).click();
  await expect(page.getByTestId("meilleur-total-expert")).toHaveText(ecrit(total));
  expect(erreurs).toEqual([]);
});

test("un abandon ne laisse que les Parties finies, sans Passage", async ({ page }) => {
  test.setTimeout(180_000);
  const erreurs = erreursDe(page);
  await noterLeDecompte(page);
  // Netteté basse : sans carte graphique, la haute ralentit trop une Partie jouée en temps réel.
  await page.goto("/?test&contenu=/content-test/&nettete=basse");
  await page.waitForFunction(() => window.rroJeu !== undefined, undefined, { timeout: 60_000 });
  await expect(page.getByTestId("titre")).toHaveText(["Effets", "Judge Taps"], { timeout: 30_000 });

  await page.getByRole("button", { name: "Playlists" }).click();
  await page.getByRole("button", { name: "Nouvelle Playlist" }).click();
  for (const titre of ["Judge Taps", "Judge Taps"]) {
    await page.getByTestId("mix-a-ajouter").selectOption({ label: titre });
    await page.getByRole("button", { name: "Ajouter" }).click();
  }
  // Judge Taps a Easy et Expert : Easy proposée, sans Medium. Le script est celui d'Expert.
  await expect(page.getByTestId("difficulte-playlist").getByRole("radio")).toHaveText([/Easy/, /Expert/]);
  await expect(page.getByTestId("difficulte-playlist").getByRole("radio", { checked: true })).toContainText("Easy");
  await page.getByTestId("difficulte-playlist").getByRole("radio", { name: /^Expert/ }).click();
  await page.getByRole("button", { name: "Lancer" }).click();
  await jouer(page, TAPS);
  await suivante(page, 2);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Quitter" }).click();
  await expect(page.getByRole("button", { name: "Lancer" })).toBeVisible();

  await expect.poll(async () => (await stockage(page)).scores.length).toBe(1);
  expect((await stockage(page)).passages).toEqual([]);
  expect(erreurs).toEqual([]);
});

test("dans un onglet caché entre deux Mix, la Partie suivante attend le joueur en pause", async ({ page }) => {
  test.setTimeout(180_000);
  const erreurs = erreursDe(page);
  await noterLeDecompte(page);
  await page.addInitScript(() => {
    Object.defineProperty(document, "hidden", { get: () => (window as unknown as { cache?: boolean }).cache ?? false });
  });
  // Netteté basse : sans carte graphique, la haute ralentit trop une Partie jouée en temps réel.
  await page.goto("/?test&contenu=/content-test/&nettete=basse");
  await page.waitForFunction(() => window.rroJeu !== undefined, undefined, { timeout: 60_000 });
  await expect(page.getByTestId("titre")).toHaveText(["Effets", "Judge Taps"], { timeout: 30_000 });
  await page.getByRole("button", { name: "Playlists" }).click();
  await page.getByRole("button", { name: "Nouvelle Playlist" }).click();
  for (const titre of ["Effets", "Judge Taps"]) {
    await page.getByTestId("mix-a-ajouter").selectOption({ label: titre });
    await page.getByRole("button", { name: "Ajouter" }).click();
  }
  await page.getByRole("button", { name: "Lancer" }).click();
  // Le premier décompte passé, l'onglet se cache sans événement : la Partie en cours continue.
  await suivante(page, 1);
  await page.evaluate(() => ((window as unknown as { cache: boolean }).cache = true));
  await expect(page.getByTestId("pause")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("decompte")).toHaveCount(0);
  await page.evaluate(() => ((window as unknown as { cache: boolean }).cache = false));
  await page.getByRole("button", { name: "Reprendre" }).click();
  await jouer(page, TAPS);
  await expect(page.getByTestId("recapitulatif")).toBeVisible({ timeout: 60_000 });
  expect(erreurs).toEqual([]);
});
