// La Bibliothèque et les Playlists dans les deux langues (PRD M18, ticket 3) : les composants, rendus
// par le rendu serveur de Svelte, n'écrivent que des textes du catalogue de la langue choisie ; les
// dates, les tailles et les scores passent par les `Intl` de cette langue.

import { render } from "svelte/server";
import { afterAll, describe, expect, it } from "vitest";
import { utiliserLangue } from "../../src/i18n/i18n.svelte";
import { texteAvis, unAvis } from "../../src/jeu/avis";
import type { Langue } from "../../src/i18n/langues";
import { EcranBibliotheque } from "../../src/jeu/ecran-bibliotheque";
import { EcranPlaylists } from "../../src/jeu/ecran-playlists";
import Bibliotheque from "../../src/jeu/ui/Bibliotheque.svelte";
import Playlists from "../../src/jeu/ui/Playlists.svelte";
import type { ActionsJeu } from "../../src/jeu/vue";
import type { EntreeBibliotheque } from "../../src/sauvegarde/stockage";

/** Le 8 décembre 2026 à 14 h 05, UTC. */
const LE_8 = Date.UTC(2026, 11, 8, 14, 5);

const actions = new Proxy({}, { get: () => () => {} }) as ActionsJeu;

const importe = (empreinte: string, titre: string): EntreeBibliotheque => ({
  empreinte,
  titre,
  artiste: "Artiste",
  charts: ["easy", "expert"].map((difficulte) => ({ difficulte, empreinteChart: `${empreinte}-${difficulte}` })),
  importeLe: LE_8,
});

