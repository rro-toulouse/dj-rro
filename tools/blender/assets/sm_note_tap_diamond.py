"""Palet en losange (fiche N1, variante « Contraste élevé » de la Lane Red, #227).

Un losange vu de face de 0,32 × 0,32 m (pointes en haut, en bas et sur les côtés), profond de
0,25 m. Arêtes lumineuses sur les contours avant et arrière. Pivot au centre.
"""

import rro_bpy

CATEGORY = "Highway"
NAME = "SM_NoteTapDiamond"

COTE, PROFONDEUR = 0.32, 0.25
CHANFREIN = 0.015


def build():
    r, p = COTE / 2, PROFONDEUR / 2
    contour = [(0, -r), (r, 0), (0, r), (-r, 0)]
    m = rro_bpy.Maillage()
    rro_bpy.prisme(m, contour, rro_bpy.vers_l_horizon, -p, p, CHANFREIN, CHANFREIN)
    m.finir(NAME)
