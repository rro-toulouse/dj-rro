// Matériaux néon (ADR 0011, PRD M14 ticket 2, #270) : chaque slot de matériau d'un asset (M_Body,
// M_Edge, M_Fill) reçoit un matériau émissif peint depuis la palette du Thème, comme NeonMaterial
// et NeonSlots dans Unity ; les matériaux sans slot sont peints d'un bloc.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Mesh, MeshStandardMaterial, type Object3D } from "three";
import { describe, expect, it } from "vitest";
import { lireAsset } from "../src/art/assets";
import {
  creerNeon,
  creerNeonTransparent,
  RUGOSITE,
  SlotsNeon,
  slotDuMateriau,
  SURFACE,
  type Couleur,
  type Peinture,
  type Slot,
} from "../src/art/neon";

// Palette du Thème Néon (Theme.Neon dans Unity). Le Thème TS arrive avec le ticket 1 (#269) : la
// scène (ticket 3) branchera paint() de src/highway/note-slots.ts à la place de cette peinture.
const NEON = {
  green: { r: 0.2, g: 0.85, b: 0.3 },
  blue: { r: 0.25, g: 0.45, b: 0.95 },
  laneGlow: 0.06,
  zoneGlow: 0.3,
  noteGlow: 1.2,
};
const CORPS: Couleur = { r: 0.024, g: 0.031, b: 0.047 };
const FILL_ALPHA = 0.35;

/** Peinture des slots d'une Note à venir (docs/art/notes.md §1.2, NoteSlots.Paint). */
function peinture(jeton: Couleur): (slot: Slot) => Peinture {
  return (slot) =>
    slot === "body"
      ? { color: CORPS, emission: 0, alpha: 1 }
      : slot === "fill"
        ? { color: jeton, emission: NEON.zoneGlow, alpha: FILL_ALPHA }
        : { color: jeton, emission: NEON.noteGlow, alpha: 1 };
}

async function charger(nom: string): Promise<Object3D> {
  const url = new URL(`../public/art/Highway/${nom}.glb`, import.meta.url);
  const octets = readFileSync(fileURLToPath(url));
  return lireAsset(octets.buffer.slice(octets.byteOffset, octets.byteOffset + octets.byteLength));
}

function materiauxDe(objet: Object3D): MeshStandardMaterial[] {
  const liste: MeshStandardMaterial[] = [];
  objet.traverse((o) => {
    if (o instanceof Mesh) for (const m of [o.material].flat()) liste.push(m as MeshStandardMaterial);
  });
  return liste;
}

function rgb(c: { r: number; g: number; b: number }) {
  return [c.r, c.g, c.b].map((x) => Number(x.toFixed(6)));
}

describe("slot d'un nom de matériau", () => {
  it.each([
    ["M_Body", "body"],
    ["M_Edge", "edge"],
    ["M_Fill", "fill"],
    ["M_Core", "core"],
    ["M_Edge.001", "edge"],
    ["M_Fill (Instance)", "fill"],
    ["M_Lane", null],
    ["M_Crossfader.012", null],
    ["", null],
  ])("%s → %s", (nom, slot) => {
    expect(slotDuMateriau(nom)).toBe(slot);
  });
});

describe("matériau néon", () => {
  it("émet la couleur à l'intensité donnée, sur une surface sombre de la même teinte", () => {
    const m = creerNeon(NEON.green, 2);
    expect(rgb(m.emissive)).toEqual(rgb(NEON.green));
    expect(m.emissiveIntensity).toBe(2);
    expect(rgb(m.color)).toEqual(rgb({ r: 0.2 * SURFACE, g: 0.85 * SURFACE, b: 0.3 * SURFACE }));
    expect(m.roughness).toBe(RUGOSITE);
    expect(m.metalness).toBe(0);
    expect(m.transparent).toBe(false);
  });

  it("translucide : mélangé par son opacité, sans écrire la profondeur", () => {
    const m = creerNeonTransparent(NEON.blue, 0.3, FILL_ALPHA);
    expect(rgb(m.emissive)).toEqual(rgb(NEON.blue));
    expect(m.transparent).toBe(true);
    expect(m.opacity).toBe(FILL_ALPHA);
    expect(m.depthWrite).toBe(false);
  });
});

