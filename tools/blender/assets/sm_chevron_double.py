"""Double chevron d'un scratch toutes directions (docs/art/notes.md, fiche N4, #227).

Deux chevrons dos à dos, l'un vers +Z et l'autre vers −Z, inscrits dans un carré de 0,75 m,
séparés de 0,06 m, aux branches de 0,14 m, épais de 0,15 m. Arêtes lumineuses sur le contour du
dessus. Symétrique : le sens de l'import ne change rien. Pivot au centre.
"""

import rro_bpy

CATEGORY = "Highway"
NAME = "SM_ChevronDouble"

COTE, EPAISSEUR = 0.75, 0.15
BRANCHE, ESPACE = 0.14, 0.06
CHANFREIN = 0.025


def hauteur_des_bouts():
    """Hauteur en Z du bout des branches qui donne une branche de BRANCHE de large."""
    r, debut = COTE / 2, ESPACE / 2
    bas, haut = 0.0, r - debut
    for _ in range(60):
        e = (bas + haut) / 2
        montee = r - debut - e
        largeur = e * r / (r * r + montee * montee) ** 0.5
        bas, haut = (e, haut) if largeur < BRANCHE else (bas, e)
    return (bas + haut) / 2


def build():
    r, debut, e = COTE / 2, ESPACE / 2, hauteur_des_bouts()
    m = rro_bpy.Maillage()
    for sens in (1, -1):
        contour = [(0, r), (r, debut + e), (r, debut), (0, r - e), (-r, debut), (-r, debut + e)]
        contour = [(x, sens * z) for x, z in contour]
        rro_bpy.prisme(m, contour, rro_bpy.vers_le_haut, -EPAISSEUR / 2, EPAISSEUR / 2, 0.0, CHANFREIN)
    m.finir(NAME)
