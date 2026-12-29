// Les fiches de la section « Commandes » (ADR 0021, amendement du 2026-12-29) : une par Input Device,
// avec les mêmes lignes pour tous, et l'un de cinq états.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { utiliserLangue } from "../../src/i18n/i18n.svelte";
import { message, type Message } from "../../src/i18n/message";
import { type EntreesFiches, type FicheAppareil, fichesAppareils } from "../../src/jeu/fiches-appareils";
import { type InputDevice, InputDevices, type TypeInputDevice } from "../../src/jeu/input-devices";
import { ecrit } from "../i18n/ecrit";

beforeAll(() => utiliserLangue("fr"));
afterAll(() => utiliserLangue("en"));

const CALIBRABLE = {} as NonNullable<InputDevice["calibration"]>;

function appareil(type: TypeInputDevice, id: string, connecte = true, nom: Message = message("platines.wii")): InputDevice {
  const calibration = type === "clavier" || type === "midi" ? undefined : CALIBRABLE;
  return { type, id, nom, connecte, calibration, surConnexion: () => () => {}, brancher: () => () => {} };
}

function fiches(appareils: InputDevice[], options: Partial<EntreesFiches> = {}): FicheAppareil[] {
  const registre = new InputDevices(appareil("clavier", "clavier", true, message("platines.clavier")));
  appareils.forEach((a) => registre.ajouter(a));
  registre.choisir(options.choix ?? null);
  return fichesAppareils({
    appareils: registre.appareils,
    actif: registre.actif,
    choix: null,
    calibrations: {},
    manettes: [],
    wii: { etat: null },
    ps3: { etat: null, reconnecter: false },
    ...options,
  });
}

const fiche = (liste: FicheAppareil[], cle: string) => liste.find((f) => f.cle === cle)!;
const etats = (liste: FicheAppareil[]) => Object.fromEntries(liste.map((f) => [f.cle, f.etat]));

const PS3 = { facteurHoraire: 0.09, facteurAntihoraire: 0.108, crossfaderMin: 12, crossfaderMax: 1010, zoneMorte: 1 };

describe("fichesAppareils", () => {
  it("liste tous les types gérés, même jamais connectés, le clavier d'abord", () => {
    const liste = fiches([]);
    expect(liste.map((f) => f.cle)).toEqual(["clavier", "xbox", "wii", "ps3"]);
    expect(etats(liste)).toEqual({ clavier: "actif", xbox: "aConnecter", wii: "aConnecter", ps3: "aConnecter" });
  });

  it("une platine connectée est active, une autre est prête, une débranchée est éteinte", () => {
    const liste = fiches([appareil("wii", "wii"), appareil("ps3", "ps3"), appareil("xbox", "xbox:0", false)]);
    expect(etats(liste)).toEqual({ clavier: "pret", xbox: "eteint", wii: "actif", ps3: "pret" });
  });

  it("sans WebHID, les platines Wii et PS3 restent listées et disent quel navigateur il faut", () => {
    const liste = fiches([], { wii: null, ps3: null });
    for (const cle of ["wii", "ps3"]) {
      const f = fiche(liste, cle);
      expect(f.etat).toBe("indisponible");
      expect(ecrit(f.conseil)).toMatch(/Chrome ou Edge/);
      expect(f.connexion).toBeNull();
      expect(f.calibration).toBeNull();
      expect(f.toujours).toBeNull();
    }
  });

  it("une platine déjà utilisée mais pas encore vue par la page est éteinte, pas à connecter", () => {
    expect(fiche(fiches([], { choix: "wii" }), "wii").etat).toBe("eteint");
    expect(fiche(fiches([], { calibrations: { ps3: PS3 } }), "ps3").etat).toBe("eteint");
    const ps3 = fiche(fiches([], { ps3: { etat: message("platines.ps3.deconnectee"), reconnecter: true } }), "ps3");
    expect(ps3.etat).toBe("eteint");
    expect(ps3.connexion).toEqual({ type: "selecteur", reconnecter: true });
    expect(ecrit(ps3.conseil)).toMatch(/dongle/);
  });

  it("dit l'erreur d'une platine sous son état, sans état de plus", () => {
    const etat = message("platines.wii.erreur", { erreur: "extension inconnue" });
    const f = fiche(fiches([appareil("wii", "wii", false)], { wii: { etat } }), "wii");
    expect(f.etat).toBe("eteint");
    expect(ecrit(f.conseil)).toBe("Platine Wii : extension inconnue");
  });

  it("« Toujours utiliser cet appareil » est cochée sur l'appareil choisi, même absent", () => {
    const liste = fiches([appareil("ps3", "ps3")], { choix: "wii" });
    expect(fiche(liste, "wii").toujours).toEqual({ id: "wii", coche: true });
    expect(fiche(liste, "ps3").toujours).toEqual({ id: "ps3", coche: false });
    expect(fiche(liste, "clavier").toujours).toEqual({ id: "clavier", coche: false });
    // Jamais configurée : rien à utiliser.
    expect(fiche(liste, "xbox").toujours).toBeNull();
  });

  it("une platine connectée se calibre même si une autre est active ; éteinte, la fiche dit pourquoi non", () => {
    const liste = fiches([appareil("wii", "wii"), appareil("ps3", "ps3"), appareil("xbox", "xbox:0", false)], {
      calibrations: { ps3: PS3 },
    });
    expect(fiche(liste, "ps3").calibration).toMatchObject({ id: "ps3", possible: true, faite: true });
    expect(fiche(liste, "wii").calibration).toMatchObject({ id: "wii", possible: true, faite: false });
    expect(ecrit(fiche(liste, "wii").calibration?.etat)).toMatch(/par défaut/);
    expect(fiche(liste, "xbox").calibration).toMatchObject({ id: "xbox:0", possible: false });
    expect(fiche(liste, "clavier").calibration).toBeNull();
  });

  it("seul le clavier a un Mapping, et sa fiche rappelle que les menus et Échap lui restent", () => {
    const liste = fiches([]);
    expect(liste.filter((f) => f.mapping).map((f) => f.cle)).toEqual(["clavier"]);
    expect(ecrit(fiche(liste, "clavier").conseil)).toMatch(/Échap/);
  });

  it("la fiche Xbox 360 demande quelle manette est la platine", () => {
    const manettes = [{ index: 0, nom: message("platines.xbox", { n: 1 }), platine: false }];
    const f = fiche(fiches([], { manettes }), "xbox");
    expect(f.connexion).toEqual({ type: "manettes", manettes });
    expect(ecrit(fiche(fiches([]), "xbox").conseil)).toMatch(/Aucune manette/);
  });

  it("accepte plusieurs appareils d'un même type, chacun sous son nom, après les platines", () => {
    const liste = fiches([
      appareil("midi", "midi:a", true, message("platines.ps3")),
      appareil("midi", "midi:b", false, message("platines.wii")),
    ]);
    expect(liste.map((f) => f.cle)).toEqual(["clavier", "xbox", "wii", "ps3", "midi:a", "midi:b"]);
    expect(fiche(liste, "midi:a")).toMatchObject({ etat: "actif", nom: message("platines.ps3"), calibration: null });
    expect(fiche(liste, "midi:b").etat).toBe("eteint");
  });
});
