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
  ["eteinte", "Platine éteinte", "Éteins la platine, dongle branché, puis enregistre 5 secondes."],
];

const $ = (id) => document.getElementById(id);
const CLE = "ps3-webhid-verdict";
const verdict = { journal: [], gestes: {}, vus: [], lumieres: {}, reconnexion: {}, ...JSON.parse(localStorage.getItem(CLE) ?? "{}") };

let appareil = null;
let dernier = null; // { t, octets }
let muet = true;
let cadence = new Cadence();
let capture = null; // { nom, lignes, t0, cadence }
let debranche = false; // le bouton vert termine l'essai
let neutreDepuis = null; // Crossfader et molette à 512 exactement
let eteinte = false;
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
  suivreBoutons(lire(octets));
  suivreExtinction(lire(octets), t);
  cadence.ajouter(t);
  stabilite?.cadence.ajouter(t);
  if (capture) {
    capture.t0 ??= t;
    capture.cadence.ajouter(t);
    capture.lignes.push(JSON.stringify({ t_us: Math.round((t - capture.t0) * 1000), data: hexa(octets) }));
  }
}

const BOUTONS = ["vert", "rouge", "bleu", "Euphoria", "start", "select"];

function suivreBoutons(e) {
  if (!e) {
    return;
  }
  const plateau = e.boutonsGauche | e.boutonsDroite;
  const appuyes = [plateau & 1, plateau & 2, plateau & 4, e.boutons & 8, e.systeme & 2, e.systeme & 1];
  for (let i = 0; i < BOUTONS.length; i++) {
    if (appuyes[i] && !verdict.vus.includes(BOUTONS[i])) {
      verdict.vus.push(BOUTONS[i]);
      noter(`bouton vu : ${BOUTONS[i]}`);
      afficherFaits();
    }
  }
  if (debranche && appuyes[0]) {
    debranche = false;
    valider("debranchement");
  }
}

const DUREE_NEUTRE_MS = 500;

/** Une platine éteinte laisse le dongle envoyer 512 exactement (hypothèse à vérifier). */
function suivreExtinction(e, t) {
  if (e?.crossfader === 512 && e.molette === 512) {
    neutreDepuis ??= t;
    if (!eteinte && t - neutreDepuis >= DUREE_NEUTRE_MS) {
      eteinte = true;
      noter("platine éteinte détectée (état neutre)");
      afficherFaits();
    }
    return;
  }
  neutreDepuis = null;
  if (eteinte) {
    eteinte = false;
    noter("platine rallumée détectée");
    valider("extinctionVue");
  }
}

function valider(essai) {
  verdict.reconnexion[essai] = true;
  noter(`reconnexion validée : ${essai}`);
  afficherFaits();
}

function afficherFaits() {
  $("vus").textContent = BOUTONS.map((b) => `${verdict.vus.includes(b) ? "✓" : "✗"} ${b}`).join("  ");
  for (const essai of ["rechargement", "extinctionVue", "debranchement"]) {
    $(`fait-${essai}`).textContent = verdict.reconnexion[essai] ? "✓" : "✗";
  }
  $("etat-platine").textContent = eteinte ? "éteinte" : "allumée, ou absente";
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

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const sortie = (octets) => appareil.sendReport(0, octets);
const LUMIERES = [
  ["sortie", "Rapport de sortie, une fois", () => sortie(rapportLumiere(true)), () => sortie(rapportLumiere(false))],
  [
    "repete",
    "Rapport de sortie, répété pendant 5 secondes",
    async () => {
      for (let i = 0; i < 20; i++) {
        await sortie(rapportLumiere(true));
        await pause(250);
      }
    },
    () => sortie(rapportLumiere(false)),
  ],
  [
    "joueur",
    "Voyant du joueur 1, puis rapport de sortie",
    async () => {
      // PlasticBand, Docs/Base Reports/PS3.md : type 0x01, longueur 8, joueur 1.
      await sortie(new Uint8Array([0x01, 0x08, 0x01, 0, 0, 0, 0, 0]));
      await pause(200);
      await sortie(rapportLumiere(true));
    },
    () => sortie(rapportLumiere(false)),
  ],
  [
    "feature",
    "Rapport feature (transfert de contrôle)",
    () => appareil.sendFeatureReport(0, rapportLumiere(true)),
    () => appareil.sendFeatureReport(0, rapportLumiere(false)),
  ],
];

function construireLumieres() {
  for (const [nom, titre, allumer, eteindre] of LUMIERES) {
    const li = document.createElement("li");
    const etat = document.createElement("span");
    etat.className = "etat";
    etat.role = "status";
    etat.textContent = verdict.lumieres[nom] ?? "";
    const bouton = (texte, action) => {
      const b = document.createElement("button");
      b.textContent = texte;
      b.dataset.lumiere = `${nom}-${texte}`;
      b.onclick = async () => {
        if (!appareil) {
          etat.textContent = "Aucune platine.";
          return;
        }
        try {
          etat.textContent = (await action()) ?? "Ordre envoyé.";
        } catch (e) {
          etat.textContent = `Refusé : ${e.message}`;
          noter(`lumière ${nom} refusée : ${e.message}`);
        }
      };
      return b;
    };
    const repondre = (reponse) => () => {
      verdict.lumieres[nom] = reponse;
      noter(`lumière ${nom} : ${reponse}`);
      return reponse;
    };
    li.append(
      `${titre} `,
      document.createElement("br"),
      bouton("Essayer", async () => {
        noter(`lumière ${nom} : essai`);
        await allumer();
      }),
      " ",
      bouton("Éteindre", eteindre),
      " ",
      bouton("Je l'ai vue", repondre("vue")),
      " ",
      bouton("Rien vu", repondre("rien vu")),
      etat,
    );
    $("essais-lumiere").append(li);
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
construireLumieres();
afficherFaits();
$("journal").textContent = verdict.journal.join("\n");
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
      debranche = true;
      $("connexion").textContent = "Débranchée.";
    }
  });
  const a = (await navigator.hid.getDevices()).find(connue);
  if (a) {
    await ouvrir(a, "au chargement, sans sélecteur");
    if (appareil) {
      valider("rechargement");
    }
  }
}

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
