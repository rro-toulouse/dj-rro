"""Losange d'un scratch toutes directions (docs/art/notes.md, fiche N4) : scratcher dans les deux sens.

Deux chevrons dos à dos, l'un vers +Z et l'autre vers −Z, qui ferment presque un losange de
0,61 × 1,34 m, couché sur le Fil, tout en M_Core comme la tête d'un scratch. Pivot au centre.
"""

import rro_bpy
from rro_bpy import CORE

CATEGORY = "Highway"
NAME = "SM_ChevronDouble"

DEMI_LARGEUR, POINTE, BRAS = 0.306, 0.62, 0.045


def build():
    m = rro_bpy.Maillage()
    for sens in (1, -1):
        rro_bpy.trait(m, [(-DEMI_LARGEUR, sens * BRAS), (0, sens * POINTE), (DEMI_LARGEUR, sens * BRAS)], CORE, 0.075)
    m.finir(NAME)