describe("slots néon d'un asset", () => {
  it("pour chaque slot, la couleur émissive est celle de la palette du Thème", async () => {
    const trainee = await charger("SM_TailStraight");
    const slots = SlotsNeon.equiper(trainee);
    slots.peindre(peinture(NEON.green), { color: NEON.green, emission: NEON.laneGlow, alpha: 1 });

    const arete = slots.materiau("edge")!;
    expect(rgb(arete.emissive)).toEqual(rgb(NEON.green));
    expect(arete.emissiveIntensity).toBe(NEON.noteGlow);
    expect(arete.transparent).toBe(false);

    const fond = slots.materiau("fill")!;
    expect(rgb(fond.emissive)).toEqual(rgb(NEON.green));
    expect(fond.emissiveIntensity).toBe(NEON.zoneGlow);
    expect(fond.transparent).toBe(true);
    expect(fond.opacity).toBe(FILL_ALPHA);

    // Le corps garde sa teinte sombre, sans émission.
    const corps = slots.materiau("body")!;
    expect(rgb(corps.color)).toEqual(rgb(CORPS));
    expect(rgb(corps.emissive)).toEqual([0, 0, 0]);
  });

  it("chaque maillage porte le matériau de son slot", async () => {
    const trainee = await charger("SM_TailStraight");
    const avant = new Map<Mesh, string>();
    trainee.traverse((o) => {
      if (o instanceof Mesh) avant.set(o, (o.material as MeshStandardMaterial).name);
    });
    const slots = SlotsNeon.equiper(trainee);
    for (const [maillage, nom] of avant) {
      expect(maillage.material).toBe(slots.materiau(slotDuMateriau(nom)!));
      expect((maillage.material as MeshStandardMaterial).name).toBe(nom);
    }
    expect(slots.aDesSlots).toBe(true);
  });

  it("le cœur clair d'un palet a son propre matériau opaque", async () => {
    const slots = SlotsNeon.equiper(await charger("SM_NoteTap"));
    const blanc = { r: 1, g: 1, b: 1 };
    slots.peindre((s) => (s === "core" ? { color: blanc, emission: 2, alpha: 1 } : peinture(NEON.green)(s)), { color: blanc, emission: 0, alpha: 1 });
    expect(rgb(slots.materiau("core")!.emissive)).toEqual([1, 1, 1]);
    expect(slots.materiau("core")!.transparent).toBe(false);
    expect(rgb(slots.materiau("edge")!.emissive)).toEqual(rgb(NEON.green));
  });

  it("un asset sans slot est peint d'un bloc", async () => {
    const marqueur = await charger("SM_Crossfader");
    const slots = SlotsNeon.equiper(marqueur);
    slots.peindre(peinture(NEON.blue), { color: NEON.blue, emission: NEON.laneGlow, alpha: 1 });
    expect(slots.aDesSlots).toBe(false);
    const materiaux = materiauxDe(marqueur);
    expect(materiaux.length).toBeGreaterThan(0);
    for (const m of materiaux) {
      expect(m).toBe(slots.repere);
      expect(rgb(m.emissive)).toEqual(rgb(NEON.blue));
      expect(m.emissiveIntensity).toBe(NEON.laneGlow);
    }
  });

  it("chaque objet a ses matériaux : repeindre l'un ne touche pas l'autre", async () => {
    const a = SlotsNeon.equiper(await charger("SM_NoteTap"));
    const b = SlotsNeon.equiper(await charger("SM_NoteTap"));
    a.peindre(peinture(NEON.green), { color: NEON.green, emission: 1, alpha: 1 });
    b.peindre(peinture(NEON.blue), { color: NEON.blue, emission: 1, alpha: 1 });
    expect(a.materiau("edge")).not.toBe(b.materiau("edge"));
    expect(rgb(a.materiau("edge")!.emissive)).toEqual(rgb(NEON.green));
    expect(rgb(b.materiau("edge")!.emissive)).toEqual(rgb(NEON.blue));
  });
});
