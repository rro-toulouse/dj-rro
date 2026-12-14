"""Nœud du fil des Stems (docs/art/notes.md, fiches N5 et N14, #228) : un « nœud de circuit » à
chaque angle de marche et sur chaque pointe de spike.

Un cube de 0,09 m, centré, tout en M_Edge, aux arêtes du dessus et du dessous chanfreinées de
0,015 m. Les arêtes verticales restent vives : les chanfreiner aussi coûterait 44 triangles, au-delà
du budget d'une pièce de fil (40, §1.4).
"""

import rro_bpy
from rro_bpy import EDGE

CATEGORY = "Highway"
NAME = "SM_WireJoint"

COTE, CHANFREIN = 0.09, 0.015


def build():
    r = COTE / 2
    contour = [(-r, -r), (r, -r), (r, r), (-r, r)]
    m = rro_bpy.Maillage()
    rro_bpy.prisme(m, contour, rro_bpy.vers_le_haut, -r, r, CHANFREIN, CHANFREIN, corps=EDGE)
    m.finir(NAME)
