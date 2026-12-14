"""Décor de la partie (PRD M8, #189) : une salle stylisée autour du highway, dans un style original.

Repère de la scène de jeu (convention de build_asset.py) : la ligne de frappe en (0, 0, 0), le
highway de 3,2 m de large qui file jusqu'à Y = 20, la platine juste devant la ligne de frappe.
Rien du décor n'entre dans le volume du highway : tout est à plus de 1,9 m de l'axe, sous le
highway ou au-delà de son bout.

Les pièces sont nommées par leur rôle, que DecorView lit :
    Dark_*  surfaces sombres (sol, pupitre, enceintes, arche) ;
    Neon_*  bandes et anneaux lumineux, à la couleur d'accent du thème.
"""

import math

import bpy

import rro_bpy

CATEGORY = "Booth"
NAME = "SM_Booth"

SOL = -0.62


def piece(nom, objet):
    rro_bpy.nommer(objet, nom)
    objet.data.name = f"{NAME}_{nom}"
    rro_bpy.materiau_repere(objet, "M_Booth_" + nom.split("_")[0])
    return objet


def pave(nom, taille, centre, biseau=None):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=centre)
    objet = bpy.context.active_object
    objet.scale = taille
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if biseau:
        rro_bpy.biseauter(objet, biseau, segments=1)
    return piece(nom, objet)


def disque(nom, rayon, epaisseur, centre, rotation=(0.0, 0.0, 0.0), cotes=16):
    bpy.ops.mesh.primitive_cylinder_add(vertices=cotes, radius=rayon, depth=epaisseur,
                                        location=centre, rotation=rotation)
    objet = bpy.context.active_object
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
    return piece(nom, objet)


def build():
    # Sol sombre, sous le highway.
    pave("Dark_Floor", (60.0, 70.0, 0.04), (0.0, 20.0, SOL - 0.02))

    # Lignes au sol, de part et d'autre du highway seulement.
    for cote, signe in (("L", -1), ("R", 1)):
        for i, x in enumerate((2.2, 3.6, 5.2)):
            pave(f"Neon_FloorLine_{cote}{i}", (0.04, 60.0, 0.01), (signe * x, 25.0, SOL + 0.005))
        for i, y in enumerate(range(0, 41, 5)):
            pave(f"Neon_FloorCross_{cote}{i}", (10.0, 0.04, 0.01), (signe * 7.0, float(y), SOL + 0.005))

    # Pupitre sous la platine (dessus à −0,5 m, sous son bord avant), liseré lumineux devant.
    pave("Dark_Desk", (2.6, 0.8, 0.12), (0.0, -0.6, SOL + 0.06), biseau=0.03)
    pave("Neon_DeskEdge", (2.6, 0.02, 0.02), (0.0, -1.0, SOL + 0.12))

    # Enceintes de part et d'autre, anneaux lumineux face au joueur : visibles dès le 21:9.
    for cote, signe in (("L", -1), ("R", 1)):
        x = signe * 6.5
        pave(f"Dark_Speaker_{cote}", (1.3, 1.0, 2.6), (x, 4.0, SOL + 1.3), biseau=0.04)
        for i, z in enumerate((0.6, 1.5, 2.2)):
            rayon = 0.42 if i < 2 else 0.22
            disque(f"Neon_SpeakerRing_{cote}{i}", rayon, 0.04, (x, 3.48, SOL + z),
                   rotation=(math.pi / 2, 0.0, 0.0), cotes=20)

    # Colonnes de lumière le long des côtés : une rangée près du highway, une plus loin, que
    # seuls les écrans très larges (32:9) découvrent.
    for cote, signe in (("L", -1), ("R", 1)):
        for i, y in enumerate((7.0, 12.0, 17.0)):
            pave(f"Neon_Column_{cote}{i}", (0.08, 0.08, 3.2), (signe * 3.0, y, SOL + 1.6))
        for i, y in enumerate((3.0, 8.0, 13.0)):
            pave(f"Neon_OuterColumn_{cote}{i}", (0.1, 0.1, 4.0), (signe * 9.5, y, SOL + 2.0))

    # Arche au-delà du bout du highway, avec ses spots.
    for cote, signe in (("L", -1), ("R", 1)):
        pave(f"Dark_Truss_{cote}", (0.4, 0.4, 7.0), (signe * 7.0, 24.0, SOL + 3.5))
    pave("Dark_TrussBeam", (14.4, 0.4, 0.4), (0.0, 24.0, SOL + 7.0))
    for i, x in enumerate((-5.0, -2.5, 0.0, 2.5, 5.0)):
        disque(f"Neon_Spot_{i}", 0.25, 0.1, (x, 23.7, SOL + 6.7), cotes=12)
