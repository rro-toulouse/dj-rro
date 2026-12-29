// Les fiches de la section « Commandes » des Réglages (ADR 0021, amendement du 2026-12-29) : une par
// Input Device, avec les mêmes lignes dans le même ordre, `null` quand l'appareil n'a pas cette
// ligne. Les types gérés sont toujours listés, même jamais connectés ; tout autre appareil du registre
// (demain, un contrôleur MIDI par port) a la sienne à la suite.

import { message, type Message } from "../i18n/message";
import type { Calibrations, TypeCalibrable } from "../reglages/reglages";
import type { VueManette } from "./ecran-reglages";
import type { InputDevice, TypeInputDevice } from "./input-devices";
import { decrireCalibrationPs3 } from "./ps3/calibration";
import { decrireCalibrationWii } from "./wii/calibration";
import { decrireCalibrationXbox } from "./xbox";

/** `actif` : il pilote le jeu ; `pret` : connecté, mais un autre pilote ; `eteint` : connu, ne répond
 * pas ; `aConnecter` : jamais configuré ; `indisponible` : le navigateur ne sait pas le lire. */
export type EtatAppareil = "actif" | "pret" | "eteint" | "aConnecter" | "indisponible";

/** Comment on connecte l'appareil : dire quelle manette de l'API Gamepad est la platine, ou ouvrir le
 * sélecteur de WebHID. */
export type ConnexionAppareil =
  | { type: "manettes"; manettes: readonly VueManette[] }
  | { type: "selecteur"; reconnecter: boolean };

export interface FicheAppareil {
  /** Unique et stable : le type d'un type géré, sinon l'id de l'appareil. */
  cle: string;
  type: TypeInputDevice;
  nom: Message;
  etat: EtatAppareil;
  /** Une ligne sous l'état : l'erreur, ou quoi faire ; `null` si tout va bien. */
  conseil: Message | null;
  /** « Toujours utiliser cet appareil » ; `null` tant qu'il n'y a rien à utiliser. */
  toujours: { id: string; coche: boolean } | null;
  connexion: ConnexionAppareil | null;
  /** La Turntable Calibration gardée ; `possible` : la platine est connectée, active ou non. */
  calibration: { id: string; etat: Message; faite: boolean; possible: boolean } | null;
  /** L'appareil a un Mapping. */
  mapping: boolean;
}

export interface EntreesFiches {
  appareils: readonly InputDevice[];
  actif: InputDevice;
  /** L'id choisi dans les Réglages ; `null` : automatique. */
  choix: string | null;
  calibrations: Readonly<Calibrations>;
  manettes: readonly VueManette[];
  /** `null` sans WebHID. */
  wii: { etat: Message | null } | null;
  ps3: { etat: Message | null; reconnecter: boolean } | null;
}

const PAS_CALIBREE = message("reglages.platines.pasCalibree");
const NAVIGATEUR = message("reglages.appareils.navigateur");

function calibrationDecrite(type: TypeCalibrable, { xbox, wii, ps3 }: Readonly<Calibrations>): Message | null {
  switch (type) {
    case "xbox":
      return xbox ? decrireCalibrationXbox(xbox) : null;
    case "wii":
      return wii ? decrireCalibrationWii(wii) : null;
    case "ps3":
      return ps3 ? decrireCalibrationPs3(ps3) : null;
  }
}

