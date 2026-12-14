"""Icône de fader (docs/art/notes.md, fiche N9, #230) : à l'entrée d'une Zone de crossfade
freestyle, « mixe librement au Crossfader ».

Dressée face au joueur, inscrite dans un carré de 1 m centré sur le pivot :
- une fente horizontale de 0,80 × 0,10 m, épaisse de 0,04 m, en M_Body, au contour avant
  chanfreiné en M_Edge ;
- trois crans de 0,04 × 0,12 m en M_Edge, à gauche, au centre et à droite, qui dépassent de 0,01 m ;
- un curseur de 0,16 × 0,30 × 0,12 m sur le cran central, en M_Body, aux arêtes avant en M_Edge.
"""

import rro_bpy
from rro_bpy import EDGE

CATEGORY = "Highway"
NAME = "SM_IconFader"

FENTE, HAUTEUR_FENTE, EPAISSEUR = 0.80, 0.10, 0.04
CRAN, HAUTEUR_CRAN = 0.04, 0.12
CURSEUR, HAUTEUR_CURSEUR, PROFONDEUR_CURSEUR = 0.16, 0.30, 0.12
CHANFREIN = 0.015


def build():
    m = rro_bpy.Maillage()
    plan = rro_bpy.vers_le_joueur
    e = EPAISSEUR / 2
    rro_bpy.prisme(m, rro_bpy.rectangle(0, 0, FENTE, HAUTEUR_FENTE), plan, -e, e, 0.0, CHANFREIN)
    bord = FENTE / 2 - CRAN / 2
    for x in (-bord, 0.0, bord):
        rro_bpy.bloc(m, rro_bpy.rectangle(x, 0, CRAN, HAUTEUR_CRAN), plan, -e, e + 0.01, EDGE)
    curseur = rro_bpy.rectangle(0, 0, CURSEUR, HAUTEUR_CURSEUR)
    rro_bpy.prisme(m, curseur, plan, -e, PROFONDEUR_CURSEUR - e, 0.0, CHANFREIN)
    m.finir(NAME)
