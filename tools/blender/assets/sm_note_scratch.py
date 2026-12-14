"""Chevron en flèche d'un scratch (docs/art/notes.md, fiches N2 et N3, #227).

Un chevron plein vu de dessus, inscrit dans un carré de 0,75 m, pointe vers +Z (l'horizon) dans
le repère des fiches : le highway le tourne d'un demi-tour pour un scratch vers le bas. Branches de 0,18 m à
l'arrière, encoche profonde de 0,25 m, épaisseur de 0,15 m. Arêtes lumineuses sur le contour du
dessus, et une ligne en retrait de 0,10 m qui double le bord avant (l'élan), en léger relief.
Pivot au centre.
"""

import rro_bpy
from rro_bpy import EDGE

CATEGORY = "Highway"
NAME = "SM_NoteScratch"

COTE, EPAISSEUR = 0.75, 0.15
BRANCHE, ENCOCHE = 0.18, 0.25
CHANFREIN = 0.025
RETRAIT, LIGNE, RELIEF = 0.10, 0.025, 0.003
# La ligne en retrait s'arrête avant le bout des branches.
FIN_LIGNE = -0.30


def build():
    r = COTE / 2
    contour = [(0, r), (-r, -r), (-r + BRANCHE, -r), (0, -r + ENCOCHE), (r - BRANCHE, -r), (r, -r)]
    m = rro_bpy.Maillage()
    # Le relief de la ligne compte dans l'épaisseur : le tout fait 0,15 m, centré.
    bas, haut = -EPAISSEUR / 2, EPAISSEUR / 2 - RELIEF
    rro_bpy.prisme(m, contour, rro_bpy.vers_le_haut, bas, haut, 0.0, CHANFREIN)

    # Ligne en retrait : une bande en V parallèle aux bords avant, de RETRAIT à RETRAIT + LIGNE.
    longueur = (r * r + (2 * r) ** 2) ** 0.5
    sinus, cosinus = r / longueur, 2 * r / longueur

    def bord(d, cote):
        """Pointe et bout (à z = FIN_LIGNE) de la parallèle au bord avant, en retrait de `d`."""
        pointe = (0.0, r - d / sinus)
        x = (r - FIN_LIGNE) / 2 - d / cosinus
        return pointe, (cote * x, FIN_LIGNE)

    (p1, d1), (p2, d2) = bord(RETRAIT, 1), bord(RETRAIT + LIGNE, 1)
    (_, g1), (_, g2) = bord(RETRAIT, -1), bord(RETRAIT + LIGNE, -1)
    v = [p1, d1, d2, p2, g2, g1]
    dessous = m.sommets([(x, haut, z) for x, z in v])
    dessus = m.sommets([(x, haut + RELIEF, z) for x, z in v])
    m.face(list(reversed(dessous)), EDGE)
    m.anneau(dessous, dessus, EDGE)
    m.face(dessus, EDGE)
    m.finir(NAME)
