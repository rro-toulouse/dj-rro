"""Repère de crossfade freestyle (docs/art/notes.md, fiche N16) : un switch suggéré.

Un seul chevron large et évidé, couché, sa pointe vers −X comme SM_Chevron : il n'en reste que le cadre,
tout en M_Edge. Le vide intérieur dit « facultatif ».
"""

import rro_bpy
from rro_bpy import EDGE

CATEGORY = "Highway"
NAME = "SM_ChevronOutline"

CONTOUR = [(0.30, -0.36), (0.03, -0.36), (-0.30, 0.0), (0.03, 0.36), (0.30, 0.36), (-0.03, 0.0)]
CADRE = 0.04


def build():
    h = rro_bpy.RELIEF / 2
    m = rro_bpy.Maillage()
    rro_bpy.cadre(m, CONTOUR, rro_bpy.vers_le_haut, -h, h, EDGE, CADRE)
    m.finir(NAME)
