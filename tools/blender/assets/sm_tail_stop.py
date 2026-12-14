"""Butée d'une traînée droite (docs/art/notes.md, fiche N1, #227) : la fin de la Note tenue.

Une barre en travers de 0,20 × 0,04 × 0,04 m, toute en M_Edge, centrée. Un asset à part de
SM_TailStraight, que le code étire.
"""

import rro_bpy
from rro_bpy import EDGE

CATEGORY = "Highway"
NAME = "SM_TailStop"

LARGEUR, COTE = 0.20, 0.04


def build():
    l, c = LARGEUR / 2, COTE / 2
    m = rro_bpy.Maillage()
    profil = [(-c, -c), (c, -c), (c, c), (-c, c)]
    # Profil (Z, Y), extrudé en X.
    rro_bpy.ruban(m, profil, [EDGE] * 4, lambda u, v, w: (w, v, u), 2 * l, bouts=EDGE)
    m.finir(NAME)
