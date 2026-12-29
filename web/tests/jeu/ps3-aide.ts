// Aide des tests de la platine PS3 : les captures WebHID de la vraie platine.

import { readFileSync } from "node:fs";
import type { LigneFauxHidPs3 } from "../../e2e/faux-hid-ps3";

/** La capture `engine/tests/hardware/ps3/<nom>.jsonl`. */
export function capturePs3(nom: string): LigneFauxHidPs3[] {
  const texte = readFileSync(new URL(`../../../engine/tests/hardware/ps3/${nom}.jsonl`, import.meta.url), "utf8");
  return texte
    .split("\n")
    .filter((l) => l.trim() !== "")
    .map((l) => {
      const { t_us, data } = JSON.parse(l) as { t_us: number; data: string };
      return { tUs: t_us, data: data.split(" ").map((o) => parseInt(o, 16)) };
    });
}
