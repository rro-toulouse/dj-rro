"""Platine 3D (PRD M8, #188) : une mixette générique et originale, avec un seul jog.

Corps de 1,8 × 0,5 × 0,08 m, centré. Sur le dessus : le jog à gauche (avec un repère qui tourne avec
lui), le Crossfader dans sa fente au centre, le bouton Euphoria derrière, les boutons Green, Red et
Blue à droite, et le dial d'effets au-dessus (avec son repère). Chaque pièce est un objet nommé,
que TurntableView retrouve par son nom : Body, Jog, JogMarker, CrossfaderSlot, Crossfader,
Button_Green, Button_Red, Button_Blue, Button_Euphoria, Dial, DialMarker.

Convention (build_asset.py) : X vers la droite du joueur, +Y loin de lui, Z vers le haut.
"""

import bpy

import rro_bpy

CATEGORY = "Turntable"
NAME = "SM_Turntable"

LARGEUR = 1.8
PROFONDEUR = 0.5
HAUTEUR = 0.08
DESSUS = HAUTEUR / 2


def piece(nom, objet, biseau=None):
    rro_bpy.nommer(objet, nom)
    objet.data.name = f"{NAME}_{nom}"
    if biseau:
        rro_bpy.biseauter(objet, biseau, segments=1)
    rro_bpy.materiau_repere(objet, f"M_Turntable_{nom}")
    return objet


def pave(nom, taille, position, biseau=None):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=position)
    objet = bpy.context.active_object
    objet.scale = taille
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return piece(nom, objet, biseau)


def disque(nom, rayon, hauteur, position, cotes=24, biseau=None):
    bpy.ops.mesh.primitive_cylinder_add(vertices=cotes, radius=rayon, depth=hauteur, location=position)
    return piece(nom, bpy.context.active_object, biseau)


def enfant(objet, parent):
    """Rattache `objet` à `parent` sans le déplacer."""
    objet.parent = parent
    objet.matrix_parent_inverse = parent.matrix_world.inverted()


def build():
    pave("Body", (LARGEUR, PROFONDEUR, HAUTEUR), (0.0, 0.0, 0.0), biseau=0.02)

    jog = disque("Jog", 0.2, 0.03, (-0.5, 0.0, DESSUS + 0.015), cotes=32, biseau=0.006)
    repere = pave("JogMarker", (0.03, 0.12, 0.012), (-0.5, 0.11, DESSUS + 0.036))
    enfant(repere, jog)

    pave("CrossfaderSlot", (0.5, 0.03, 0.006), (0.0, -0.12, DESSUS + 0.003))
    pave("Crossfader", (0.06, 0.1, 0.05), (0.0, -0.12, DESSUS + 0.025), biseau=0.01)
    disque("Button_Euphoria", 0.05, 0.025, (0.0, 0.1, DESSUS + 0.0125), cotes=16, biseau=0.005)

    for i, couleur in enumerate(("Green", "Red", "Blue")):
        pave(f"Button_{couleur}", (0.13, 0.13, 0.03), (0.35 + 0.2 * i, -0.06, DESSUS + 0.015), biseau=0.01)

    dial = disque("Dial", 0.055, 0.04, (0.55, 0.15, DESSUS + 0.02), cotes=16, biseau=0.006)
    repere_dial = pave("DialMarker", (0.012, 0.05, 0.01), (0.55, 0.18, DESSUS + 0.045))
    enfant(repere_dial, dial)
