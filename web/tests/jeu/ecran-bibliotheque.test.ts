// L'écran de Bibliothèque (PRD M16, ticket 5), qui remplace le menu de M14 : la liste des Mix
// importés triée par titre puis par artiste, avec leurs Difficultés, le meilleur score de chacune et
// la date d'import ; le choix d'un Mix et de sa Difficulté, la plus difficile par défaut ; la
// suppression, confirmée. Les Mix livrés (PRD M17, ticket 3) : la fusion du manifeste et des entrées,
// la taille et les scores d'un Mix livré pas encore téléchargé, sa progression.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { utiliserLangue } from "../../src/i18n/i18n.svelte";
import { EcranBibliotheque } from "../../src/jeu/ecran-bibliotheque";
import type { MixLivre } from "../../src/distribution/manifeste";
import type { EntreeBibliotheque, Score } from "../../src/sauvegarde/stockage";

const JOUR = 86_400_000;
/** Le 8 décembre 2026 à 14 h 05, UTC. */
const LE_8 = Date.UTC(2026, 11, 8, 14, 5);

function mix(empreinte: string, titre: string, artiste = "Artiste", importeLe = LE_8, difficultes = ["easy", "expert"]): EntreeBibliotheque {
  return {
    empreinte,
    titre,
    artiste,
    charts: difficultes.map((difficulte) => ({ difficulte, empreinteChart: `${empreinte}-${difficulte}` })),
    importeLe,
  };
}

const score = (empreinteChart: string, points: number, partie = `${empreinteChart}-${points}`): Score => ({
  partie,
  empreinteChart,
  score: points,
  finieLe: LE_8,
});

function ecran(mixes: EntreeBibliotheque[], scores: Score[] = []): EcranBibliotheque {
  const e = new EcranBibliotheque({ fuseau: "UTC" });
  e.charger(mixes, scores);
  return e;
}

