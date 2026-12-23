"""Palet en colonne (fiche N1, variante « Contraste élevé » de la Lane Blue).

Une colonne dressée face au joueur, de 0,30 × 0,45 m aux coins chanfreinés de 0,05 m, profonde de
0,25 m : corps sombre, cadre lumineux et barre claire en travers sur la face avant, comme SM_NoteTap.
Pivot au centre.
"""

import rro_bpy
from rro_bpy import BODY, CORE, EDGE

CATEGORY = "Highway"
NAME = "SM_NoteTapTall"

LARGEUR, HAUTEUR, PROFONDEUR = 0.30, 0.45, 0.25
COIN = 0.05
CADRE, RELIEF, BARRE = 0.04, 0.03, 0.16


def build():
    l, h, p, c = LARGEUR / 2, HAUTEUR / 2, PROFONDEUR / 2, COIN
    contour = [(-l + c, -h), (l - c, -h), (l, -h + c), (l, h - c), (l - c, h), (-l + c, h), (-l, h - c), (-l, -h + c)]
    plan = rro_bpy.vers_le_joueur
    m = rro_bpy.Maillage()
    rro_bpy.bloc(m, contour, plan, -p, p - RELIEF, BODY)
    rro_bpy.cadre(m, contour, plan, p - RELIEF, p, EDGE, CADRE)
    rro_bpy.bloc(m, rro_bpy.rectangle(0, 0, BARRE, 0.05), plan, p - RELIEF, p, CORE)
    m.finir(NAME)
