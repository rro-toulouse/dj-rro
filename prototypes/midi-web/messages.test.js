import assert from "node:assert/strict";
import { test } from "node:test";
import { Controles, dossier, Flux, hexa, lire, systeme, tempsReel } from "./messages.js";

test("une note appuyée, relâchée par Note Off ou par une vélocité nulle", () => {
  assert.deepEqual(lire([0x97, 36, 127]), { cle: "note 36, canal 8", valeur: 127 });
  assert.deepEqual(lire([0x87, 36, 64]), { cle: "note 36, canal 8", valeur: 0 });
  assert.deepEqual(lire([0x97, 36, 0]), { cle: "note 36, canal 8", valeur: 0 });
});

test("un CC, un message système et l'horloge", () => {
  assert.deepEqual(lire([0xb0, 34, 65]), { cle: "CC 34, canal 1", valeur: 65 });
  assert.equal(lire([0xf0, 1, 0xf7]), null);
  assert.equal(tempsReel([0xfe]), true);
  assert.equal(tempsReel([0x90, 1, 1]), false);
});

test("les pas d'un CC relatif, dans les deux codages", () => {
  const c = new Controles();
  for (const v of [65, 66, 63]) c.ajouter([0xb0, 34, v]);
  for (const v of [1, 127, 127]) c.ajouter([0xb0, 35, v]);
  assert.equal(c.resume()["CC 34, canal 1"].sommeCentree, 2);
  assert.equal(c.resume()["CC 35, canal 1"].sommeSignee, -1);
  assert.equal(c.liste()[0].cle, "CC 35, canal 1");
});

test("un trou sans rafale est une pause, un trou suivi d'une rafale est un gel", () => {
  const pause = new Flux();
  for (const t of [0, 10, 500, 510, 520, 530, 540, 550]) pause.ajouter(t, t + 1);
  assert.deepEqual(pause.resume(), { messages: 8, actifS: 0, retardMaxMs: 1, trous: 1, rafales: 0 });
  const gel = new Flux();
  for (const t of [0, 10, 500, 500, 501, 501, 502, 503]) gel.ajouter(t, t);
  assert.equal(gel.resume().rafales, 1);
});

test("un message livré en retard", () => {
  const f = new Flux();
  f.ajouter(1000, 1180);
  assert.equal(f.resume().retardMaxMs, 180);
});

test("le dossier d'un contrôleur", () => {
  assert.equal(dossier("mac", "PIONEER DDJ-RB"), "mac-pioneer-ddj-rb");
  assert.equal(dossier("windows", "☃"), "windows-sans-nom");
  assert.equal(systeme("Mozilla/5.0 (Windows NT 10.0; Win64; x64)"), "windows");
  assert.equal(systeme("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)"), "mac");
  assert.equal(hexa([0xb0, 1, 127]), "b0 01 7f");
});
