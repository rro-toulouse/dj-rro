"""Marqueur du Crossfader (docs/art/notes.md §1.7) : la position du Crossfader du joueur.

La petite barre de la maquette « Cordes », de 0,24 × 0,05 × 0,06 m, qui glisse sur son rail devant la
ligne de frappe. Un matériau repère, peint d'un bloc. Pivot au centre.
"""

import bpy

import rro_bpy

CATEGORY = "Highway"
NAME = "SM_Crossfader"

LARGEUR, HAUTEUR, PROFONDEUR = 0.24, 0.05, 0.06


def build():
    bpy.ops.mesh.primitive_cube_add(size=1)
    barre = bpy.context.active_object
    barre.scale = (LARGEUR, PROFONDEUR, HAUTEUR)
    bpy.ops.object.transform_apply(scale=True)
    rro_bpy.nommer(barre, NAME)
    rro_bpy.materiau_repere(barre, "M_Crossfader")
