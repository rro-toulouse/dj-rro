"""Segment de la traînée en zigzag d'un scratch tenu (docs/art/notes.md, fiche N4).

Un trait unité de 1 m en Z, centré, que le highway pose et oriente le long du zigzag
(note-glyph.ts). Section de 0,06 × 0,04 m, toute en M_Edge. Un nœud SM_TailJoint ferme chaque pointe.
"""

import rro_bpy
from rro_bpy import EDGE

CATEGORY = "Highway"
NAME = "SM_TailZigzag"

LARGEUR, HAUTEUR = 0.06, 0.04


def build():
    l, h = LARGEUR / 2, HAUTEUR / 2
    m = rro_bpy.Maillage()
    rro_bpy.ruban(m, [(-l, -h), (l, -h), (l, h), (-l, h)], [EDGE] * 4, rro_bpy.vers_l_horizon, 1.0, bouts=EDGE)
    m.finir(NAME)
