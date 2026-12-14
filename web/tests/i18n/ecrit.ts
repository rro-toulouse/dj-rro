// Pour les tests des modèles de vue (PRD M18) : leurs messages, écrits dans la langue active.

import { type Message, tm } from "../../src/i18n/message";

const estMessage = (v: unknown): v is Message =>
  typeof v === "object" && v !== null && typeof (v as { cle?: unknown }).cle === "string";

/** Le texte de `m` dans la langue active ; vide sans message. */
export function ecrit(m: Message | null | undefined): string {
  return m ? tm(m) : "";
}

/** `vue`, chaque message remplacé par son texte dans la langue active, `null` gardé. */
export function ecrite(vue: unknown): unknown {
  if (estMessage(vue)) {
    return tm(vue);
  }
  if (Array.isArray(vue)) {
    return vue.map(ecrite);
  }
  if (typeof vue === "object" && vue !== null) {
    return Object.fromEntries(Object.entries(vue).map(([cle, valeur]) => [cle, ecrite(valeur)]));
  }
  return vue;
}