describe("EcranBibliotheque", () => {
  // Les dates attendues sont écrites en français.
  beforeAll(() => utiliserLangue("fr"));
  afterAll(() => utiliserLangue("en"));

  it("est vide avant le chargement, sans Partie possible", () => {
    expect(new EcranBibliotheque().vue()).toEqual({ mixes: [], choisi: null, difficulte: null, jouer: false, suppression: null, telechargement: null, stems: null, importEnCours: false });
  });

  it("trie les Mix par titre, puis par artiste, sans tenir compte de la casse ni des accents", () => {
    const vue = ecran([mix("1", "zèbre"), mix("2", "Été", "B"), mix("3", "ete", "A"), mix("4", "Alpha")]).vue();
    expect(vue.mixes.map((m) => [m.titre, m.artiste])).toEqual([
      ["Alpha", "Artiste"],
      ["ete", "A"],
      ["Été", "B"],
      ["zèbre", "Artiste"],
    ]);
  });

  it("distingue deux Mix de même titre et même artiste par leur date d'import, la plus ancienne d'abord", () => {
    const vue = ecran([mix("recent", "Même", "A", LE_8), mix("ancien", "Même", "A", LE_8 - JOUR)]).vue();
    expect(vue.mixes.map((m) => [m.empreinte, m.importeLe])).toEqual([
      ["ancien", "07/12/2026 14:05"],
      ["recent", "08/12/2026 14:05"],
    ]);
  });

  it("écrit les dates dans la langue de l'interface (PRD M18)", async () => {
    const e = ecran([mix("a", "A")]);
    await utiliserLangue("en");
    expect(e.vue().mixes[0].importeLe).toMatch(/^12\/8\/26, 2:05\sPM$/);
    await utiliserLangue("fr");
    expect(e.vue().mixes[0].importeLe).toBe("08/12/2026 14:05");
  });

  it("montre l'auteur et la licence d'un Mix qui en a une, rien pour les autres", () => {
    const licence = { spdx: "CC-BY-4.0", auteur: "Une Artiste", source: "https://exemple.org" };
    const vue = ecran([{ ...mix("a", "Avec"), licence }, mix("b", "Sans")]).vue();
    expect(vue.mixes.map((m) => [m.titre, m.licence])).toEqual([
      ["Avec", licence],
      ["Sans", null],
    ]);
  });

  it("montre pour chaque Difficulté le meilleur score de son Empreinte de Chart", () => {
    const vue = ecran([mix("m", "Mix")], [score("m-expert", 120), score("m-expert", 340), score("m-expert", 200), score("autre-easy", 999)]).vue();
    expect(vue.mixes[0].difficultes).toEqual([
      { code: 2, nom: "Easy", meilleur: null },
      { code: 5, nom: "Expert", meilleur: 340 },
    ]);
  });

  it("choisit un Mix avec sa Difficulté la plus difficile par défaut, puis une autre de ses Difficultés", () => {
    const e = ecran([mix("a", "A", "X", LE_8, ["beginner", "hard"]), mix("b", "B")]);
    e.choisir("a");
    expect(e.vue()).toMatchObject({ choisi: "a", difficulte: 4, jouer: true });
    e.choisirDifficulte(1);
    expect(e.vue().difficulte).toBe(1);
    e.choisirDifficulte(5);
    expect(e.vue().difficulte).toBe(1);
    e.choisir("b");
    expect(e.vue()).toMatchObject({ choisi: "b", difficulte: 5 });
    e.choisir("inconnu");
    expect(e.vue()).toMatchObject({ choisi: "b" });
  });

  it("donne la demande de Partie : l'Empreinte du Mix, la Difficulté et son Empreinte de Chart", () => {
    const e = ecran([mix("m", "Mix")]);
    expect(e.demande()).toBeNull();
    e.choisir("m");
    e.choisirDifficulte(2);
    expect(e.demande()).toEqual({ empreinte: "m", titre: "Mix", difficulte: 2, empreinteChart: "m-easy" });
  });

  it("garde le choix au rechargement de la liste, et l'oublie quand le Mix disparaît", () => {
    const e = ecran([mix("a", "A"), mix("b", "B")]);
    e.choisir("a");
    e.choisirDifficulte(2);
    e.charger([mix("a", "A"), mix("b", "B")], [score("a-easy", 10)]);
    expect(e.vue()).toMatchObject({ choisi: "a", difficulte: 2 });
    e.charger([mix("b", "B")], []);
    expect(e.vue()).toMatchObject({ choisi: null, difficulte: null, jouer: false });
  });

  it("demande confirmation avant de supprimer, et l'annulation ne supprime rien", () => {
    const e = ecran([mix("a", "Mon Mix")]);
    e.demanderSuppression("a");
    expect(e.vue().suppression).toEqual({ empreinte: "a", titre: "Mon Mix", livre: false });
    e.annulerSuppression();
    expect(e.vue().suppression).toBeNull();
    expect(e.confirmerSuppression()).toBeNull();
  });

  it("la confirmation rend l'Empreinte à supprimer, une seule fois", () => {
    const e = ecran([mix("a", "A")]);
    e.choisir("a");
    e.demanderSuppression("a");
    expect(e.confirmerSuppression()).toBe("a");
    expect(e.vue().suppression).toBeNull();
    expect(e.confirmerSuppression()).toBeNull();
    e.demanderSuppression("inconnu");
    expect(e.vue().suppression).toBeNull();
  });
});

function livre(empreinte: string, titre: string, taille = 14_680_064): MixLivre {
  return {
    slug: titre.toLowerCase(),
    empreinte,
    titre,
    artiste: "Livreur",
    licence: { spdx: "CC-BY-4.0", auteur: "Livreur", source: "https://example.org/" },
    charts: ["easy", "expert"].map((difficulte) => ({ difficulte, empreinteChart: `${empreinte}-${difficulte}` })),
    audio: ["green.opus", "blue.opus", "red.opus"],
    taille,
  };
}

const telecharge = (l: MixLivre): EntreeBibliotheque => ({
  empreinte: l.empreinte,
  titre: l.titre,
  artiste: l.artiste,
  charts: l.charts,
  importeLe: LE_8,
  origine: "livre",
});

