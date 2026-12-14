"""Palet en colonne (fiche N1, variante « Contraste élevé » de la Lane Blue, #227).

Une colonne vue de face de 0,30 × 0,45 m aux coins chanfreinés de 0,05 m, profonde de 0,25 m.
Arêtes lumineuses sur les contours avant et arrière. Pivot au centre.
"""

import rro_bpy

CATEGORY = "Highway"
NAME = "SM_NoteTapTall"

LARGEUR, HAUTEUR, PROFONDEUR = 0.30, 0.45, 0.25
COIN = 0.05
CHANFREIN = 0.025


def build():
    l, h, p, c = LARGEUR / 2, HAUTEUR / 2, PROFONDEUR / 2, COIN
    contour = [(-l + c, -h), (l - c, -h), (l, -h + c), (l, h - c), (l - c, h), (-l + c, h), (-l, h - c), (-l, -h + c)]
    m = rro_bpy.Maillage()
    rro_bpy.prisme(m, contour, rro_bpy.vers_l_horizon, -p, p, CHANFREIN, CHANFREIN)
    m.finir(NAME)
