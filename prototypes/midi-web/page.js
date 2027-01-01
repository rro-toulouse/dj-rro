// Prototype jetable : les contrôleurs MIDI par Web MIDI (ADR 0018, amendement du 2027-01-01).
import { GESTES } from "./gestes.js";
import { Controles, dossier, Flux, hexa, systeme, tempsReel } from "./messages.js";

const DUREE_STABILITE_MS = 10 * 60_000;
const SITUATIONS = [
  ["avec-pilote", "Pilote Pioneer installé, rekordbox fermé"],
  ["sans-pilote", "Sans le pilote Pioneer (sur un ordinateur où il n'a jamais été installé, par exemple)"],
  ["rekordbox-avant", "rekordbox ouvert avant cette page"],
  ["rekordbox-apres", "rekordbox ouvert après cette page"],
];

const $ = (id) => document.getElementById(id);
const SYSTEME = systeme(navigator.userAgent);
const CLE_PORT = "midi-web-port";
const vide = () => ({ journal: [], gestes: {}, reconnexion: {}, situations: {} });

let acces = null;
let port = null; // le MIDIInput ouvert
let cle = `${SYSTEME}-sans-nom`; // le dossier des captures, et la clé du verdict gardé
let verdict = lireVerdict();
let controles = new Controles();
let recus = 0; // messages reçus depuis le chargement de la page
let capture = null; // { nom, lignes, t0, flux, controles }
let stabilite = null; // { debut, flux }
let debranche = null; // le nom du contrôleur débranché, tant qu'il n'est pas revenu
let refus = null; // le message du dernier refus d'ouverture
let attendu = null; // l'essai de reconnexion que le prochain message valide

function lireVerdict() {
  try {
    return { ...vide(), ...JSON.parse(localStorage.getItem(`midi-web-verdict:${cle}`) ?? "{}") };
  } catch {
    return vide();
  }
}

async function envoyer(nom, texte) {
  const r = await fetch(`/captures/${cle}/${nom}`, { method: "POST", body: texte });
  if (!r.ok) {
    throw new Error(`${r.status} ${await r.text()}`);
  }
}

function sauver() {
  localStorage.setItem(`midi-web-verdict:${cle}`, JSON.stringify(verdict));
  return envoyer("verdict.json", `${JSON.stringify(verdict, null, 2)}\n`).catch((e) => {
    $("connexion").textContent = `Verdict non écrit : ${e.message}`;
  });
}

function noter(texte) {
  verdict.journal.push(`${new Date().toISOString()} ${texte}`);
  $("journal").textContent = verdict.journal.join("\n");
  void sauver();
}

function surMessage(e) {
  const recu = performance.now();
  if (tempsReel(e.data)) {
    return;
  }
  const t = e.timeStamp;
  recus++;
  controles.ajouter(e.data);
  stabilite?.flux.ajouter(t, recu);
  if (capture) {
    capture.controles.ajouter(e.data);
    capture.flux.ajouter(t, recu);
    capture.lignes.push(JSON.stringify({ t_us: Math.max(0, Math.round((t - capture.t0) * 1000)), data: hexa(e.data) }));
  }
  if (attendu) {
    verdict.reconnexion[attendu] = true;
    noter(`reconnexion validée : ${attendu}`);
    attendu = null;
    afficherFaits();
  }
}

const fiche = (p) => ({ nom: p.name, fabricant: p.manufacturer, version: p.version, id: p.id, etat: p.state });

/** Ouvre `p` ; `essai` : ce que son premier message prouvera. */
async function ouvrir(p, comment, essai = null) {
  if (capture || stabilite) {
    if (port && p.name !== port.name) {
      $("connexion").textContent = "Arrête d'abord la capture ou l'essai en cours.";
      return;
    }
  }
  const nouveau = dossier(SYSTEME, p.name ?? "");
  if (nouveau !== cle) {
    cle = nouveau;
    verdict = lireVerdict();
    afficherVerdict();
  }
  if (port && port !== p) {
    port.onmidimessage = null;
  }
  try {
    await p.open();
  } catch (e) {
    port = null;
    $("connexion").textContent = `Ouverture refusée : ${e.message}. Un autre logiciel utilise peut-être ce contrôleur.`;
    refus = e.message;
    noter(`ouverture refusée (${comment}) : ${e.name} ${e.message}`);
    return;
  }
  port = p;
  port.onmidimessage = surMessage;
  attendu = essai;
  refus = null;
  localStorage.setItem(CLE_PORT, p.name ?? "");
  verdict.appareil = { ...fiche(p), navigateur: navigator.userAgent };
  $("connexion").textContent = `Ouvert : ${p.name}. Captures dans engine/tests/hardware/midi/${cle}/.`;
  noter(`ouvert (${comment}) : ${p.name}`);
  afficherPorts();
}

