"""Palet d'un tap (docs/art/notes.md, fiche N1) : appuyer sur le bouton de la Lane.

Le palet de la maquette « Cordes » : un octogone allongé vu de dessus, de 0,72 × 0,56 m, couché sur le
Fil. Un corps sombre (M_Body), qui cache le Fil, un cadre lumineux (M_Edge) en relief sur son contour
et une barre claire en travers (M_Core), qui dit l'instant de la frappe. Pivot au centre.
"""

import rro_bpy
from rro_bpy import BODY, CORE, EDGE

CATEGORY = "Highway"
NAME = "SM_NoteTap"

LARGEUR, HAUTEUR, PROFONDEUR = 0.72, 0.11, 0.56
COIN_X, COIN_Z = 0.065, 0.14
CADRE, BARRE = 0.035, 0.50


def build():
    l, h, p = LARGEUR / 2, HAUTEUR / 2, PROFONDEUR / 2
    contour = [(-l + COIN_X, -p), (l - COIN_X, -p), (l, -p + COIN_Z), (l, p - COIN_Z),
               (l - COIN_X, p), (-l + COIN_X, p), (-l, p - COIN_Z), (-l, -p + COIN_Z)]
    fond = h - rro_bpy.RELIEF
    m = rro_bpy.Maillage()
    rro_bpy.bloc(m, contour, rro_bpy.vers_le_haut, -h, fond, BODY)
    rro_bpy.cadre(m, contour, rro_bpy.vers_le_haut, fond, h, EDGE, CADRE)
    rro_bpy.bloc(m, rro_bpy.rectangle(0, 0, BARRE, 0.06), rro_bpy.vers_le_haut, fond, h, CORE)
    m.finir(NAME)
