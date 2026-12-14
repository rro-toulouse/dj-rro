"""Marqueur du Crossfader sur la ligne de frappe (PRD M8, #187).

Une gemme low-poly (icosphère sans subdivision) de 1 m de diamètre, centrée : les dimensions de la
sphère de M7b.
"""

import bpy

import rro_bpy

CATEGORY = "Highway"
NAME = "SM_Crossfader"


def build():
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=0.5)
    gemme = bpy.context.active_object
    rro_bpy.nommer(gemme, NAME)
    rro_bpy.materiau_repere(gemme, "M_Crossfader")
