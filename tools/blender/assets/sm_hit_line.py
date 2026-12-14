"""Ligne de frappe du highway (PRD M8, #185) : premier asset du pipeline d'art.

Une barre biseautée de 3,2 m (trois Lanes espacées de 1 m, avec une marge), 3 cm de haut et 8 cm
de profondeur, les mêmes dimensions que la ligne de frappe de M7b. Le matériau M_HitLine n'est
qu'un repère : le front web peint la ligne selon le thème (ADR 0011).
"""

import bpy

CATEGORY = "Highway"
NAME = "SM_HitLine"

LARGEUR = 3.2      # X
PROFONDEUR = 0.08  # Y (Blender), Z dans le repère des fiches
HAUTEUR = 0.03     # Z (Blender), Y dans le repère des fiches
BISEAU = 0.006


def build():
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0, 0.0, 0.0))
    barre = bpy.context.active_object
    barre.name = NAME
    barre.data.name = NAME
    barre.scale = (LARGEUR, PROFONDEUR, HAUTEUR)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)

    biseau = barre.modifiers.new("Biseau", "BEVEL")
    biseau.width = BISEAU
    biseau.segments = 2
    biseau.limit_method = "ANGLE"

    materiau = bpy.data.materials.new("M_HitLine")
    materiau.use_nodes = True
    bsdf = next(n for n in materiau.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (0.02, 0.02, 0.03, 1.0)
    bsdf.inputs["Emission Color"].default_value = (1.0, 1.0, 1.0, 1.0)
    bsdf.inputs["Emission Strength"].default_value = 4.0
    barre.data.materials.append(materiau)
