"""Segment du fil des Stems (docs/art/notes.md, fiches N5, N9 et N14, #228).

Un ruban unité de 1 m en Z, centré, que HighwayView étire et oriente en droites, en marches carrées
et en pointes de spike (HighwayLayout.Wire), ou pose en pointillés. Section de 0,07 × 0,03 m : le
dessus et les chanfreins de ses deux arêtes en M_Edge, le dessous et les flancs en M_Body.
"""

import rro_bpy
from rro_bpy import BODY, EDGE

CATEGORY = "Highway"
NAME = "SM_WireSegment"

LARGEUR, HAUTEUR, CHANFREIN = 0.07, 0.03, 0.015


def build():
    m = rro_bpy.Maillage()
    profil = rro_bpy.profil_chanfreine(LARGEUR, HAUTEUR, CHANFREIN)
    rro_bpy.ruban(m, profil, [BODY, BODY, EDGE, EDGE, EDGE, BODY], rro_bpy.vers_l_horizon, 1.0)
    m.finir(NAME)
