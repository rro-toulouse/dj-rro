"""Traînée droite d'une Note tenue (docs/art/notes.md, fiche N1, #227) : garder le bouton appuyé.

Un ruban unité de 1 m en Z, centré, que HighwayView étire de la tête à la fin de la Note.
Section de 0,12 × 0,03 m : dessus en M_Fill, chanfreins des deux arêtes longues en M_Edge, le reste
en M_Body. Sa butée est SM_TailStop : étirée avec le ruban, elle se déformerait.
"""

import rro_bpy
from rro_bpy import BODY, EDGE, FILL

CATEGORY = "Highway"
NAME = "SM_TailStraight"

LARGEUR, HAUTEUR, CHANFREIN = 0.12, 0.03, 0.015


def build():
    m = rro_bpy.Maillage()
    profil = rro_bpy.profil_chanfreine(LARGEUR, HAUTEUR, CHANFREIN)
    rro_bpy.ruban(m, profil, [BODY, BODY, EDGE, FILL, EDGE, BODY], rro_bpy.vers_l_horizon, 1.0)
    m.finir(NAME)
