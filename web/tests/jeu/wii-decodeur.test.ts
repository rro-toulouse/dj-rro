// Seam : DecodeurWii, le WiiDecoder de Rust (#321) vu du thread principal par rro_web.wasm. Les
// captures WebHID de M10 lui sont passées comme les rapports d'un `inputreport` : identifiant, puis
// `data` sans l'identifiant (2 octets de boutons de la Wiimote, puis l'extension).

import { describe, expect, it } from "vitest";
import { DecodeurWii, RAPPORT_ETAT } from "../../src/jeu/wii/decodeur";
import { capture, donnees32, moduleRro } from "./wii-aide";

function etats(nom: string) {
  const decodeur = DecodeurWii.creer(moduleRro());
  return capture(nom).map((l) => decodeur.pousser(0x32, donnees32(l.ext), l.tUs));
}

describe("DecodeurWii", () => {
  it("la capture horaire donne une Platter Speed positive, l'antihoraire une négative", () => {
    const horaire = etats("platine-horaire");
    expect(horaire.every((e) => e !== null)).toBe(true);
    expect(Math.max(...horaire.map((e) => e!.platterSpeed))).toBeGreaterThan(0.5);
    expect(Math.min(...etats("platine-antihoraire").map((e) => e!.platterSpeed))).toBeLessThan(-0.5);
  });

  it("chaque bouton de la capture apparaît seul, dans les bits de l'EtatPlatine", () => {
    const boutons = new Set(etats("boutons").map((e) => e!.buttons));
    for (const bit of [1, 2, 4, 8, 16, 32]) {
      expect(boutons.has(bit), `bit ${bit}`).toBe(true);
    }
  });

  it("le Crossfader va de −1 à +1", () => {
    const positions = etats("crossfader").map((e) => e!.crossfader);
    expect(Math.min(...positions)).toBe(-1);
    expect(Math.max(...positions)).toBe(1);
  });

  it("un rapport d'état 0x20 ou un accusé ne donne aucun état", () => {
    const decodeur = DecodeurWii.creer(moduleRro());
    expect(decodeur.pousser(RAPPORT_ETAT, new Uint8Array([0, 0, 0x02, 0, 0, 0x80]), 0)).toBeNull();
    expect(decodeur.pousser(0x22, new Uint8Array([0, 0, 0x16, 0]), 0)).toBeNull();
  });
});
