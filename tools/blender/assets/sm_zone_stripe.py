"""Rayure d'une Scratch Zone (docs/art/notes.md, fiche N10, #229) : on y scratche librement.

Un parallélogramme plat de 0,012 m d'épaisseur, tout en M_Edge, sans chanfrein : une bande de 0,08 m
de large dont l'axe fait 0,60 m sur la diagonale, à 45° vers la droite (vers +X en allant vers +Z).
Ses bouts sont parallèles aux bords de la Lane. Centré ; HighwayView la pose sans l'étirer.
"""

import math

import rro_bpy
from rro_bpy import EDGE

CATEGORY = "Highway"
NAME = "SM_ZoneStripe"

LARGEUR, DIAGONALE, EPAISSEUR = 0.08, 0.60, 0.012


def build():
    a = DIAGONALE / 2 / math.sqrt(2)
    # Demi-hauteur en Z d'une bande à 45° de largeur LARGEUR.
    h = LARGEUR / 2 * math.sqrt(2)
    contour = [(-a, -a - h), (a, a - h), (a, a + h), (-a, -a + h)]
    e = EPAISSEUR / 2
    m = rro_bpy.Maillage()
    bas = m.sommets([(x, -e, z) for x, z in contour])
    haut = m.sommets([(x, e, z) for x, z in contour])
    m.face(list(reversed(bas)), EDGE)
    m.anneau(bas, haut, EDGE)
    m.face(haut, EDGE)
    m.finir(NAME)
