"""Icône de dial (docs/art/notes.md, fiches N6 et N11, #230) : à l'entrée d'une Zone d'effets,
« tourne la molette ».

Dressée face au joueur, inscrite dans un carré de 1 m centré sur le pivot :
- un disque à 16 côtés de 0,72 m, épais de 0,08 m, en M_Body ;
- sur sa face avant, un anneau de 0,06 m ouvert sur 270° (ouverture en bas), en M_Edge ;
- une aiguille de 0,07 × 0,30 m en relief de 0,04 m, du centre vers « 2 h », en M_Edge ;
- trois graduations de 0,05 × 0,10 m à −60°, 0° et +60°, de 0,40 à 0,50 m du centre, en M_Edge.
"""

import math

import rro_bpy
from rro_bpy import BODY, EDGE

CATEGORY = "Highway"
NAME = "SM_IconDial"

COTES = 16
RAYON, ANNEAU, EPAISSEUR = 0.36, 0.06, 0.08
# Segments de l'anneau éteints : les 4 du bas (90°), autour de 180°.
OUVERTURE = range(6, 10)
AIGUILLE, LONGUEUR, RELIEF = 0.07, 0.30, 0.04
GRADUATION, HAUTEUR_GRADUATION, RAYON_GRADUATION = 0.05, 0.10, 0.45


def boucle(rayon):
    """Sommets du polygone, le premier en haut, dans le sens horaire vu par le joueur."""
    return [(rayon * math.sin(2 * math.pi * k / COTES), rayon * math.cos(2 * math.pi * k / COTES))
            for k in range(COTES)]


def build():
    m = rro_bpy.Maillage()
    plan = rro_bpy.vers_le_joueur
    e = EPAISSEUR / 2
    arriere = m.sommets([plan(u, v, -e) for u, v in boucle(RAYON)])
    avant = m.sommets([plan(u, v, e) for u, v in boucle(RAYON)])
    dedans = m.sommets([plan(u, v, e) for u, v in boucle(RAYON - ANNEAU)])
    m.face(arriere, BODY)
    m.anneau(arriere, avant, BODY)
    for i in range(COTES):
        j = (i + 1) % COTES
        m.face([avant[i], avant[j], dedans[j], dedans[i]], BODY if i in OUVERTURE else EDGE)
    m.face(dedans, BODY)
    # Aiguille : du centre vers 2 h, posée sur la face avant.
    angle = math.radians(60)
    aiguille = rro_bpy.rectangle(LONGUEUR / 2 * math.sin(angle), LONGUEUR / 2 * math.cos(angle),
                                 AIGUILLE, LONGUEUR, angle)
    rro_bpy.bloc(m, aiguille, plan, e, e + RELIEF, EDGE)
    for degres in (-60, 0, 60):
        a = math.radians(degres)
        graduation = rro_bpy.rectangle(RAYON_GRADUATION * math.sin(a), RAYON_GRADUATION * math.cos(a),
                                       GRADUATION, HAUTEUR_GRADUATION, a)
        rro_bpy.bloc(m, graduation, plan, -e, e, EDGE)
    m.finir(NAME)
