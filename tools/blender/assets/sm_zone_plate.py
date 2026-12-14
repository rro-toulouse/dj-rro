"""Plaque d'une Zone (docs/art/notes.md, fiche N6, #229) : la durée du geste, de l'entrée à la sortie.

Une plaque unité de 1 m en Z, centrée, que HighwayView étire sur la Zone et élargit pour une Zone de
toutes les Lanes (N11). Section de 0,80 (X) × 0,03 (Y) : un dessus en M_Fill de 0,02 d'épaisseur,
bordé de deux rails latéraux en M_Edge de 0,03 × 0,03 sur toute la longueur ; dessous et bouts en
M_Body. Une seule section extrudée : 28 triangles.
"""

import rro_bpy
from rro_bpy import BODY, EDGE, FILL

CATEGORY = "Highway"
NAME = "SM_ZonePlate"

LARGEUR, RAIL, PLAQUE = 0.80, 0.03, 0.02


def build():
    l, r, h = LARGEUR / 2, RAIL, RAIL / 2
    dessus = -h + PLAQUE
    # Section (X, Y) en U, depuis le coin bas gauche : dessous, flanc, rail droit, dessus, rail gauche.
    profil = [(-l, -h), (l, -h), (l, h), (l - r, h), (l - r, dessus), (-l + r, dessus), (-l + r, h), (-l, h)]
    m = rro_bpy.Maillage()
    rro_bpy.ruban(m, profil, [BODY, EDGE, EDGE, EDGE, FILL, EDGE, EDGE, EDGE], rro_bpy.vers_l_horizon, 1.0)
    m.finir(NAME)
