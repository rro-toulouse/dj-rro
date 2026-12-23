"""Liaison d'un accord (docs/art/notes.md, fiche N1, #227) : relie les palets d'un même instant.

Une barre unité de 1 m en X, centrée, que HighwayView étire d'un palet à l'autre. Section de
0,04 (Y) × 0,08 (Z), toute en M_Edge (jeton Accent) : plus fine, elle se perdrait au loin.
"""

import rro_bpy
from rro_bpy import EDGE

CATEGORY = "Highway"
NAME = "SM_ChordLink"

HAUTEUR, PROFONDEUR = 0.04, 0.08


def build():
    m = rro_bpy.Maillage()
    p, h = PROFONDEUR / 2, HAUTEUR / 2
    profil = [(-p, -h), (p, -h), (p, h), (-p, h)]
    # Profil (Z, Y), extrudé en X.
    rro_bpy.ruban(m, profil, [EDGE] * 4, lambda u, v, w: (w, v, u), 1.0, bouts=EDGE)
    m.finir(NAME)
