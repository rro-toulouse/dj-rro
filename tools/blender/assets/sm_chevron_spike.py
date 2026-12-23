"""Chevron d'un spike (docs/art/notes.md, fiche N14) : un aller-retour du Crossfader.

Un chevron de SM_Chevron (pointe vers −X), et à la place du second, un crochet de retour : une branche
qui part vers l'arrière (+X), repliée à 135°. Couché, tout en M_Edge.
"""

import math

import rro_bpy
import sm_chevron
from rro_bpy import EDGE

CATEGORY = "Highway"
NAME = "SM_ChevronSpike"

DEPART, BRANCHE, REPLI = -0.10, 0.36, 0.26
ANGLE = math.radians(135)


def crochet():
    """Ligne brisée du crochet, en (X, Z) du repère des fiches."""
    b = (DEPART + BRANCHE, 0.0)
    return [(DEPART, 0.0), b, (b[0] + REPLI * math.cos(ANGLE), REPLI * math.sin(ANGLE))]


def build():
    m = rro_bpy.Maillage()
    rro_bpy.trait(m, sm_chevron.chevron(-sm_chevron.ECART), EDGE, 0.06)
    rro_bpy.trait(m, crochet(), EDGE, 0.06)
    m.finir(NAME)
