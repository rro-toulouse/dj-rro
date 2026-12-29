import assert from "node:assert/strict";
import { test } from "node:test";
import { Cadence, hexa, lire, rapportLumiere } from "./rapport.js";

/** Un rapport au repos selon PlasticBand. */
function repos() {
  const r = new Uint8Array(27);
  r[2] = 0x0f;
  r.fill(128, 3, 7);
  r[22] = 0x02; // Crossfader à 0x200
  r[24] = 0x02; // boutons du plateau, neutre à 0x200
  return r;
}

test("au repos : rien d'appuyé, plateaux immobiles, Crossfader au centre", () => {
  assert.deepEqual(lire(repos()), {
    boutons: 0,
    systeme: 0,
    croix: 15,
    plateauGauche: 0,
    plateauDroit: 0,
    molette: 0,
    crossfader: 512,
    boutonsDroite: 0,
    boutonsGauche: 0,
  });
});

test("chaque côté a sa vitesse et ses boutons", () => {
  const r = repos();
  r[5] = 0;
  r[6] = 255;
  r[23] = 0x01 | 0x40;
  const e = lire(r);
  assert.equal(e.plateauGauche, -128);
  assert.equal(e.plateauDroit, 127);
  assert.equal(e.boutonsDroite, 1);
  assert.equal(e.boutonsGauche, 4);
});

test("molette et Crossfader sur 10 bits, petit-boutistes", () => {
  const r = repos();
  r.set([0xff, 0x03, 0x34, 0x01], 19);
  assert.equal(lire(r).molette, 1023);
  assert.equal(lire(r).crossfader, 0x134);
});

test("un rapport trop court est refusé", () => assert.equal(lire(new Uint8Array(26)), null));

test("la lumière et l'hexa", () => {
  assert.equal(hexa(rapportLumiere(true)), "91 01 01 00 00 00 00 00");
  assert.equal(rapportLumiere(false)[2], 0);
});

test("la cadence compte les trous, silence final compris", () => {
  const c = new Cadence();
  [0, 10, 20, 150].forEach((t) => c.ajouter(t));
  c.finir(400);
  assert.deepEqual(c.resume(), { rapports: 4, hz: 20, ecartTypeMs: 56.57, trouMaxMs: 250, trous: 2 });
});
