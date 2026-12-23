// Réglages de la page du jeu (PRD M14, tickets 3 et 4), lus dans l'URL. Le Mix et la Difficulté se
// choisissent dans le menu ; restent :
// - `demo` : la démonstration du ticket 3, sans menu : une Partie simulée sur la Timeline de
//   démonstration, ou sur `timeline` ;
// - `timeline` : chemin d'une Timeline de test en JSON, qui lance la démonstration ;
// - `instant` : la démonstration figée à ce temps depuis le début de la lecture, en secondes,
//   pour les images de référence (ticket 6) ;
// - `euphorie` : la démonstration se joue en Euphoria, pour son image de référence ;
// - `theme` : identifiant du Thème (neon, high-contrast, sober) ;
// - `debug` : l'overlay de debug (temps de frame, Engine Events jetés) ;
// - `test` : expose le compteur de Notes rendues et le harnais des tests Playwright ;
// - `titre` : l'écran titre en mode test, qui commence sinon par la Bibliothèque ;
// - `reglages` : le jeu s'ouvre sur l'écran des Réglages, sans écran titre : le retour de la page de
//   calibration de la latence. La page l'ôte de l'adresse une fois lu ;
// - `contenu`, en mode test seulement : la base des Mix livrés (manifeste, `mix.json`, Charts et
//   audio) à la place de `content/` et de config.json, pour la fixture du serveur de dev (PRD M17,
//   ticket 3) ;
// - `nettete` : le niveau de netteté du Highway (`basse`, `moyenne`, `haute`), jamais gardé.

import { type Nettete, netteteLue } from "../art/nettete";

export interface Reglages {
  demo: boolean;
  timeline: string | null;
  /** Temps où la démonstration est figée, en secondes ; `null` : elle joue en temps réel. */
  instant: number | null;
  /** La démonstration se joue en Euphoria. */
  euphorie: boolean;
  theme: string;
  debug: boolean;
  test: boolean;
  /** Le jeu s'ouvre sur l'écran titre : son geste permet le son des Extraits (ADR 0021). */
  titre: boolean;
  /** Base des Mix livrés de test, terminée par `/` ; `null` : ceux du jeu. */
  contenu: string | null;
  /** Le jeu s'ouvre sur l'écran des Réglages. */
  reglages: boolean;
  /** La netteté forcée ; `null` : celle du jeu. */
  nettete: Nettete | null;
}

export function reglagesDeLaPage(search: string): Reglages {
  const p = new URLSearchParams(search);
  const timeline = p.get("timeline");
  const brut = p.get("instant");
  const instant = brut === null || brut.trim() === "" || !Number.isFinite(Number(brut)) ? null : Number(brut);
  return {
    demo: p.has("demo") || timeline !== null || instant !== null,
    timeline,
    instant,
    euphorie: p.has("euphorie"),
    theme: p.get("theme") ?? "neon",
    debug: p.has("debug"),
    test: p.has("test"),
    titre: !p.has("reglages") && (!p.has("test") || p.has("titre")),
    contenu: p.has("test") && p.get("contenu") ? p.get("contenu")!.replace(/\/?$/, "/") : null,
    reglages: p.has("reglages"),
    nettete: netteteLue(p.get("nettete")),
  };
}
