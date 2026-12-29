// Prototype jetable : la platine PS3 par WebHID (ADR 0018, amendement du 2026-12-29).
import { Cadence, hexa, lire, rapportLumiere, TAILLE_RAPPORT } from "./rapport.js";

const VENDEUR = 0x12ba;
const PRODUIT = 0x0140;
const DUREE_STABILITE_MS = 10 * 60_000;
const SILENCE_MS = 1_000;
const GESTES = [
  ["repos", "Repos", "Ne touche à rien pendant 10 secondes."],
  ["crossfader", "Crossfader", "Lentement, à fond à gauche, puis à fond à droite, puis au centre."],
  ["platine-horaire", "Plateau, sens horaire", "Exactement 5 tours, à vitesse régulière, sans appuyer sur les boutons."],
  ["platine-antihoraire", "Plateau, sens antihoraire", "Exactement 5 tours, à vitesse régulière, sans appuyer sur les boutons."],
  ["boutons", "Boutons", "Un par un : vert, rouge, bleu, Euphoria, start, select."],
  ["dial", "Molette d'effets", "Un tour complet dans un sens, puis un tour dans l'autre."],
];

const $ = (id) => document.getElementById(id);
const CLE = "ps3-webhid-verdict";
const verdict = { journal: [], gestes: {}, ...JSON.parse(localStorage.getItem(CLE) ?? "{}") };

let appareil = null;
let dernier = null; // { t, octets }
let muet = true;
let cadence = new Cadence();
let capture = null; // { nom, lignes, t0, cadence }
let stabilite = null; // { debut, cadence }

async function envoyer(nom, texte) {
  const r = await fetch(`/captures/${nom}`, { method: "POST", body: texte });
  if (!r.ok) {
    throw new Error(`${r.status} ${await r.text()}`);
  }
}

function sauver() {
  localStorage.setItem(CLE, JSON.stringify(verdict));
  return envoyer("verdict.json", `${JSON.stringify(verdict, null, 2)}\n`).catch((e) => {
    $("connexion").textContent = `Verdict non écrit : ${e.message}`;
  });
}

function noter(texte) {
  verdict.journal.push(`${new Date().toISOString()} ${texte}`);
  $("journal").textContent = verdict.journal.join("\n");
  void sauver();
}

const id4 = (n) => n.toString(16).toUpperCase().padStart(4, "0");

function surRapport(e) {
  const octets = new Uint8Array(e.data.buffer, e.data.byteOffset, e.data.byteLength);
  const t = e.timeStamp;
  if (muet) {
    muet = false;
    noter(`données reçues (${octets.length} octets, identifiant ${e.reportId})`);
  }
  dernier = { t, octets };
  cadence.ajouter(t);
  stabilite?.cadence.ajouter(t);
  if (capture) {
    capture.t0 ??= t;
    capture.cadence.ajouter(t);
    capture.lignes.push(JSON.stringify({ t_us: Math.round((t - capture.t0) * 1000), data: hexa(octets) }));
  }
}

async function ouvrir(a, comment) {
  const debut = performance.now();
  try {
    if (!a.opened) {
      await a.open();
    }
  } catch (e) {
    noter(`ouverture refusée (${comment}) : ${e.message}`);
    $("connexion").textContent = `Ouverture refusée : ${e.message}`;
    return;
  }
  appareil?.removeEventListener("inputreport", surRapport);
  appareil = a;
  muet = true;
  cadence = new Cadence();
  a.addEventListener("inputreport", surRapport);
  verdict.appareil = {
    id: `${id4(a.vendorId)}:${id4(a.productId)}`,
    nom: a.productName,
    navigateur: navigator.userAgent,
    collections: a.collections,
  };
  $("connexion").textContent = `Ouverte : ${a.productName} (${verdict.appareil.id}).`;
  noter(`ouverte (${comment}) en ${Math.round(performance.now() - debut)} ms`);
}

async function choisir(filters) {
  try {
    const [a] = await navigator.hid.requestDevice({ filters });
    if (a) {
      await ouvrir(a, "sélecteur");
    }
  } catch (e) {
    noter(`sélecteur : ${e.message}`);
  }
}

async function lumiere(allumee) {
  if (!appareil) {
    $("lumiere").textContent = "Aucune platine.";
    return;
  }
  try {
    await appareil.sendReport(0, rapportLumiere(allumee));
    $("lumiere").textContent = allumee ? "Ordre d'allumage envoyé." : "Ordre d'extinction envoyé.";
  } catch (e) {
    $("lumiere").textContent = `Refusé : ${e.message}`;
    noter(`lumière refusée : ${e.message}`);
  }
}

const decrire = (r) =>
  `${r.rapports} rapports, ${r.hz} Hz, écart-type ${r.ecartTypeMs} ms, plus long trou ${r.trouMaxMs} ms, ${r.trous} trou(s) > 100 ms`;

