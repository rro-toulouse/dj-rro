"""Portique de fin d'une phrase Euphoria (docs/art/notes.md, fiche N7, #231) : où elle finit.

La version basse de SM_EuphoriaGate : le même demi-octogone, 3,6 m de large et 0,25 m de haut, pans
à 45° de 0,15 m. Un asset à part : mis à l'échelle, le portique déformerait sa section.
"""

from sm_euphoria_gate import portique

CATEGORY = "Highway"
NAME = "SM_EuphoriaGateLow"

HAUTEUR, PAN = 0.25, 0.15


def build():
    portique(NAME, HAUTEUR, PAN)
