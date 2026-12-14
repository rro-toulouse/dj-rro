"""Segment de la traînée en zigzag d'un scratch tenu (docs/art/notes.md, fiche N4, #227).

Un ruban unité de 1 m en Z, centré, que HighwayView pose et oriente le long du zigzag
(NoteGlyph.Zigzag). Section de 0,10 × 0,03 m : dessus en M_Fill, chanfreins des arêtes longues en
M_Edge. Un nœud SM_TailJoint masque chaque pointe.
"""

import rro_bpy
from rro_bpy import BODY, EDGE, FILL

CATEGORY = "Highway"
NAME = "SM_TailZigzag"

LARGEUR, HAUTEUR, CHANFREIN = 0.10, 0.03, 0.015


def build():
    m = rro_bpy.Maillage()
    profil = rro_bpy.profil_chanfreine(LARGEUR, HAUTEUR, CHANFREIN)
    rro_bpy.ruban(m, profil, [BODY, BODY, EDGE, FILL, EDGE, BODY], rro_bpy.vers_l_horizon, 1.0)
    m.finir(NAME)
