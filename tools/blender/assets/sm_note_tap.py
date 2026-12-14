"""Palet d'un tap (docs/art/notes.md, fiche N1, #227) : appuyer sur le bouton de la Lane.

Un octogone allongé vu de dessus (rectangle de 0,70 × 0,25 m aux coins chanfreinés de 0,06 m),
haut de 0,20 m, flancs verticaux. Une rainure en travers de 0,03 × 0,01 m au milieu du dessus fait
la « touche ». Arêtes lumineuses (M_Edge) sur le contour du dessus, du dessous et au fond de la
rainure ; le reste en M_Body. Pivot au centre.
"""

import rro_bpy
from rro_bpy import BODY, EDGE

CATEGORY = "Highway"
NAME = "SM_NoteTap"

LARGEUR, HAUTEUR, PROFONDEUR = 0.70, 0.20, 0.25
COIN = 0.06
CHANFREIN = 0.025
RAINURE, FOND = 0.03, 0.01


def build():
    l, p, c, g = LARGEUR / 2, PROFONDEUR / 2, COIN, RAINURE / 2
    # Vu de dessus (X, Z), avec un sommet de part et d'autre de la rainure sur chaque flanc.
    contour = [(-l + c, -p), (l - c, -p), (l, -p + c), (l, -g), (l, g), (l, p - c),
               (l - c, p), (-l + c, p), (-l, p - c), (-l, g), (-l, -g), (-l, -p + c)]
    m = rro_bpy.Maillage()
    h = HAUTEUR / 2
    dessus = rro_bpy.prisme(m, contour, rro_bpy.vers_le_haut, -h, h, CHANFREIN, CHANFREIN, chapeau_haut=False)
    # Le dessus, coupé par la rainure : la moitié vers l'horizon, puis celle vers le joueur.
    m.face(dessus[4:10], BODY)
    m.face(dessus[10:] + dessus[:4], BODY)
    a = l - CHANFREIN
    fond = m.sommets([(a, h - FOND, -g), (a, h - FOND, g), (-a, h - FOND, g), (-a, h - FOND, -g)])
    ouverture = [dessus[3], dessus[4], dessus[9], dessus[10]]
    m.anneau(fond, ouverture, BODY)
    m.face(fond, EDGE)
    m.finir(NAME)
