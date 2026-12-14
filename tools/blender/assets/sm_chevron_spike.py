"""Chevron d'un spike (docs/art/notes.md, fiche N14, #228) : un aller-retour du Crossfader.

Le contour de SM_Chevron (pointe vers −X, 1 × 0,2 × 1 m), plus un crochet de retour dans
l'ouverture du chevron, derrière l'encoche : une branche de 0,25 m qui part vers l'arrière (+X),
repliée à 135° sur 0,12 m vers l'avant. Le crochet est détaché du chevron d'un jour lisible à 20 m ;
même chanfreins et mêmes slots, en 0,015 m (pièce de moins de 0,3 m, §1.3).
"""

import math

import rro_bpy
import sm_chevron

CATEGORY = "Highway"
NAME = "SM_ChevronSpike"

# Début du crochet, juste derrière l'encoche (−0,1), longueur de la branche et du repli, largeur.
DEPART, BRANCHE, REPLI, LARGEUR = 0.03, 0.25, 0.12, 0.07
ANGLE = math.radians(135)
CHANFREIN = 0.015


def crochet():
    """Ligne brisée du crochet, en (X, Z) du repère des fiches."""
    a = (DEPART, 0.0)
    b = (DEPART + BRANCHE, 0.0)
    c = (b[0] + REPLI * math.cos(ANGLE), b[1] + REPLI * math.sin(ANGLE))
    return [a, b, c]


def build():
    m = rro_bpy.Maillage()
    sm_chevron.chevron(m)
    h = sm_chevron.EPAISSEUR / 2
    contour = rro_bpy.barre_coudee(crochet(), LARGEUR)
    rro_bpy.prisme(m, contour, rro_bpy.vers_le_haut, -h, h, CHANFREIN, CHANFREIN)
    m.finir(NAME)