function construireGestes() {
  for (const [nom, titre, consigne] of GESTES) {
    const li = document.createElement("li");
    const bouton = document.createElement("button");
    const etat = document.createElement("span");
    etat.className = "etat";
    etat.role = "status";
    bouton.textContent = "Démarrer";
    bouton.dataset.geste = nom;
    if (verdict.gestes[nom]) {
      etat.textContent = `✓ ${decrire(verdict.gestes[nom])}`;
    }
    bouton.onclick = async () => {
      if (capture?.nom === nom) {
        const c = capture;
        capture = null;
        bouton.textContent = "Refaire";
        if (c.lignes.length === 0) {
          etat.textContent = "Aucun rapport reçu : la platine est-elle allumée ?";
          return;
        }
        try {
          await envoyer(`${nom}.jsonl`, `${c.lignes.join("\n")}\n`);
          verdict.gestes[nom] = c.cadence.resume();
          etat.textContent = `✓ ${decrire(verdict.gestes[nom])}`;
          await sauver();
        } catch (e) {
          etat.textContent = `Non enregistré : ${e.message}`;
        }
      } else if (capture) {
        etat.textContent = "Arrête d'abord la capture en cours.";
      } else {
        capture = { nom, lignes: [], t0: null, cadence: new Cadence() };
        bouton.textContent = "Arrêter";
        etat.textContent = "Enregistrement…";
      }
    };
    li.append(`${titre} : ${consigne} `, document.createElement("br"), bouton, etat);
    $("gestes").append(li);
  }
}

function finirStabilite(complete) {
  const s = stabilite;
  stabilite = null;
  s.cadence.finir(performance.now());
  verdict.stabilite = { complete, dureeS: Math.round((performance.now() - s.debut) / 1000), ...s.cadence.resume() };
  $("stabilite").textContent = "Refaire";
  $("etat-stabilite").textContent = `${complete ? "Terminé" : "Interrompu"} : ${decrire(verdict.stabilite)}`;
  noter(`stabilité ${complete ? "terminée" : "interrompue"} : ${decrire(verdict.stabilite)}`);
}

const bits = (n, noms) => noms.filter((_, i) => n & (1 << i)).join(", ") || "–";
const VRB = ["vert", "rouge", "bleu"];

function afficher() {
  const maintenant = performance.now();
  if (dernier) {
    const e = lire(dernier.octets);
    $("brut").textContent = hexa(dernier.octets);
    const lignes = e
      ? [
          ["Plateau gauche / droit", `${e.plateauGauche} / ${e.plateauDroit}`],
          ["Boutons du plateau gauche", bits(e.boutonsGauche, VRB)],
          ["Boutons du plateau droit", bits(e.boutonsDroite, VRB)],
          ["Boutons", bits(e.boutons, ["carré", "croix", "rond", "Euphoria"])],
          ["Select, start, PS", bits(e.systeme, ["select", "start", "?", "?", "PS"])],
          ["Crossfader (0 à 1023)", e.crossfader],
          ["Molette (0 à 1023)", e.molette],
          ["Cadence", `${cadence.resume().hz} Hz`],
        ]
      : [["Rapport inattendu", `${dernier.octets.length} octets au lieu de ${TAILLE_RAPPORT}`]];
    $("valeurs").replaceChildren(
      ...lignes.map(([nom, valeur]) => {
        const tr = document.createElement("tr");
        const th = document.createElement("th");
        const td = document.createElement("td");
        th.textContent = nom;
        td.textContent = valeur;
        tr.append(th, td);
        return tr;
      }),
    );
    if (!muet && maintenant - dernier.t > SILENCE_MS) {
      muet = true;
      noter("silence de plus d'une seconde");
    }
  }
  if (stabilite) {
    const reste = DUREE_STABILITE_MS - (maintenant - stabilite.debut);
    if (reste <= 0) {
      finirStabilite(true);
    } else {
      $("etat-stabilite").textContent = `Encore ${Math.ceil(reste / 1000)} s. ${decrire(stabilite.cadence.resume())}`;
    }
  }
}

construireGestes();
$("journal").textContent = verdict.journal.join("\n");
$("vue").checked = verdict.lumiereVue ?? false;
if (verdict.stabilite) {
  $("etat-stabilite").textContent = `Dernier essai : ${decrire(verdict.stabilite)}`;
}

if (!navigator.hid) {
  $("connexion").textContent = "Ce navigateur n'a pas WebHID : ouvre cette page dans Chrome ou Edge.";
  $("choisir").disabled = $("tout").disabled = true;
} else {
  const estLaPlatine = (a) => a.vendorId === VENDEUR && a.productId === PRODUIT;
  // Aussi celle d'un autre identifiant, si le joueur l'a choisie par « tout afficher ».
  const connue = (a) => estLaPlatine(a) || `${id4(a.vendorId)}:${id4(a.productId)}` === verdict.appareil?.id;
  $("choisir").onclick = () => choisir([{ vendorId: VENDEUR, productId: PRODUIT }]);
  $("tout").onclick = () => choisir([]);
  navigator.hid.addEventListener("connect", (e) => {
    noter(`connect : ${e.device.productName}`);
    if (connue(e.device)) {
      void ouvrir(e.device, "événement connect");
    }
  });
  navigator.hid.addEventListener("disconnect", (e) => {
    noter(`disconnect : ${e.device.productName}`);
    if (e.device === appareil) {
      appareil = null;
      muet = true;
      $("connexion").textContent = "Débranchée.";
    }
  });
  const a = (await navigator.hid.getDevices()).find(connue);
  if (a) {
    await ouvrir(a, "au chargement, sans sélecteur");
  }
}

$("allumer").onclick = () => lumiere(true);
$("eteindre").onclick = () => lumiere(false);
$("vue").onchange = () => {
  verdict.lumiereVue = $("vue").checked;
  void sauver();
};
$("stabilite").onclick = () => {
  if (stabilite) {
    finirStabilite(false);
  } else if (!appareil || muet) {
    $("etat-stabilite").textContent = "La platine n'envoie rien.";
  } else {
    stabilite = { debut: performance.now(), cadence: new Cadence() };
    $("stabilite").textContent = "Interrompre";
  }
};
$("effacer").onclick = () => {
  verdict.journal = [];
  noter("journal effacé");
};
setInterval(afficher, 100);
