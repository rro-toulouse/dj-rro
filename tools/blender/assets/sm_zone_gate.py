"""Barre d'entrée et de sortie d'une Zone (docs/art/notes.md, fiche N6, #229).

Une barre en travers de 0,80 × 0,04 × 0,04 m, toute en M_Edge, centrée. HighwayView la pose sur la
plaque au début et à la fin de la Zone, élargie comme elle pour une Zone de toutes les Lanes (N11).
"""

import rro_bpy
from rro_bpy import EDGE

CATEGORY = "Highway"
NAME = "SM_ZoneGate"

LARGEUR, COTE = 0.80, 0.04


def build():
    c = COTE / 2
    m = rro_bpy.Maillage()
    profil = [(-c, -c), (c, -c), (c, c), (-c, c)]
    # Profil (Z, Y), extrudé en X.
    rro_bpy.ruban(m, profil, [EDGE] * 4, lambda u, v, w: (w, v, u), LARGEUR, bouts=EDGE)
    m.finir(NAME)