function afficherPorts() {
  const ports = [...acces.inputs.values()].filter((p) => p.state === "connected");
  $("acces").textContent = ports.length
    ? `Accès accordé : ${ports.length} entrée(s) MIDI.`
    : "Accès accordé, mais aucun contrôleur MIDI trouvé. Vérifie le câble et l'alimentation. Certains contrôleurs demandent le pilote du fabricant : installe-le, puis rebranche.";
  $("ports").replaceChildren(
    ...ports.map((p) => {
      const li = document.createElement("li");
      const b = document.createElement("button");
      b.textContent = p === port ? `${p.name} (ouvert)` : p.name;
      b.onclick = () => ouvrir(p, "choisi");
      li.append(b, ` ${p.manufacturer || "fabricant inconnu"}`);
      return li;
    }),
  );
}

function surEtat(e) {
  const p = e.port;
  if (p.type !== "input") {
    return;
  }
  if (p.state === "disconnected" && p === port) {
    port.onmidimessage = null;
    port = null;
    debranche = p.name;
    $("connexion").textContent = "Débranché.";
    noter(`débranché : ${p.name}`);
  } else if (p.state === "connected" && p.name === debranche) {
    // Ouvrir un port envoie aussi cet événement : seul un vrai débranchement compte.
    debranche = null;
    void ouvrir(p, "rebranché", "debranchement");
  }
  afficherPorts();
}

async function demander(comment) {
  try {
    acces = await navigator.requestMIDIAccess();
  } catch (e) {
    $("acces").textContent = `Accès refusé : ${e.message}`;
    noter(`accès refusé (${comment}) : ${e.name} ${e.message}`);
    return;
  }
  acces.onstatechange = surEtat;
  afficherPorts();
  const connu = [...acces.inputs.values()].find(
    (p) => p.state === "connected" && p.name === localStorage.getItem(CLE_PORT),
  );
  if (connu) {
    await ouvrir(connu, comment, comment === "au chargement" ? "rechargement" : null);
  }
}

const decrire = (r) =>
  `${r.messages} messages, ${r.actifS} s de mouvement, retard maximal ${r.retardMaxMs} ms, ${r.trous} pause(s) > 100 ms, ${r.rafales} gel(s) probable(s)`;
const decrireGeste = (g) => `✓ ${g.flux.messages} messages : ${Object.keys(g.controles).join(" ; ") || "aucun contrôle"}`;

function afficherFaits() {
  for (const essai of ["rechargement", "debranchement"]) {
    $(`fait-${essai}`).textContent = verdict.reconnexion[essai] ? "✓" : "✗";
  }
}

function construire(liste, nom, titre, texteBouton) {
  const li = document.createElement("li");
  const bouton = document.createElement("button");
  const etat = document.createElement("span");
  etat.className = "etat";
  etat.role = "status";
  bouton.textContent = texteBouton;
  bouton.dataset.nom = nom;
  li.append(titre, document.createElement("br"), bouton, etat);
  $(liste).append(li);
  return { bouton, etat };
}

const lignesGestes = new Map();
const lignesSituations = new Map();

for (const [nom, titre, consigne] of GESTES) {
  const { bouton, etat } = construire("gestes", nom, `${titre} : ${consigne}`, "Démarrer");
  lignesGestes.set(nom, etat);
  bouton.onclick = async () => {
    if (capture?.nom === nom) {
      const c = capture;
      capture = null;
      bouton.textContent = "Refaire";
      if (c.lignes.length === 0 && nom !== "repos") {
        etat.textContent = "Aucun message reçu : rien n'est enregistré.";
        return;
      }
      try {
        await envoyer(`${nom}.jsonl`, c.lignes.map((l) => `${l}\n`).join(""));
        verdict.gestes[nom] = { flux: c.flux.resume(), controles: c.controles.resume() };
        etat.textContent = decrireGeste(verdict.gestes[nom]);
        await sauver();
      } catch (e) {
        etat.textContent = `Non enregistré : ${e.message}`;
      }
    } else if (capture) {
      etat.textContent = "Arrête d'abord la capture en cours.";
    } else if (!port) {
      etat.textContent = "Choisis d'abord un contrôleur.";
    } else {
      capture = { nom, lignes: [], t0: performance.now(), flux: new Flux(), controles: new Controles() };
      bouton.textContent = "Arrêter";
      etat.textContent = "Enregistrement…";
    }
  };
}