/** Les fiches, dans l'ordre de la liste. */
export function fichesAppareils(e: EntreesFiches): FicheAppareil[] {
  const { wii, ps3 } = e;
  const aucuneManette = e.manettes.length === 0;
  const geres = [
    ficheClavier(e),
    fichePlatine(e, "xbox", {
      nom: message("reglages.platines.xbox"),
      connexion: { type: "manettes", manettes: e.manettes },
      aConnecter: message(aucuneManette ? "reglages.platines.aucuneManette" : "reglages.appareils.quelleManette"),
      eteinte: message("reglages.appareils.xboxEteinte"),
    }),
    fichePlatine(e, "wii", {
      nom: message("reglages.platines.wii"),
      connexion: wii && { type: "selecteur", reconnecter: false },
      aConnecter: message("reglages.appareils.connecterWii"),
      eteinte: wii?.etat ?? message("platines.wii.deconnectee"),
    }),
    fichePlatine(e, "ps3", {
      nom: message("reglages.platines.ps3"),
      connexion: ps3 && { type: "selecteur", reconnecter: ps3.reconnecter },
      aConnecter: message("reglages.appareils.connecterPs3"),
      eteinte: ps3?.etat ?? message("platines.ps3.deconnectee"),
      connue: ps3 !== null && (ps3.reconnecter || ps3.etat !== null),
    }),
  ];
  const types = geres.map((f) => f.type);
  return [...geres, ...e.appareils.filter((a) => !types.includes(a.type)).map((a) => ficheAutre(e, a))];
}

function etatDe(e: EntreesFiches, appareil: InputDevice): EtatAppareil {
  return appareil === e.actif ? "actif" : appareil.connecte ? "pret" : "eteint";
}

function ficheAutre(e: EntreesFiches, appareil: InputDevice): FicheAppareil {
  return {
    cle: appareil.id,
    type: appareil.type,
    nom: appareil.nom,
    etat: etatDe(e, appareil),
    conseil: null,
    toujours: { id: appareil.id, coche: e.choix === appareil.id },
    connexion: null,
    calibration: null,
    mapping: false,
  };
}

function ficheClavier(e: EntreesFiches): FicheAppareil {
  const clavier = e.appareils.find((a) => a.type === "clavier")!;
  return { ...ficheAutre(e, clavier), conseil: message("reglages.appareils.clavier"), mapping: true };
}

interface Platine {
  nom: Message;
  /** `null` : le navigateur ne sait pas la lire. */
  connexion: ConnexionAppareil | null;
  /** Quoi faire quand elle n'a jamais été configurée. */
  aConnecter: Message;
  /** Quoi faire quand elle ne répond pas. */
  eteinte: Message;
  /** Le joueur l'a déjà utilisée, même si la page ne l'a pas encore vue. */
  connue?: boolean;
}

function fichePlatine(e: EntreesFiches, type: TypeCalibrable, p: Platine): FicheAppareil {
  const appareil = e.appareils.find((a) => a.type === type);
  const decrite = calibrationDecrite(type, e.calibrations);
  // Une platine Xbox 360 est connue quand sa manette est déclarée : elle est alors dans le registre.
  const connue = appareil !== undefined || (type !== "xbox" && (e.choix === type || decrite !== null || p.connue === true));
  const etat: EtatAppareil =
    p.connexion === null ? "indisponible" : appareil ? etatDe(e, appareil) : connue ? "eteint" : "aConnecter";
  const id = appareil?.id ?? type;
  const configuree = etat !== "indisponible" && etat !== "aConnecter";
  const conseils: Record<EtatAppareil, Message | null> = {
    actif: decrite ? null : message("reglages.appareils.calibrer"),
    pret: message("reglages.appareils.pret"),
    eteint: p.eteinte,
    aConnecter: p.aConnecter,
    indisponible: NAVIGATEUR,
  };
  return {
    cle: type,
    type,
    nom: p.nom,
    etat,
    conseil: conseils[etat],
    // Un choix déjà fait se décoche toujours, même dans un navigateur qui ne lit pas la platine.
    toujours: configuree || e.choix === id ? { id, coche: e.choix === id } : null,
    connexion: p.connexion,
    calibration: configuree
      ? { id, etat: decrite ?? PAS_CALIBREE, faite: decrite !== null, possible: appareil?.connecte === true && appareil.calibration !== undefined }
      : null,
    mapping: false,
  };
}
