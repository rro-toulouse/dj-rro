"""Palet en losange (fiche N1, variante « Contraste élevé » de la Lane Red).

Un losange dressé face au joueur, de 0,40 × 0,40 m, profond de 0,25 m : corps sombre, cadre lumineux
et barre claire en travers sur la face avant, comme SM_NoteTap. Pivot au centre.
"""

import rro_bpy
from rro_bpy import BODY, CORE, EDGE

CATEGORY = "Highway"
NAME = "SM_NoteTapDiamond"

COTE, PROFONDEUR = 0.40, 0.25
CADRE, RELIEF, BARRE = 0.04, 0.03, 0.16


def build():
    r, p = COTE / 2, PROFONDEUR / 2
    contour = [(0, -r), (r, 0), (0, r), (-r, 0)]
    plan = rro_bpy.vers_le_joueur
    m = rro_bpy.Maillage()
    rro_bpy.bloc(m, contour, plan, -p, p - RELIEF, BODY)
    rro_bpy.cadre(m, contour, plan, p - RELIEF, p, EDGE, CADRE)
    rro_bpy.bloc(m, rro_bpy.rectangle(0, 0, BARRE, 0.05), plan, p - RELIEF, p, CORE)
    m.finir(NAME)
