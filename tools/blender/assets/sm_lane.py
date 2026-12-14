"""Plaque des pistes et des Zones du highway (PRD M8, #187).

Un pavé unité de 1 m, centré, aux arêtes légèrement biseautées : HighwayView le met à l'échelle de
la piste (largeur de Lane, épaisseur, longueur du highway), comme le cube de M7b.
"""

import bpy

import rro_bpy

CATEGORY = "Highway"
NAME = "SM_Lane"


def build():
    bpy.ops.mesh.primitive_cube_add(size=1.0)
    plaque = bpy.context.active_object
    rro_bpy.nommer(plaque, NAME)
    rro_bpy.biseauter(plaque, 0.03, segments=1)
    rro_bpy.materiau_repere(plaque, "M_Lane")
