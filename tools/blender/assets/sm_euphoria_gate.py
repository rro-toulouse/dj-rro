"""Portique d'entrée d'une phrase Euphoria (docs/art/notes.md, fiche N7, #231) : où elle commence.

Un demi-octogone en travers du highway, vu de face : deux pieds verticaux sur les bords, deux pans à
45° et une traverse. Hors tout 3,6 m de large et 0,9 m de haut, section de 0,05 × 0,05 m. Tout en
M_Edge, sauf l'intrados (le liseré intérieur, qui le détache du fond) et le dessous des pieds, en
M_Body. Pivot au centre. `portique` sert aussi à la version basse (SM_EuphoriaGateLow).
"""

import math

import rro_bpy
from rro_bpy import BODY, EDGE

CATEGORY = "Highway"
NAME = "SM_EuphoriaGate"

LARGEUR, SECTION = 3.6, 0.05
HAUTEUR = 0.9
# Retrait horizontal (et vertical) des pans à 45°.
PAN = 0.5


def portique(nom, hauteur, pan):
    l, h, t, p = LARGEUR / 2, hauteur / 2, SECTION, SECTION / 2
    epaule = h - pan
    k = t * (math.sqrt(2) - 1)
    # Contours extérieur et intérieur, du pied gauche au pied droit, vus de face (X, Y).
    dehors_gauche = [(-l, -h), (-l, epaule), (-l + pan, h)]
    dedans_gauche = [(-l + t, -h), (-l + t, epaule - k), (-l + pan + k, h - t)]
    dehors = dehors_gauche + [(-x, y) for x, y in reversed(dehors_gauche)]
    dedans = dedans_gauche + [(-x, y) for x, y in reversed(dedans_gauche)]

    m = rro_bpy.Maillage()
    devant_dehors = m.sommets([(x, y, -p) for x, y in dehors])
    derriere_dehors = m.sommets([(x, y, p) for x, y in dehors])
    devant_dedans = m.sommets([(x, y, -p) for x, y in dedans])
    derriere_dedans = m.sommets([(x, y, p) for x, y in dedans])
    for i in range(len(dehors) - 1):
        j = i + 1
        m.face([devant_dehors[i], devant_dehors[j], devant_dedans[j], devant_dedans[i]], EDGE)
        m.face([derriere_dehors[i], derriere_dedans[i], derriere_dedans[j], derriere_dehors[j]], EDGE)
        m.face([devant_dehors[i], derriere_dehors[i], derriere_dehors[j], devant_dehors[j]], EDGE)
        m.face([devant_dedans[i], devant_dedans[j], derriere_dedans[j], derriere_dedans[i]], BODY)
    for i in (0, len(dehors) - 1):
        m.face([devant_dehors[i], devant_dedans[i], derriere_dedans[i], derriere_dehors[i]], BODY)
    m.finir(nom)


def build():
    portique(NAME, HAUTEUR, PAN)
