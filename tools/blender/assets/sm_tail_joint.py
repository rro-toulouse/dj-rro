"""Nœud du zigzag (docs/art/notes.md, fiche N4, #227) : il masque chaque pointe de la traînée.

Un prisme octogonal de 0,065 m de diamètre (aux sommets, alignés sur X et Z) et 0,04 m de haut,
tout en M_Edge, centré.
"""

import math

import rro_bpy
from rro_bpy import EDGE

CATEGORY = "Highway"
NAME = "SM_TailJoint"

DIAMETRE, HAUTEUR = 0.065, 0.04


def build():
    r, h = DIAMETRE / 2, HAUTEUR / 2
    points = [(r * math.cos(i * math.pi / 4), r * math.sin(i * math.pi / 4)) for i in range(8)]
    m = rro_bpy.Maillage()
    bas = m.sommets([(x, -h, z) for x, z in points])
    haut = m.sommets([(x, h, z) for x, z in points])
    m.face(list(reversed(bas)), EDGE)
    m.anneau(bas, haut, EDGE)
    m.face(haut, EDGE)
    m.finir(NAME)
