// Banc d'essai du moteur, banc.html (PRD M12, ticket 4 ; PRD M14, ticket 3) : choisir le dossier
// d'un Mix, le jouer, le mettre en pause, se déplacer et bouger le Crossfader. Position, transport
// et latence sont lus dans le snapshot.

import { difficultesDisponibles } from "../moteur/chargement";
import * as F from "../moteur/format";
import { MoteurWeb } from "../moteur/moteur-web";
import { depuisDossier, depuisInput } from "./dossier";

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const choisir = element<HTMLButtonElement>("choisir");
const dossier = element<HTMLInputElement>("dossier");
const difficulte = element<HTMLSelectElement>("difficulte");
const erreur = element<HTMLParagraphElement>("erreur");
const commandes = element<HTMLFieldSetElement>("commandes");
const seek = element<HTMLInputElement>("seek");
const crossfader = element<HTMLInputElement>("crossfader");

const ETATS = ["Stopped", "Playing", "Paused", "Ended"];
const secondes = (frames: number) => `${(frames / 48_000).toFixed(2)} s`;

element("isolation").textContent = crossOriginIsolated
  ? "Page isolée : SharedArrayBuffer disponible."
  : "Page non isolée (COOP/COEP absents) : le moteur ne peut pas démarrer.";

let moteur: MoteurWeb | null = null;
let fichiers = new Map<string, Blob>();

async function charger(): Promise<void> {
  erreur.textContent = "";
  commandes.disabled = true;
  try {
    moteur ??= await MoteurWeb.creer(`${import.meta.env.BASE_URL}rro_web.wasm`);
    seek.max = String(await moteur.loadMix(fichiers, Number(difficulte.value)));
    seek.value = "0";
    commandes.disabled = false;
  } catch (e) {
    erreur.textContent = e instanceof Error ? e.message : String(e);
  }
}

/** Propose les Charts du dossier, la plus haute Difficulté d'abord choisie, puis charge le Mix. */
async function choisi(nouveaux: Map<string, Blob>): Promise<void> {
  fichiers = nouveaux;
  difficulte.replaceChildren(new Option("Sans Chart", "0"));
  for (const { code, nom } of difficultesDisponibles(fichiers.keys())) {
    difficulte.add(new Option(nom, String(code)));
  }
  difficulte.selectedIndex = difficulte.options.length - 1;
  difficulte.disabled = false;
  await charger();
}

choisir.addEventListener("click", async () => {
  if (!window.showDirectoryPicker) {
    dossier.click();
    return;
  }
  try {
    await choisi(await depuisDossier(await window.showDirectoryPicker({ mode: "read" })));
  } catch (e) {
    // Choix annulé.
    if (!(e instanceof DOMException && e.name === "AbortError")) {
      throw e;
    }
  }
});
dossier.addEventListener("change", () => dossier.files && choisi(depuisInput(dossier.files)));
difficulte.addEventListener("change", charger);
element("lecture").addEventListener("click", () => moteur?.play());
element("pause").addEventListener("click", () => moteur?.pause());
seek.addEventListener("change", () => moteur?.seek(Number(seek.value)));
crossfader.addEventListener("input", () => moteur?.crossfader(Number(crossfader.value)));

let glisse = false;
seek.addEventListener("pointerdown", () => (glisse = true));
seek.addEventListener("pointerup", () => (glisse = false));

function afficher(): void {
  const snap = moteur?.snapshot();
  if (snap) {
    element("position").textContent = secondes(snap.songPosition);
    element("etat").textContent = ETATS[snap.state] ?? String(snap.state);
    element("latence").textContent = `${snap.outputLatency} frames (${((snap.outputLatency / 48) | 0).toString()} ms)`;
    if (!glisse && snap.state !== F.STATE_STOPPED) {
      seek.value = String(Math.max(0, snap.songPosition));
    }
  }
  requestAnimationFrame(afficher);
}
requestAnimationFrame(afficher);
