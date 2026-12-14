"""Rail d'une phrase Euphoria (docs/art/notes.md, fiche N7, #231) : où la phrase dure.

Un rail unité de 1 m en Z, centré, que HighwayView étire sur toute la phrase et pose sur chaque bord
du highway (X = ±1,7, hors des fils écartés). Section de 0,05 (X) × 0,08 (Y), arêtes du dessus
chanfreinées de 0,01 m, tout en M_Edge.
"""

import rro_bpy
from rro_bpy import EDGE

CATEGORY = "Highway"
NAME = "SM_EuphoriaRail"

LARGEUR, HAUTEUR, CHANFREIN = 0.05, 0.08, 0.01


def build():
    m = rro_bpy.Maillage()
    profil = rro_bpy.profil_chanfreine(LARGEUR, HAUTEUR, CHANFREIN)
    rro_bpy.ruban(m, profil, [EDGE] * len(profil), rro_bpy.vers_l_horizon, 1.0, bouts=EDGE)
    m.finir(NAME)
