// Les captures demandées : nom du fichier, titre, consigne. Chaque contrôleur n'a pas tout.
const TOURS = "Exactement 5 tours, à vitesse régulière.";
export const GESTES = [
  ["repos", "Repos", "Ne touche à rien pendant 10 secondes."],
  ["pads", "Quatre pads", "Ceux que tu prendrais pour vert, rouge, bleu et Euphoria, dans cet ordre. Tiens chacun 1 seconde."],
  ["boutons", "Autres boutons", "Play, Cue, Sync, à gauche puis à droite. Sur l'APC : les boutons autour des pads."],
  ["pads-shift", "Les mêmes pads avec SHIFT", "Tiens SHIFT et rejoue les quatre pads. Puis change de mode de pads, et rejoue-les sans SHIFT."],
  ["crossfader", "Crossfader", "Lentement : à fond à gauche, à fond à droite, puis au centre. Sur l'APC : une molette, d'un bout à l'autre."],
  ["jog-gauche-horaire", "Jog gauche, dessus, sens horaire", `Main posée sur le dessus. ${TOURS}`],
  ["jog-gauche-antihoraire", "Jog gauche, dessus, sens antihoraire", `Main posée sur le dessus. ${TOURS}`],
  ["jog-gauche-tranche", "Jog gauche, tranche, sens horaire", `Par le bord, sans toucher le dessus. ${TOURS}`],
  ["jog-droit-horaire", "Jog droit, dessus, sens horaire", `Main posée sur le dessus. ${TOURS}`],
  ["jog-rewind", "Rewind", "Trois grands coups rapides en arrière sur le dessus du jog, comme pour un Rewind."],
  ["molette", "Molette de filtre", "D'un bout à l'autre, puis retour au centre."],
  ["touches", "Touches de piano", "Les cinq premières touches, une par une. Seulement sur l'APC."],
];
