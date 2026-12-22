// La navigation des menus : une platine y fait défiler (plateau), valide (vert), revient (rouge),
// ouvre les actions (bleu) et règle (Crossfader). Le clavier fait les mêmes gestes, hors d'un champ.

import { describe, expect, it } from "vitest";
import { MAPPING_PAR_DEFAUT } from "../../src/jeu/mapping";
import { AiguillagePlatine, gesteDuClavier, type Geste, NavigationPlatine } from "../../src/jeu/navigation";

function platine() {
  const gestes: Geste[] = [];
  let t = 0;
  const n = new NavigationPlatine((g) => gestes.push(g), () => t);
  const etat = (e: Partial<{ buttons: number; platterSpeed: number; crossfader: number }>, ms = 16) => {
    t += ms;
    n.input({ buttons: 0, platterSpeed: 0, crossfader: 0, effectsDial: 0, ...e });
  };
  const passer = (ms: number) => {
    t += ms;
    n.tick();
  };
  passer(200);
  return { gestes, etat, passer, n };
}

describe("NavigationPlatine", () => {
  it("un bouton agit à l'appui, une fois", () => {
    const { gestes, etat } = platine();
    etat({});
    etat({ buttons: 1 });
    etat({ buttons: 1 });
    etat({});
    etat({ buttons: 2 });
    etat({ buttons: 6 });
    expect(gestes).toEqual([{ type: "valider" }, { type: "retour" }, { type: "actions" }]);
  });

  it("un bouton déjà tenu à l'arrivée dans le menu ne compte pas", () => {
    const { gestes, etat, n } = platine();
    n.armer();
    etat({ buttons: 1 });
    etat({ buttons: 1 });
    expect(gestes).toEqual([]);
    n.armer({ buttons: 1, platterSpeed: 0, crossfader: 0, effectsDial: 0 });
    etat({ buttons: 5 });
    expect(gestes).toEqual([{ type: "actions" }]);
  });

  it("le plateau défile d'un cran par douzième de tour, dans son sens", () => {
    const { gestes, etat } = platine();
    etat({});
    for (let i = 0; i < 60; i++) etat({ platterSpeed: 0.5 });
    const bas = gestes.length;
    expect(bas).toBeGreaterThanOrEqual(5);
    expect(bas).toBeLessThanOrEqual(6);
    expect(gestes[0]).toEqual({ type: "defiler", pas: 1 });
    for (let i = 0; i < 60; i++) etat({ platterSpeed: -0.5 });
    expect(gestes.at(-1)).toEqual({ type: "defiler", pas: -1 });
  });

  it("un plateau qui tourne sans rien envoyer continue de défiler", () => {
    const { gestes, etat, passer } = platine();
    etat({ platterSpeed: 0.5 });
    for (let i = 0; i < 60; i++) passer(16);
    expect(gestes.length).toBeGreaterThanOrEqual(5);
  });

  it("la dérive lente du plateau ne défile pas ; un onglet qui revient ne défile pas d'un coup", () => {
    const { gestes, etat, passer } = platine();
    etat({});
    for (let i = 0; i < 1000; i++) etat({ platterSpeed: 0.02 });
    expect(gestes).toEqual([]);
    etat({ platterSpeed: 0.5 });
    passer(60_000);
    expect(gestes.length).toBeLessThanOrEqual(1);
  });

  it("le Crossfader règle d'un cran par 0,4, depuis sa position de départ", () => {
    const { gestes, etat, n } = platine();
    n.armer();
    etat({ crossfader: -0.9 });
    etat({ crossfader: -0.9 }, 200);
    etat({ crossfader: -0.6 });
    expect(gestes).toEqual([]);
    etat({ crossfader: -0.45 });
    etat({ crossfader: 0.4 });
    etat({ crossfader: 0.35 });
    etat({ crossfader: -0.1 });
    expect(gestes.map((g) => (g as { pas: number }).pas)).toEqual([1, 1, 1, -1]);
  });
});

describe("AiguillagePlatine", () => {
  const etat = (buttons: number) => ({ buttons, platterSpeed: 0, crossfader: 0, effectsDial: 0 });

  it("envoie la platine au menu pendant la pause, et rend au moteur l'état présent à la reprise", () => {
    const recus: number[] = [];
    const { gestes, n } = platine();
    const a = new AiguillagePlatine({ input: (e) => recus.push(e.buttons) }, n);
    a.input(etat(1));
    a.mettreEnPause(true);
    a.input(etat(0));
    a.input(etat(2));
    a.mettreEnPause(false);
    expect(recus).toEqual([1, 2]);
    expect(gestes).toEqual([{ type: "retour" }]);
  });
});

describe("gesteDuClavier", () => {
  const m = MAPPING_PAR_DEFAUT;
  it("les flèches, Entrée et Échap, et les boutons de Lane du mapping", () => {
    expect(gesteDuClavier("ArrowDown", m, "libre")).toEqual({ type: "defiler", pas: 1 });
    expect(gesteDuClavier("ArrowUp", m, "libre")).toEqual({ type: "defiler", pas: -1 });
    expect(gesteDuClavier("ArrowRight", m, "libre")).toEqual({ type: "regler", pas: 1 });
    expect(gesteDuClavier("ArrowLeft", m, "libre")).toEqual({ type: "regler", pas: -1 });
    expect(gesteDuClavier("Enter", m, "libre")).toEqual({ type: "valider" });
    expect(gesteDuClavier("KeyA", m, "libre")).toEqual({ type: "valider" });
    expect(gesteDuClavier("KeyS", m, "libre")).toEqual({ type: "retour" });
    expect(gesteDuClavier("Escape", m, "libre")).toEqual({ type: "retour" });
    expect(gesteDuClavier("KeyD", m, "libre")).toEqual({ type: "actions" });
    expect(gesteDuClavier("KeyQ", m, "libre")).toBeNull();
  });

  it("dans un champ de texte, seules les flèches verticales et Échap naviguent", () => {
    expect(gesteDuClavier("KeyA", m, "texte")).toBeNull();
    expect(gesteDuClavier("ArrowLeft", m, "texte")).toBeNull();
    expect(gesteDuClavier("Enter", m, "texte")).toBeNull();
    expect(gesteDuClavier("ArrowDown", m, "texte")).toEqual({ type: "defiler", pas: 1 });
    expect(gesteDuClavier("Escape", m, "texte")).toEqual({ type: "retour" });
  });
});
