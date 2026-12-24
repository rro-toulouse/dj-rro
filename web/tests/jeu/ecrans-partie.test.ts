// Les écrans de la Partie (PRD M18, ticket 4) : le HUD, la pause et l'écran de fin s'écrivent dans
// la langue du joueur, rendus par le rendu serveur de Svelte. L'anglais fait référence ; les scores et
// les séries passent par `Intl.NumberFormat` de la langue ; Euphoria, Rewind et les jugements Perfect,
// Good et Miss restent tels quels.

import { render } from "svelte/server";
import { afterEach, describe, expect, it } from "vitest";
import { utiliserLangue } from "../../src/i18n/i18n.svelte";
import type { VueEnchainement, VueRecapitulatif } from "../../src/jeu/enchainement";
import { Bilan, Hud as ModeleHud } from "../../src/jeu/hud";
import * as P from "../../src/partie/format";
import type { EtatJuge } from "../../src/partie/partie";
import type { ActionsJeu } from "../../src/jeu/vue";
import Fin from "../../src/jeu/ui/Fin.svelte";
import Hud from "../../src/jeu/ui/Hud.svelte";
import Pause from "../../src/jeu/ui/Pause.svelte";
import Recapitulatif from "../../src/jeu/ui/Recapitulatif.svelte";

const ETAT: EtatJuge = {
  score: 123_456,
  streak: 1_234,
  multiplier: 4,
  euphoriaSegments: 2,
  euphoriaActive: true,
  rewindCharges: 2,
  replaying: false,
  resultatsJetes: 0,
  meilleurStreak: 2_345,
  euphoriaPhrase: 0,
  euphoriaTemps: 0,
};

const r = (kind: number) => ({ kind, note: 0, position: 0, offset: 0 });

function vueHud() {
  const hud = new ModeleHud();
  hud.maj([r(P.RESULT_PERFECT)], ETAT);
  return hud.vue();
}

function vueBilan() {
  const bilan = new Bilan();
  bilan.maj([r(P.RESULT_PERFECT), r(P.RESULT_GOOD), r(P.RESULT_HOLD_BROKEN)], ETAT);
  return bilan.vue();
}

const PLAYLIST: VueEnchainement = { nom: "Soirée", cumul: 98_765, recapitulatif: null };

const RECAPITULATIF: VueRecapitulatif = { page: 0, pages: 3, mixes: [{ titre: "Ascend", score: 1_234 }, { titre: "", score: 5 }], detail: null };

const actions = new Proxy({}, { get: () => () => {} }) as ActionsJeu;
const rien = () => {};

/** Le texte du HTML `html`, rappel du Rewind compris même éteint : sans balises, ni commentaires, ni blancs répétés. Les espaces
 * fines insécables des nombres en français restent. */
const texte = (html: string) =>
  html
    .replace(/<!--[^]*?-->/g, "")
    .replace(/<[^>]*>/g, " ")
    .replace(/[ \t\r\n]+/g, " ")
    .trim();

describe("écrans de la Partie en anglais", () => {
  afterEach(() => utiliserLangue("en"));

  it("le HUD", async () => {
    await utiliserLangue("en");
    expect(texte(render(Hud, { props: { vue: vueHud() } }).body)).toBe(
      "Score 123,456 Streak 1,234 Multiplier x4 Rewind 2 Euphoria! Rewind Perfect",
    );
  });

  it("le HUD montre le multiplicateur en cours sans le prochain, et dit sa jauge aux lecteurs d'écran", async () => {
    await utiliserLangue("en");
    const hud = new ModeleHud();
    hud.maj([], { ...ETAT, streak: 13, multiplier: 4 });
    const { body } = render(Hud, { props: { vue: hud.vue() } });
    expect(texte(body)).toContain("Multiplier x4 Rewind");
    expect(body).toMatch(/role="meter" aria-label="Multiplier progress" aria-valuemin="0" aria-valuemax="8" aria-valuenow="5"/);
  });

  it("la pause", async () => {
    await utiliserLangue("en");
    expect(texte(render(Pause, { props: { actions } }).body)).toBe("Pause Resume Restart Quit");
  });

  it("l'écran de fin", async () => {
    await utiliserLangue("en");
    const html = render(Fin, { props: { vue: vueBilan(), menu: rien } }).body;
    expect(texte(html)).toBe(
      "Mix complete 123,456 Perfect 1 Good 1 Miss 0 Stray 0 Hold complete 0 Hold broken 1 Best streak 2,345 Menu",
    );
    expect(html).toContain('data-testid="fin-HoldBroken"');
  });

  it("le HUD d'une Playlist montre aussi le total", async () => {
    await utiliserLangue("en");
    expect(texte(render(Hud, { props: { vue: vueHud(), total: 222_221 } }).body)).toContain("Score 123,456 Total 222,221 Streak");
  });

  it("le récapitulatif d'une Playlist : le total et chaque Mix, puis une page par Mix", async () => {
    await utiliserLangue("en");
    const props = { vue: PLAYLIST, recapitulatif: RECAPITULATIF, tourner: rien, playlists: rien };
    expect(texte(render(Recapitulatif, { props }).body)).toBe(
      "Playlist complete · Soirée 98,765 Ascend 1,234 Untitled 5 Playlists ← Previous 1 / 3 Next →",
    );
    const detail = { ...RECAPITULATIF, page: 1, detail: { rang: "1 / 2", titre: "Ascend", bilan: vueBilan() } };
    expect(texte(render(Recapitulatif, { props: { ...props, recapitulatif: detail } }).body)).toBe(
      "1 / 2 · Ascend 123,456 Perfect 1 Good 1 Miss 0 Stray 0 Hold complete 0 Hold broken 1 Best streak 2,345 Playlists ← Previous 2 / 3 Next →",
    );
  });
});

describe("écrans de la Partie en français", () => {
  afterEach(() => utiliserLangue("en"));

  it("sont en français, avec les nombres écrits en français", async () => {
    await utiliserLangue("fr");
    const espace = " ";
    expect(texte(render(Hud, { props: { vue: vueHud() } }).body)).toBe(
      `Score 123${espace}456 Série 1${espace}234 Multiplicateur x4 Rewind 2 Euphoria ! Rewind Perfect`,
    );
    expect(texte(render(Pause, { props: { actions } }).body)).toBe("Pause Reprendre Recommencer Quitter");
    expect(texte(render(Fin, { props: { vue: vueBilan(), menu: rien } }).body)).toBe(
      `Mix terminé 123${espace}456 Perfect 1 Good 1 Miss 0 Stray 0 Tenue réussie 0 Tenue rompue 1 Meilleure série 2${espace}345 Menu`,
    );
    const props = { vue: PLAYLIST, recapitulatif: RECAPITULATIF, tourner: rien, playlists: rien };
    expect(texte(render(Recapitulatif, { props }).body)).toContain(`Playlist terminée · Soirée 98${espace}765`);
  });
});
