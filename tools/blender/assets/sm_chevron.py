"""Chevrons d'un crossfade (docs/art/notes.md, fiche N5) : dans quel sens tirer le Crossfader.

Le double chevron de la maquette « Cordes », couché sur le Fil qui bouge, pointé vers −X dans le repère
des fiches ; le highway le tourne d'un demi-tour pour pointer vers Blue. Tout en M_Edge. Pivot au centre.
"""

import rro_bpy
from rro_bpy import EDGE

CATEGORY = "Highway"
NAME = "SM_Chevron"

# Demi-écart entre les deux chevrons, demi-largeur en X et demi-longueur en Z d'un chevron.
ECART, DEMI_X, DEMI_Z = 0.13, 0.11, 0.36


def chevron(x):
    """Ligne brisée (X, Z) d'un chevron centré en `x`, sa pointe vers −X."""
    return [(x + DEMI_X, -DEMI_Z), (x - DEMI_X, 0), (x + DEMI_X, DEMI_Z)]


def build():
    m = rro_bpy.Maillage()
    for x in (-ECART, ECART):
        rro_bpy.trait(m, chevron(x), EDGE, 0.06)
    m.finir(NAME)