/** Le texte visible du HTML rendu : sans balises ni commentaires, les espaces réduits. */
const texte = (html: string) =>
  html
    .replace(/<!--[^]*?-->/g, "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** La Bibliothèque : un Mix importé avec un score, un Mix livré à télécharger, la suppression demandée. */
function bibliotheque(choisi: string): string {
  const e = new EcranBibliotheque({ fuseau: "UTC" });
  e.charger([importe("i", "Importé"), importe("sans", "")], [{ partie: "p", empreinteChart: "i-expert", score: 12345, finieLe: LE_8 }], [
    {
      slug: "livre",
      empreinte: "l",
      titre: "Livré",
      artiste: "Artiste",
      licence: { spdx: "CC-BY-4.0", auteur: "Artiste", source: "https://example.org/" },
      charts: [{ difficulte: "expert", empreinteChart: "l-expert" }],
      audio: [],
      taille: 1_363_149,
    },
  ]);
  e.choisir(choisi);
  e.demanderSuppression("i");
  const { body } = render(Bibliotheque, { props: { vue: e.vue(), actions, chargement: false } });
  return texte(body) + " " + [...body.matchAll(/(?:title|aria-label)="([^"]*)"/g)].map((m) => m[1]).join(" ");
}

/** La Bibliothèque vide : ses imports sont sur l'écran, et non dans « Actions ». */
const vide = () => texte(render(Bibliotheque, { props: { vue: new EcranBibliotheque().vue(), actions, chargement: false } }).body);

/** Les Playlists : une Playlist choisie avec un Mix et un Mix absent, la suppression demandée. */
function playlists(): string {
  const e = new EcranPlaylists();
  e.charger(
    [{ id: "a", nom: "Soirée", mix: ["taps", "0123456789abcdef"], creeeLe: LE_8, modifieeLe: LE_8 }],
    [],
    [{ empreinte: "taps", titre: "", artiste: "A", charts: [{ difficulte: "expert", empreinteChart: "t" }], livre: true, telecharge: false }],
  );
  e.choisir("a");
  e.demanderSuppression("a");
  const { body } = render(Playlists, { props: { vue: e.vue(), actions, chargement: false } });
  return texte(body) + " " + [...body.matchAll(/(?:title|aria-label)="([^"]*)"/g)].map((m) => m[1]).join(" ");
}

async function en(langue: Langue): Promise<void> {
  await utiliserLangue(langue);
}

describe("la Bibliothèque et les Playlists en anglais et en français", () => {
  afterAll(() => utiliserLangue("en"));

  it("la Bibliothèque s'affiche en anglais", async () => {
    await en("en");
    const page = bibliotheque("i") + bibliotheque("l") + bibliotheque("sans") + vide();
    for (const attendu of [
      "Import a folder",
      "Import a zip",
      "Untitled",
      "imported on 12/8/26, 2:05 PM",
      "Bundled Mix · 1.3 MB to download",
      "Expert 12,345",
      "Easy –",
      "Actions",
      "Difficulty",
      "Play",
      "Playlists",
      "Settings",
      "Calibrate latency",
      "Delete “Importé”?",
      "Confirm deletion",
      "Cancel",
    ]) {
      expect(page).toContain(attendu);
    }
    expect(page).not.toMatch(/Importer|importé le|Mix livré|Sans titre|Supprimer|Jouer|Réglages|Annuler/);
  });

  it("la Bibliothèque vide s'affiche en anglais", async () => {
    await en("en");
    const { body } = render(Bibliotheque, { props: { vue: new EcranBibliotheque().vue(), actions, chargement: true } });
    expect(texte(body)).toContain("The Library is empty");
    expect(texte(body)).toContain("Loading…");
  });

  it("les Playlists s'affichent en anglais", async () => {
    await en("en");
    const page = playlists();
    for (const attendu of [
      "New Playlist",
      "2 Mixes",
      "Name",
      "Untitled",
      "to download",
      "Missing Mix (01234567)",
      "removed from the Library",
      "Move up",
      "Move down",
      "Remove",
      "Add",
      "Difficulty",
      "Start",
      "Delete Playlist",
      "Back",
      "Delete the Playlist “Soirée”",
      "Confirm deletion",
      "Cancel",
    ]) {
      expect(page).toContain(attendu);
    }
    expect(page).not.toMatch(/Nouvelle|Sans titre|à télécharger|Mix absent|Monter|Retirer|Ajouter|Lancer|Retour|Annuler/);
  });

  it("les Playlists vides s'affichent en anglais", async () => {
    await en("en");
    const { body } = render(Playlists, { props: { vue: new EcranPlaylists().vue(), actions, chargement: false } });
    expect(texte(body)).toContain("No Playlists");
  });

  it("le français reste celui d'avant, avec les nombres et les dates en français", async () => {
    await en("fr");
    const b = bibliotheque("i") + bibliotheque("l") + bibliotheque("sans") + vide();
    for (const attendu of ["Importer un dossier", "importé le 08/12/2026 14:05", "Mix livré · 1,3 Mo à télécharger", "Expert 12 345", "Easy –", "Sans titre", "Calibrer la latence"]) {
      expect(b).toContain(attendu);
    }
    const p = playlists();
    for (const attendu of ["Nouvelle Playlist", "2 Mix", "Mix absent (01234567)", "supprimé de la Bibliothèque", "à télécharger", "Monter"]) {
      expect(p).toContain(attendu);
    }
  });

  it("les avis de la Bibliothèque sont traduits au rendu, dans la langue active", async () => {
    const avis = [
      unAvis("bibliotheque.avis.import", { nom: "Taps" }),
      unAvis("bibliotheque.avis.telechargement", { titre: "Taps" }),
      unAvis("bibliotheque.avis.doublon", { titre: "Taps" }),
      unAvis("bibliotheque.avis.disparu", { titre: "Taps" }),
      unAvis("bibliotheque.avis.nonPersistant"),
    ];
    await en("en");
    expect(avis.map(texteAvis)).toEqual([
      "Importing “Taps”…",
      "Downloading “Taps”…",
      "“Taps” was already in the Library: its title and artist are updated.",
      "The files of “Taps” are missing: the Mix is removed from the Library. Its scores are kept, and will come back if it is imported again.",
      "The browser did not grant persistent storage: it may erase the Library if space runs low.",
    ]);
    await en("fr");
    expect(avis.map(texteAvis)).toEqual([
      "Import de « Taps »…",
      "Téléchargement de « Taps »…",
      "« Taps » était déjà dans la Bibliothèque : son titre et son artiste sont mis à jour.",
      "Les fichiers de « Taps » ont disparu : le Mix est retiré de la Bibliothèque. Ses scores restent, et reviendront s'il est réimporté.",
      "Le navigateur n'a pas rendu le stockage persistant : il peut effacer la Bibliothèque si l'espace manque.",
    ]);
  });
});
