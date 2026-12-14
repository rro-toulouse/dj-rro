"""Icône de pad (docs/art/notes.md, fiche N8, #230) : à l'entrée d'une Zone de sample, « appuie
pour jouer le sample ».

Dressée face au joueur, inscrite dans un carré de 1 m centré sur le pivot :
- un cadre carré de 0,90 m, de barres de 0,10 m, épais de 0,06 m, en M_Body, aux contours
  extérieur et intérieur chanfreinés en M_Edge ;
- un bouton carré de 0,45 m au centre, en relief de 0,12 m devant le cadre, face avant en M_Fill
  et arêtes en M_Edge ;
- au-dessus du bouton, une onde de trois segments en zigzag de 0,03 m de large, en M_Edge.
"""

import math

import rro_bpy
from rro_bpy import BODY, EDGE, FILL

CATEGORY = "Highway"
NAME = "SM_IconPad"

COTE, BARRE, EPAISSEUR = 0.90, 0.10, 0.06
BOUTON, RELIEF = 0.45, 0.12
CHANFREIN, CHANFREIN_BOUTON = 0.025, 0.015
ONDE, ONDE_Y, ONDE_AMPLITUDE = 0.03, 0.29, 0.04
ONDE_X = (-0.15, -0.05, 0.05, 0.15)


def carre(cote):
    c = cote / 2
    return [(-c, -c), (c, -c), (c, c), (-c, c)]


def cadre(m, plan):
    e = EPAISSEUR / 2
    exterieur, interieur = carre(COTE), carre(COTE - 2 * BARRE)
    # Sur la face avant, l'extérieur rentre et l'intérieur s'élargit du chanfrein.
    boucles = {
        "ext_arriere": (exterieur, -e),
        "ext_flanc": (exterieur, e - CHANFREIN),
        "ext_avant": (rro_bpy.retrait(exterieur, CHANFREIN), e),
        "int_avant": (rro_bpy.retrait(interieur, -CHANFREIN), e),
        "int_flanc": (interieur, e - CHANFREIN),
        "int_arriere": (interieur, -e),
    }
    s = {nom: m.sommets([plan(u, v, w) for u, v in points]) for nom, (points, w) in boucles.items()}
    m.anneau(s["ext_arriere"], s["ext_flanc"], BODY)
    m.anneau(s["ext_flanc"], s["ext_avant"], EDGE)
    m.anneau(s["ext_avant"], s["int_avant"], BODY)
    m.anneau(s["int_avant"], s["int_flanc"], EDGE)
    m.anneau(s["int_flanc"], s["int_arriere"], BODY)
    m.anneau(s["int_arriere"], s["ext_arriere"], BODY)


def build():
    m = rro_bpy.Maillage()
    plan = rro_bpy.vers_le_joueur
    e = EPAISSEUR / 2
    cadre(m, plan)
    avant = rro_bpy.prisme(m, carre(BOUTON), plan, -e, e + RELIEF, 0.0, CHANFREIN_BOUTON, chapeau_haut=False)
    m.face(avant, FILL)
    # Onde : trois segments entre quatre points alternés haut / bas, au-dessus du bouton.
    points = [(x, ONDE_Y + (ONDE_AMPLITUDE / 2 if i % 2 else -ONDE_AMPLITUDE / 2)) for i, x in enumerate(ONDE_X)]
    for (ax, ay), (bx, by) in zip(points, points[1:]):
        longueur = math.hypot(bx - ax, by - ay) + ONDE
        angle = math.atan2(bx - ax, by - ay)
        segment = rro_bpy.rectangle((ax + bx) / 2, (ay + by) / 2, ONDE, longueur, angle)
        rro_bpy.bloc(m, segment, plan, -e, e, EDGE)
    m.finir(NAME)
