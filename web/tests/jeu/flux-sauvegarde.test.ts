// L'export et l'import de la sauvegarde depuis l'écran des réglages (PRD M16, ticket 6) : le choix
// des Mix à l'export, la fusion par défaut dans un profil non vierge, et « Remplacer tout » qui
// demande une confirmation.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { utiliserLangue } from "../../src/i18n/i18n.svelte";
import { ErreurJoueur } from "../../src/i18n/erreurs";
import { FluxSauvegarde, type OperationsSauvegarde } from "../../src/jeu/flux-sauvegarde";
import type { ModeImport, SauvegardeLue } from "../../src/sauvegarde/archive";
import { ecrit, ecrite } from "../i18n/ecrit";

// Les textes et les erreurs sont lus en français, la langue des tests Playwright (PRD M18).
beforeAll(() => utiliserLangue("fr"));
afterAll(() => utiliserLangue("en"));

const LUE: SauvegardeLue = {
  version: 1,
  scores: [],
  enregistrements: [],
  reglages: [],
  playlists: [],
  passagesPlaylist: [],
  mixes: null,
  messages: [],
};

function operations(vierge: boolean, lue: Partial<SauvegardeLue> = {}) {
  const journal = { exports: [] as boolean[], appliques: [] as ModeImport[] };
  const ops: OperationsSauvegarde = {
    exporter: async (avecMixes) => void journal.exports.push(avecMixes),
    lire: async () => ({ ...LUE, ...lue }),
    vierge: async () => vierge,
    appliquer: async (_lue, mode) => {
      journal.appliques.push(mode);
      return [];
    },
  };
  return { ops, journal };
}

const zip = new Blob([]);

describe("FluxSauvegarde", () => {
  it("exporte sans les Mix, sauf si le joueur les choisit", async () => {
    const { ops, journal } = operations(true);
    const flux = new FluxSauvegarde(ops);
    expect(flux.vue().avecMixes).toBe(false);
    await flux.exporter();
    flux.basculerMixes(true);
    await flux.exporter();
    expect(journal.exports).toEqual([false, true]);
  });

  it("importe tout de suite dans un profil vierge", async () => {
    const { ops, journal } = operations(true);
    const flux = new FluxSauvegarde(ops);
    await flux.choisir(zip);
    expect(journal.appliques).toEqual(["fusion"]);
    expect(ecrite(flux.vue())).toMatchObject({ etape: "repos", message: "Sauvegarde importée.", details: [], erreur: "" });
  });

  it("dans un profil non vierge, demande fusion ou « Remplacer tout » ; la fusion s'applique", async () => {
    const { ops, journal } = operations(false);
    const flux = new FluxSauvegarde(ops);
    await flux.choisir(zip);
    expect(flux.vue().etape).toBe("choix");
    expect(ecrit(flux.vue().message)).toBe("Ce profil contient déjà des données : fusionner la sauvegarde, ou tout remplacer ?");
    expect(journal.appliques).toEqual([]);
    await flux.fusionner();
    expect(journal.appliques).toEqual(["fusion"]);
    expect(flux.vue().etape).toBe("repos");
  });

  it("« Remplacer tout » demande une confirmation, et l'annulation n'importe rien", async () => {
    const { ops, journal } = operations(false);
    const flux = new FluxSauvegarde(ops);
    await flux.choisir(zip);
    flux.remplacerTout();
    expect(flux.vue().etape).toBe("confirmation");
    flux.annuler();
    expect(flux.vue().etape).toBe("repos");
    expect(journal.appliques).toEqual([]);

    await flux.choisir(zip);
    flux.remplacerTout();
    await flux.confirmer();
    expect(journal.appliques).toEqual(["remplacer"]);
  });

  it("montre les sections ignorées et les Mix non restaurés", async () => {
    const { ops } = operations(true, { messages: ["Section inconnue ignorée : « playlists.json »."] });
    ops.appliquer = async () => ["« X » n'est pas restauré : refusé."];
    const flux = new FluxSauvegarde(ops);
    await flux.choisir(zip);
    expect(ecrite(flux.vue())).toMatchObject({
      message: "Sauvegarde importée.",
      details: ["Section inconnue ignorée : « playlists.json ».", "« X » n'est pas restauré : refusé."],
    });
  });

  it("montre l'erreur d'une sauvegarde refusée, sans rien importer", async () => {
    const { ops, journal } = operations(false);
    ops.lire = async () => {
      throw new ErreurJoueur("erreurs.sauvegarde.pasUneSauvegarde", { fichier: "sauvegarde.json" });
    };
    const flux = new FluxSauvegarde(ops);
    await flux.choisir(zip);
    expect(flux.vue()).toMatchObject({ etape: "repos", erreur: "Pas de sauvegarde.json : ce zip n'est pas une sauvegarde de dj-rro." });
    expect(journal.appliques).toEqual([]);
  });
});
