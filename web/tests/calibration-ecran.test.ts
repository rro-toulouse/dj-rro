// Seam : EcranCalibration, la logique de l'écran de calibration sans DOM ni Web Audio (PRD M14,
// ticket 5), comme CalibrationScreen de M7b piloté par ScriptBeat / ScriptTap. Le composant Svelte
// n'y ajoute que l'affichage, le clavier, le métronome et le flash.

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { EcranCalibration } from "../src/calibration/ecran";
import { utiliserLangue } from "../src/i18n/i18n.svelte";
import { ecrit, ecrite } from "./i18n/ecrit";
import { envoyerOffsets, type OffsetsUs } from "../src/calibration/offsets";
import * as F from "../src/moteur/format";
import { FileSab } from "../src/temps-reel/file";

const PERIODE = 0.6; // 100 BPM

/** Joue `n` temps (clics ou flashs) à partir de `debut`, avec un tap à `ecart` de chacun. */
function jouer(ecran: EcranCalibration, ecart: number, n = 16, debut = 10): void {
  for (let i = 0; i < n; i++) {
    const t = debut + i * PERIODE;
    ecran.temps(t);
    ecran.touche("Space", t + ecart);
  }
}

function nouvel(appliquer: (o: OffsetsUs) => void = () => {}, initial: OffsetsUs = { audioUs: 0, videoUs: 0 }) {
  return new EcranCalibration({ initial, appliquer });
}

