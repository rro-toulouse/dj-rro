"""Chevron d'un crossfade (docs/art/notes.md, fiche N5, #228) : il dit dans quel sens tirer le
Crossfader.

Un chevron plat inscrit dans un carré de 1 m, épais de 0,2 m, centré, couché dans le plan (X, Z) du
repère des fiches, sa pointe vers −X. Le highway le met à l'échelle, le dresse et le tourne pour
pointer à gauche (vers Green) ou à droite (vers Blue).
Debout, ses deux faces sont l'avant et l'arrière : leurs contours chanfreinés sont les arêtes
lumineuses (M_Edge), le plein est en M_Body. SM_ChevronSpike et SM_ChevronOutline reprennent son
contour.
"""

import rro_bpy

CATEGORY = "Highway"
NAME = "SM_Chevron"

# Contour dans le repère des fiches (X, Z) : bout de branche arrière, pointe à −X, encoche à −0,1 m de la pointe.
CONTOUR = [(0.5, -0.5), (0.1, -0.5), (-0.5, 0.0), (0.1, 0.5), (0.5, 0.5), (-0.1, 0.0)]
EPAISSEUR = 0.2
CHANFREIN = 0.025


def chevron(m):
    """Le chevron plein, à poser dans un maillage."""
    h = EPAISSEUR / 2
    rro_bpy.prisme(m, CONTOUR, rro_bpy.vers_le_haut, -h, h, CHANFREIN, CHANFREIN)


def build():
    m = rro_bpy.Maillage()
    chevron(m)
    m.finir(NAME)
