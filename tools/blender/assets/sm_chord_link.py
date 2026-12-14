"""Liaison d'un accord (docs/art/notes.md, fiche N1, #227) : relie les palets d'un même instant.

Une barre unité de 1 m en X, centrée, que HighwayView étire d'un palet à l'autre. Section de
0,04 (Y) × 0,08 (Z) : les chanfreins des deux arêtes longues du dessus en M_Edge (jeton Accent),
le reste en M_Body.
"""

import rro_bpy
from rro_bpy import BODY, EDGE

CATEGORY = "Highway"
NAME = "SM_ChordLink"

HAUTEUR, PROFONDEUR, CHANFREIN = 0.04, 0.08, 0.015


def build():
    m = rro_bpy.Maillage()
    profil = rro_bpy.profil_chanfreine(PROFONDEUR, HAUTEUR, CHANFREIN)
    # Profil (Z, Y), extrudé en X.
    rro_bpy.ruban(m, profil, [BODY, BODY, EDGE, BODY, EDGE, BODY], lambda u, v, w: (w, v, u), 1.0)
    m.finir(NAME)
