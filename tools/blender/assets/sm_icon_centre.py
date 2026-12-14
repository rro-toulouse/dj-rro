"""Icône de centre (docs/art/notes.md, fiche N12, #230) : à l'entrée d'une Zone de centre forcé,
« garde le Crossfader au centre ».

Dressée face au joueur, inscrite dans un carré de 1 m centré sur le pivot, épaisse de 0,08 m :
« > | < ».
- une barre verticale centrale de 0,08 × 0,70 m en M_Edge ;
- deux chevrons de 0,30 m de part et d'autre, pointe vers la barre à 0,06 m d'elle, en M_Body,
  au contour avant chanfreiné en M_Edge.
"""

import rro_bpy
from rro_bpy import EDGE

CATEGORY = "Highway"
NAME = "SM_IconCentre"

BARRE, HAUTEUR_BARRE, EPAISSEUR = 0.08, 0.70, 0.08
CHEVRON, ECART = 0.30, 0.06
# Épaisseur des branches mesurée en X : 0,14 donne des branches de ≈ 0,063 m.
BRANCHE = 0.14
CHANFREIN = 0.015


def chevron(sens):
    """Chevron de CHEVRON de côté, pointe vers le centre : à gauche (sens −1) « > », à droite « < »."""
    h, t = CHEVRON / 2, BRANCHE
    centre = BARRE / 2 + ECART + h
    # « > » centré à l'origine : pointe à droite.
    points = [(h, 0), (-h + t, h), (-h, h), (h - t, 0), (-h, -h), (-h + t, -h)]
    return [(sens * (centre - u), v) for u, v in points]


def build():
    m = rro_bpy.Maillage()
    plan = rro_bpy.vers_le_joueur
    e = EPAISSEUR / 2
    rro_bpy.bloc(m, rro_bpy.rectangle(0, 0, BARRE, HAUTEUR_BARRE), plan, -e, e, EDGE)
    for sens in (-1, 1):
        rro_bpy.prisme(m, chevron(sens), plan, -e, e, 0.0, CHANFREIN)
    m.finir(NAME)