describe("EcranBibliotheque, Mix livrés", () => {
  it("liste les Mix livrés pas encore téléchargés avec leur taille et leurs meilleurs scores, parmi les Mix importés", () => {
    const e = new EcranBibliotheque({ fuseau: "UTC" });
    e.charger([mix("i", "Importé")], [score("l-expert", 777)], [livre("l", "Livré")]);
    const [importe, livr] = e.vue().mixes;
    expect(importe).toMatchObject({ empreinte: "i", livre: false, telecharge: true, taille: "" });
    expect(livr).toEqual({
      empreinte: "l",
      titre: "Livré",
      artiste: "Livreur",
      licence: { spdx: "CC-BY-4.0", auteur: "Livreur", source: "https://example.org/" },
      importeLe: "",
      livre: true,
      telecharge: false,
      taille: "14.0 MB",
      difficultes: [
        { code: 2, nom: "Easy", meilleur: null },
        { code: 5, nom: "Expert", meilleur: 777 },
      ],
    });
  });

  it("écrit la taille dans la langue de l'interface (PRD M18)", async () => {
    const e = new EcranBibliotheque();
    e.charger([], [], [livre("l", "Livré")]);
    expect(e.vue().mixes[0].taille).toBe("14.0 MB");
    await utiliserLangue("fr");
    expect(e.vue().mixes[0].taille).toMatch(/^14,0\sMo$/);
    await utiliserLangue("en");
    expect(e.vue().mixes[0].taille).toBe("14.0 MB");
  });

  it("un Mix livré téléchargé n'apparaît qu'une fois, sans taille", () => {
    const l = livre("l", "Livré");
    const e = new EcranBibliotheque({ fuseau: "UTC" });
    e.charger([telecharge(l)], [], [l]);
    expect(e.vue().mixes).toHaveLength(1);
    expect(e.vue().mixes[0]).toMatchObject({ livre: true, telecharge: true, taille: "", importeLe: "" });
  });

  it("un Mix livré pas encore téléchargé se choisit, est à télécharger, mais ne se joue pas", () => {
    const e = new EcranBibliotheque();
    e.charger([], [], [livre("l", "Livré")]);
    expect(e.aTelecharger()).toBeNull();
    e.choisir("l");
    expect(e.vue()).toMatchObject({ choisi: "l", difficulte: 5, jouer: false });
    expect(e.aTelecharger()).toBe("l");
    expect(e.demande()).toBeNull();

    e.charger([telecharge(livre("l", "Livré"))], [], [livre("l", "Livré")]);

    expect(e.aTelecharger()).toBeNull();
    expect(e.vue()).toMatchObject({ choisi: "l", difficulte: 5, jouer: true });
    expect(e.demande()).toEqual({ empreinte: "l", titre: "Livré", difficulte: 5, empreinteChart: "l-expert" });
  });

  it("montre la progression d'un téléchargement, jusqu'à sa fin", () => {
    const e = new EcranBibliotheque();
    e.charger([], [], [livre("l", "Livré")]);
    e.progression("l", 0, 0);
    expect(e.vue().telechargement).toEqual({ empreinte: "l", pourcent: 0 });
    e.progression("l", 512, 1024);
    expect(e.vue().telechargement).toEqual({ empreinte: "l", pourcent: 50 });
    e.finTelechargement();
    expect(e.vue().telechargement).toBeNull();
  });

  it("supprimer un Mix livré se confirme comme un vidage du cache ; pas encore téléchargé, il ne se supprime pas", () => {
    const l = livre("l", "Livré");
    const e = new EcranBibliotheque();
    e.charger([], [], [l]);
    e.demanderSuppression("l");
    expect(e.vue().suppression).toBeNull();
    e.charger([telecharge(l)], [], [l]);
    e.demanderSuppression("l");
    expect(e.vue().suppression).toEqual({ empreinte: "l", titre: "Livré", livre: true });
  });
});

describe("le choix des trois Stems (#11)", () => {
  const fichiers = ["drums.wav", "other.wav", "vocals.wav"].map((n) => new File([], n));
  const lanes = (ecran: EcranBibliotheque) => ecran.vue().stems?.map((s) => s.lane);

  it("propose une Lane par fichier, et rend les fichiers dans l'ordre des Lanes", () => {
    const ecran = new EcranBibliotheque();
    expect(ecran.vue().stems).toBeNull();
    ecran.choisirStems(fichiers);
    expect(lanes(ecran)).toEqual([2, 1, 0]);
    expect(ecran.confirmerStems()?.map((f) => f.name)).toEqual(["vocals.wav", "other.wav", "drums.wav"]);
    expect(ecran.vue().stems).toBeNull();
  });

  it("échange les Lanes, pour que chacune garde un seul fichier", () => {
    const ecran = new EcranBibliotheque();
    ecran.choisirStems(fichiers);
    ecran.choisirLane(0, 0);
    expect(lanes(ecran)).toEqual([0, 1, 2]);
  });

  it("annuler ferme le choix", () => {
    const ecran = new EcranBibliotheque();
    ecran.choisirStems(fichiers);
    ecran.annulerStems();
    expect(ecran.vue().stems).toBeNull();
    expect(ecran.confirmerStems()).toBeNull();
  });

  it("pendant un Import, aucune Partie ne se lance", () => {
    const ecran = new EcranBibliotheque();
    ecran.importEnCours = true;
    expect(ecran.vue()).toMatchObject({ importEnCours: true, jouer: false });
    expect(ecran.demande()).toBeNull();
  });
});
