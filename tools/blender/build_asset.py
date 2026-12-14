"""Construit un asset du jeu dans Blender, l'enregistre et l'exporte en glTF (ADR 0011).

Usage, depuis la racine du dépôt (tools/build-art.ps1 le lance pour chaque asset) :
    blender --background --factory-startup --python tools/blender/build_asset.py -- <asset>

<asset> est un module de tools/blender/assets/ (par exemple sm_hit_line). Il définit :
    CATEGORY : sous-dossier (Highway, Turntable, Booth...) ;
    NAME     : nom de l'asset, préfixé SM_ ;
    build()  : crée les objets dans la scène vide, en mètres, Z vers le haut, X vers la droite du
               joueur et +Y loin de lui (vers le bout du highway).

Le script écrit art/<CATEGORY>/<NAME>.blend et web/public/art/<CATEGORY>/<NAME>.glb : le front
web sert le .glb tel quel et le charge par son chemin (ADR 0011, amendement de M14). L'export
convertit en Y vers le haut (convention glTF) et applique les modificateurs.
"""

import importlib
import math
import os
import sys

import bpy
from mathutils import Matrix

RACINE = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))


def arguments():
    if "--" not in sys.argv:
        raise SystemExit("usage : blender --background --python build_asset.py -- <asset>")
    args = sys.argv[sys.argv.index("--") + 1:]
    if len(args) != 1:
        raise SystemExit("un seul asset attendu, par exemple sm_hit_line")
    return args[0]


def orienter():
    """Tourne les objets racines de 180° autour de Z, sans toucher à leurs pivots.

    Les scripts d'assets écrivent leurs points du repère des fiches (X, Y, Z) en (−X, −Z, Y) (rro_bpy.blender).
    Après ce demi-tour et l'export en Y vers le haut, le glTF porte (X, Y, −Z) : Three.js, qui le
    lit sans conversion, voit la droite du joueur en +X, le haut en +Y et l'horizon en −Z, sa
    convention (la caméra regarde vers −Z). Vérifié au chargement par web/tests/art-assets.test.ts.
    La géométrie reste celle des .glb de M8 et M9.
    """
    demi_tour = Matrix.Rotation(math.pi, 4, "Z")
    for objet in bpy.data.objects:
        if objet.parent is None:
            objet.matrix_world = demi_tour @ objet.matrix_world


def anonymiser():
    """Retire du .blend les chemins du poste avant son enregistrement (PRD M20, ticket 6).

    Le dépôt est public : un .blend ne porte que des chemins relatifs (« // »), testé par
    web/tests/outils/depot.test.ts. Les chemins des données passent en relatif ; le navigateur de
    fichiers de l'espace Shading de la configuration d'usine pointe sur les Documents de
    l'utilisateur, et la sortie du rendu sur /tmp. Blender n'enregistre aucun nom d'auteur hors des
    assets marqués (asset_data.author), qu'on vide s'il y en a.
    """
    bpy.ops.file.make_paths_relative()
    for scene in bpy.data.scenes:
        scene.render.filepath = "//"
    for ecran in bpy.data.screens:
        for zone in ecran.areas:
            for espace in zone.spaces:
                if espace.type == "FILE_BROWSER" and espace.params is not None:
                    espace.params.directory = b"//"
    for collection in (bpy.data.objects, bpy.data.meshes, bpy.data.materials, bpy.data.collections):
        for donnee in collection:
            if donnee.asset_data is not None:
                donnee.asset_data.author = ""


def main():
    nom = arguments()
    sys.path.insert(0, os.path.dirname(__file__))
    sys.path.insert(0, os.path.join(os.path.dirname(__file__), "assets"))
    module = importlib.import_module(nom)

    bpy.ops.wm.read_factory_settings(use_empty=True)
    module.build()
    orienter()

    blend = os.path.join(RACINE, "art", module.CATEGORY, module.NAME + ".blend")
    glb = os.path.join(RACINE, "web", "public", "art", module.CATEGORY, module.NAME + ".glb")
    os.makedirs(os.path.dirname(blend), exist_ok=True)
    os.makedirs(os.path.dirname(glb), exist_ok=True)

    bpy.ops.wm.save_as_mainfile(filepath=blend, compress=True, relative_remap=True)
    # make_paths_relative demande un fichier enregistré : on anonymise, puis on réenregistre.
    anonymiser()
    bpy.ops.wm.save_as_mainfile(filepath=blend, compress=True, relative_remap=True)
    bpy.ops.export_scene.gltf(
        filepath=glb,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_materials="EXPORT",
        # Sans UV : aucun asset n'a de texture, et le biseau fait varier les UV d'un ULP d'un
        # export à l'autre (SM_Lane, SM_Turntable...), même sur un seul fil. Sans elles, le .glb
        # sort identique à chaque fois.
        export_texcoords=False,
        export_cameras=False,
        export_lights=False,
    )
    print(f"asset {module.NAME} : {os.path.relpath(blend, RACINE)} et {os.path.relpath(glb, RACINE)}")


if __name__ == "__main__":
    main()
