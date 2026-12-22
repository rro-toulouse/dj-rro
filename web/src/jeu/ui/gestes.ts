// Ce que fait un geste de la navigation (navigation.ts) sur l'écran affiché : il déplace le focus du
// DOM, clique, ou règle le champ qui a le focus. Chaque écran se navigue ainsi sans code à lui ; un
// écran qui a mieux à faire (la Bibliothèque : défiler choisit un Mix) écoute l'événement `geste` et
// l'annule. Un dialogue ouvert prend tous les gestes.
//
// Repères : `data-ecran` sur la racine d'un écran, `data-retour` sur ce que clique le bouton rouge,
// `data-actions` sur ce que clique le bouton bleu, `data-depart` sur le premier focus.

import type { Geste } from "../navigation";

const NAVIGABLES = "button, a[href], select, input:not([type=file])";
/** Le pas d'un curseur, en crans de l'input. */
const PAS_CURSEUR = 5;

const visible = (e: HTMLElement) => e.tabIndex >= 0 && !e.matches(":disabled") && e.getClientRects().length > 0;

export const champDeTexte = (e: Element | null): boolean =>
  e instanceof HTMLInputElement && !["checkbox", "range", "button", "file"].includes(e.type);

const navigables = (portee: ParentNode): HTMLElement[] =>
  [...portee.querySelectorAll<HTMLElement>(NAVIGABLES)].filter(visible);

/** Déplace le focus de `pas` dans `portee`, depuis `depart` ; sans départ, sur le premier élément. */
export function defilerDans(portee: ParentNode, depart: HTMLElement | null, pas: number): void {
  const liste = navigables(portee);
  const i = depart ? liste.indexOf(depart) : -1;
  const suivant = liste[i < 0 ? 0 : Math.max(0, Math.min(liste.length - 1, i + pas))];
  suivant?.focus();
  suivant?.scrollIntoView({ block: "nearest" });
}

export function appliquerGeste(racine: ParentNode, geste: Geste): void {
  const dialogue = [...racine.querySelectorAll<HTMLElement>("[role=dialog], [role=alertdialog]")].at(-1);
  const portee = dialogue ?? racine.querySelector<HTMLElement>("[data-ecran]");
  if (!portee || (!dialogue && !portee.dispatchEvent(new CustomEvent("geste", { detail: geste, cancelable: true })))) {
    return;
  }
  const liste = navigables(portee);
  const actif = liste.find((e) => e === document.activeElement);
  switch (geste.type) {
    case "defiler": {
      const i = actif ? liste.indexOf(actif) + geste.pas : liste.findIndex((e) => "depart" in e.dataset);
      const suivant = liste[Math.max(0, Math.min(liste.length - 1, i))];
      suivant?.focus();
      suivant?.scrollIntoView({ block: "nearest" });
      break;
    }
    case "valider":
      if (actif instanceof HTMLSelectElement) {
        changerSelection(actif, 1, true);
      } else if (!champDeTexte(actif ?? null)) {
        (actif ?? liste.find((e) => "depart" in e.dataset))?.click();
      }
      break;
    case "retour":
      liste.find((e) => "retour" in e.dataset)?.click();
      break;
    case "actions":
      liste.find((e) => "actions" in e.dataset)?.click();
      break;
    case "regler":
      regler(portee, actif, geste.pas);
  }
}

function regler(portee: HTMLElement, actif: HTMLElement | undefined, pas: 1 | -1): void {
  if (actif instanceof HTMLSelectElement) {
    changerSelection(actif, pas, false);
  } else if (actif instanceof HTMLInputElement && actif.type === "range") {
    actif.stepUp(pas * PAS_CURSEUR);
    actif.dispatchEvent(new Event("input", { bubbles: true }));
  } else {
    // Sinon, le Crossfader règle la Difficulté de l'écran.
    const radios = [...portee.querySelectorAll<HTMLElement>("[role=radio]")].filter((e) => !e.matches(":disabled"));
    radios[radios.findIndex((e) => e.ariaChecked === "true") + pas]?.click();
  }
}

function changerSelection(select: HTMLSelectElement, pas: 1 | -1, boucle: boolean): void {
  const n = select.options.length;
  const i = select.selectedIndex + pas;
  if (boucle || (i >= 0 && i < n)) {
    select.selectedIndex = (i + n) % n;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  }
}

/** Action Svelte : prend le focus à l'ouverture. */
export function focaliser(element: HTMLElement): void {
  element.focus({ preventScroll: true });
}