const decrireSituation = (s) =>
  `✓ Noté : ${s.ports.length ? s.ports.map((p) => p.nom).join(", ") : "aucun port"} ; ${s.recus} message(s) reçu(s)${s.refus ? ` ; ouverture refusée : ${s.refus}` : ""}`;

for (const [nom, titre] of SITUATIONS) {
  const { bouton, etat } = construire("situations", nom, titre, "Noter");
  lignesSituations.set(nom, etat);
  bouton.onclick = () => {
    if (!acces) {
      etat.textContent = "Autorise d'abord l'accès MIDI.";
      return;
    }
    const ports = [...acces.inputs.values()].filter((p) => p.state === "connected").map(fiche);
    verdict.situations[nom] = { ports, recus, refus };
    etat.textContent = decrireSituation(verdict.situations[nom]);
    noter(`situation ${nom} : ${ports.length} port(s), ${recus} message(s)`);
  };
}

function afficherVerdict() {
  for (const [nom, etat] of lignesGestes) {
    etat.textContent = verdict.gestes[nom] ? decrireGeste(verdict.gestes[nom]) : "";
  }
  for (const [nom, etat] of lignesSituations) {
    etat.textContent = verdict.situations[nom] ? decrireSituation(verdict.situations[nom]) : "";
  }
  $("etat-stabilite").textContent = verdict.stabilite ? `Dernier essai : ${decrire(verdict.stabilite)}` : "";
  $("journal").textContent = verdict.journal.join("\n");
  afficherFaits();
}

function finirStabilite(complete) {
  const s = stabilite;
  stabilite = null;
  verdict.stabilite = { complete, dureeS: Math.round((performance.now() - s.debut) / 1000), ...s.flux.resume() };
  $("stabilite").textContent = "Refaire";
  $("etat-stabilite").textContent = `${complete ? "Terminé" : "Interrompu"} : ${decrire(verdict.stabilite)}`;
  noter(`stabilité ${complete ? "terminée" : "interrompue"} : ${decrire(verdict.stabilite)}`);
}

function afficher() {
  $("valeurs").replaceChildren(
    ...controles.liste().slice(0, 12).map((c) => {
      const tr = document.createElement("tr");
      for (const v of [c.cle, c.derniere, c.min, c.max, c.messages]) {
        const td = document.createElement("td");
        td.textContent = v;
        tr.append(td);
      }
      return tr;
    }),
  );
  if (stabilite) {
    const reste = DUREE_STABILITE_MS - (performance.now() - stabilite.debut);
    if (reste <= 0) {
      finirStabilite(true);
    } else {
      $("etat-stabilite").textContent = `Encore ${Math.ceil(reste / 1000)} s. ${decrire(stabilite.flux.resume())}`;
    }
  }
}

$("stabilite").onclick = () => {
  if (stabilite) {
    finirStabilite(false);
  } else if (!port) {
    $("etat-stabilite").textContent = "Choisis d'abord un contrôleur.";
  } else {
    stabilite = { debut: performance.now(), flux: new Flux() };
    $("stabilite").textContent = "Interrompre";
  }
};
$("vider").onclick = () => {
  controles = new Controles();
};
$("effacer").onclick = () => {
  verdict.journal = [];
  noter("journal effacé");
};
$("autoriser").onclick = () => demander("bouton");

afficherVerdict();
setInterval(afficher, 100);

if (!navigator.requestMIDIAccess) {
  $("acces").textContent = "Ce navigateur n'a pas Web MIDI : ouvre cette page dans Chrome.";
  $("autoriser").disabled = true;
} else {
  // Sans clic seulement si l'accès est déjà accordé.
  const permission = await navigator.permissions.query({ name: "midi" }).catch(() => null);
  if (permission?.state === "granted") {
    await demander("au chargement");
  }
}
