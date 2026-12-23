"""Chevrons d'un scratch (docs/art/notes.md, fiches N2 et N3) : le sens du coup de platine.

Les trois chevrons de la maquette « Cordes », couchés sur le Fil et pointés vers +Z (l'horizon) dans le
repère des fiches ; le highway les tourne d'un demi-tour pour un scratch vers le bas. La tête est claire
(M_Core), les deux autres la suivent, plus fins, à la couleur de la Lane (M_Edge). L'origine est sur la
tête : c'est elle qui passe la ligne de frappe à l'heure.
"""

import rro_bpy
from rro_bpy import CORE, EDGE

CATEGORY = "Highway"
NAME = "SM_NoteScratch"

DEMI_LARGEUR, POINTE, BRAS, PAS = 0.306, 0.364, -0.28, 0.42


def chevron(recul):
    """Ligne brisée (X, Z) d'un chevron, `recul` derrière la tête."""
    return [(-DEMI_LARGEUR, BRAS - recul), (0, POINTE - recul), (DEMI_LARGEUR, BRAS - recul)]


def build():
    m = rro_bpy.Maillage()
    rro_bpy.trait(m, chevron(0), CORE, 0.075)
    for i in (1, 2):
        rro_bpy.trait(m, chevron(i * PAS), EDGE, 0.045)
    m.finir(NAME)
