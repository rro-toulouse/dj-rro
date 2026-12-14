"""Repère de crossfade freestyle (docs/art/notes.md, fiche N16, #228) : un switch suggéré.

Le contour de SM_Chevron, évidé : un cadre de 0,06 m de large, épais de 0,10 m, centré, tout en
M_Edge. Le vide intérieur dit « facultatif ». Même pose que SM_Chevron (pointe vers −X).
"""

import rro_bpy
import sm_chevron
from rro_bpy import EDGE

CATEGORY = "Highway"
NAME = "SM_ChevronOutline"

CADRE, EPAISSEUR = 0.06, 0.10


def build():
    exterieur = sm_chevron.CONTOUR
    if rro_bpy.aire(exterieur) < 0:
        exterieur = list(reversed(exterieur))
    interieur = rro_bpy.retrait(exterieur, CADRE)
    h = EPAISSEUR / 2
    m = rro_bpy.Maillage()
    plan = rro_bpy.vers_le_haut
    ext_bas = m.sommets([plan(u, v, -h) for u, v in exterieur])
    ext_haut = m.sommets([plan(u, v, h) for u, v in exterieur])
    int_bas = m.sommets([plan(u, v, -h) for u, v in interieur])
    int_haut = m.sommets([plan(u, v, h) for u, v in interieur])
    m.anneau(ext_bas, ext_haut, EDGE)
    m.anneau(int_haut, int_bas, EDGE)
    m.anneau(ext_haut, int_haut, EDGE)
    m.anneau(int_bas, ext_bas, EDGE)
    m.finir(NAME)