describe("EcranCalibration", () => {
  // Les textes sont lus en français, la langue des tests Playwright (PRD M18).
  beforeAll(() => utiliserLangue("fr"));
  afterAll(() => utiliserLangue("en"));

  it("une calibration terminée écrit SetOffsets, avec les offsets mesurés, dans la file des commandes", () => {
    const sab = FileSab.creer(F.INBOX_CAPACITY, F.MOTS_COMMANDE);
    const page = new FileSab(sab, F.INBOX_CAPACITY, F.MOTS_COMMANDE);
    const worklet = new FileSab(sab, F.INBOX_CAPACITY, F.MOTS_COMMANDE);
    const ecran = nouvel((o) => envoyerOffsets(page, o));

    ecran.touche("Enter", 0);
    jouer(ecran, 0.03);
    jouer(ecran, -0.012, 16, 30);
    expect(ecran.etape).toBe("fini");

    const recu = new Int32Array(2 * F.MOTS_COMMANDE);
    expect(worklet.vider(recu, 0, 2)).toBe(1);
    const vue = new DataView(recu.buffer);
    expect(vue.getUint32(0, true)).toBe(F.CMD_OFFSETS);
    expect(vue.getFloat64(8, true)).toBe(0);
    expect(vue.getFloat64(16, true)).toBe(1_440); // 30 ms
    expect(vue.getFloat32(24, true)).toBe(-576); // −12 ms
  });

  it("attend Entrée pour commencer à l'étape audio, au tempo de 100 BPM", () => {
    const ecran = nouvel();
    expect(ecran.etape).toBeNull();
    expect(ecran.periodeS).toBeCloseTo(PERIODE, 12);
    ecran.touche("Space", 1);
    expect(ecran.nombreTaps).toBe(0);
    ecran.touche("Enter", 2);
    expect(ecran.etape).toBe("audio");
  });

  it("valide seule une étape au seizième tap", () => {
    const appliquer = vi.fn();
    const ecran = nouvel(appliquer);
    ecran.commencer();
    jouer(ecran, 0.02, 15);
    expect(ecran.etape).toBe("audio");
    expect(ecran.nombreTaps).toBe(15);
    jouer(ecran, 0.02, 1, 10 + 15 * PERIODE);
    expect(ecran.etape).toBe("video");
    expect(ecran.resultat).toEqual({ audioUs: 20_000, videoUs: 0 });
    expect(appliquer).not.toHaveBeenCalled();
  });

  it("valide une étape par Entrée avant le seizième tap", () => {
    const ecran = nouvel();
    ecran.commencer();
    jouer(ecran, 0.025, 6);
    ecran.touche("NumpadEnter", 20);
    expect(ecran.etape).toBe("video");
    expect(ecran.resultat.audioUs).toBe(25_000);
  });

  it("applique les offsets une seule fois, à la fin de l'étape vidéo", () => {
    const appliquer = vi.fn();
    const ecran = nouvel(appliquer, { audioUs: 1, videoUs: 2 });
    ecran.commencer();
    jouer(ecran, 0.01);
    jouer(ecran, 0.04, 16, 30);
    expect(appliquer).toHaveBeenCalledTimes(1);
    expect(appliquer).toHaveBeenCalledWith({ audioUs: 10_000, videoUs: 40_000 });
  });

  it("une étape ratée la recommence avec un message, sans rien appliquer", () => {
    const appliquer = vi.fn();
    const ecran = nouvel(appliquer);
    ecran.commencer();
    const generation = ecran.generation;
    jouer(ecran, 0.01, 2);
    ecran.touche("Enter", 20);
    expect(ecran.etape).toBe("audio");
    expect(ecran.nombreTaps).toBe(0);
    expect(ecrit(ecran.vue().message)).toBe("Pas assez de taps réguliers : recommence l'étape.");
    expect(ecran.generation).toBeGreaterThan(generation);
    expect(appliquer).not.toHaveBeenCalled();

    jouer(ecran, 0.01, 1);
    expect(ecran.vue().message).toBeNull();
  });

  it("R recommence l'étape en cours et relance ses horloges", () => {
    const ecran = nouvel();
    ecran.commencer();
    jouer(ecran, 0.01, 3);
    const generation = ecran.generation;
    ecran.touche("KeyR", 20);
    expect(ecran.nombreTaps).toBe(0);
    expect(ecran.etape).toBe("audio");
    expect(ecran.generation).toBeGreaterThan(generation);
  });

  it("chaque changement d'étape relance les horloges", () => {
    const ecran = nouvel();
    const generations = [ecran.generation];
    ecran.commencer();
    generations.push(ecran.generation);
    jouer(ecran, 0.01);
    generations.push(ecran.generation);
    jouer(ecran, 0.01, 16, 30);
    generations.push(ecran.generation);
    expect(new Set(generations).size).toBe(4);
  });

  it("ignore la répétition automatique de la barre d'espace", () => {
    const ecran = nouvel();
    ecran.commencer();
    ecran.touche("Space", 1);
    ecran.touche("Space", 1.03, true);
    expect(ecran.nombreTaps).toBe(1);
  });

  it("Échap demande le retour, à toute étape", () => {
    const ecran = nouvel();
    expect(ecran.touche("Escape", 0)).toBe("retour");
    ecran.commencer();
    expect(ecran.touche("Escape", 1)).toBe("retour");
    expect(ecran.touche("Space", 2)).toBeNull();
    expect(ecran.touche("KeyQ", 3)).toBeNull();
  });

  it("Entrée, une fois terminé, recommence à partir des offsets mesurés", () => {
    const ecran = nouvel();
    ecran.commencer();
    jouer(ecran, 0.01);
    jouer(ecran, 0.02, 16, 30);
    ecran.touche("Enter", 50);
    expect(ecran.etape).toBe("audio");
    expect(ecran.resultat).toEqual({ audioUs: 10_000, videoUs: 20_000 });
  });

  describe("vue", () => {

    it("invite à commencer, sans résultat ni compteur", () => {
      expect(ecrite(nouvel().vue())).toEqual({
        consigne: "Mesure du retard du son, puis de l'image. Appuie sur Entrée pour commencer.",
        compteur: null,
        message: null,
        resultat: null,
        flash: false,
        commencer: true,
        valider: false,
        recommencer: false,
      });
    });

    it("compte les taps de l'étape audio et montre les offsets courants", () => {
      const ecran = nouvel(undefined, { audioUs: 35_000, videoUs: -79_949 });
      ecran.commencer();
      jouer(ecran, 0.01, 3);
      expect(ecrite(ecran.vue())).toEqual({
        consigne: "Étape 1/2 : tape la barre d'espace sur chaque clic.",
        compteur: "Taps : 3 / 16",
        message: null,
        resultat: "Audio : +35,0 ms · Vidéo : -79,9 ms",
        flash: false,
        commencer: false,
        valider: true,
        recommencer: true,
      });
    });

    it("montre le flash à l'étape vidéo", () => {
      const ecran = nouvel();
      ecran.commencer();
      jouer(ecran, 0.01);
      const vue = ecrite(ecran.vue()) as Record<string, unknown>;
      expect(vue.consigne).toBe("Étape 2/2 : tape la barre d'espace à chaque flash.");
      expect(vue.flash).toBe(true);
      expect(vue.compteur).toBe("Taps : 0 / 16");
    });

    it("annonce la fin, avec les offsets appliqués", () => {
      const ecran = nouvel();
      ecran.commencer();
      jouer(ecran, 0);
      jouer(ecran, 0, 16, 30);
      const vue = ecrite(ecran.vue()) as Record<string, unknown>;
      expect(vue.consigne).toBe("Calibration appliquée pour cette session. Échap pour revenir.");
      expect(vue.resultat).toBe("Audio : 0,0 ms · Vidéo : 0,0 ms");
      expect(vue.commencer).toBe(true);
      expect(vue.flash).toBe(false);
    });

    it("s'écrit en anglais", async () => {
      const ecran = nouvel(undefined, { audioUs: 35_000, videoUs: -79_949 });
      ecran.commencer();
      await utiliserLangue("en");
      const vue = ecrite(ecran.vue()) as Record<string, unknown>;
      await utiliserLangue("fr");
      expect(vue).toMatchObject({
        consigne: "Step 1/2: tap the space bar on each click.",
        compteur: "Taps: 0 / 16",
        resultat: "Audio: +35.0 ms · Video: -79.9 ms",
      });
    });
  });
});
