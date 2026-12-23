# Art pipeline: scripted Blender, glTF, emissive low-poly in URP

Each asset of the game (highway, turntable, set) is a `.blend` in `art/`, produced by a script run through the Blender MCP, or by `blender --background --python` when the MCP is not available. An export script, committed alongside, writes the glTF into `unity/Assets/Art/`, with 1 unit = 1 m, the Y axis up and the prefixes `SM_` (mesh), `M_` (material) and `T_` (texture). Unity imports this glTF. URP materials are created in Unity from the theme's palette, and are not taken from the Blender materials.

The style is neon low-poly: dark surfaces, coloured emissives and bloom, with few textures. This style can be produced by script, stays light in 4K, and lets themes change the colours without remaking the assets.

**Rejected alternatives:**
- **Modelling by hand**: the agent cannot validate a render by eye, whereas a script can be replayed and reread.
- **3D generators or asset libraries**: they cost money to use, their licences have to be checked, and their style is not under control.
- **FBX**: a proprietary format, less well read by scripts.
- **Semi-realistic PBR style**: it needs heavy textures, hard to produce by script and costly in 4K.

This choice is hard to undo. Changing format, style or tool means remaking all the assets and their materials.

Source: PRD M8 grill (2026-11-30).

**Implementation (M8, #196 to #200)**:
- The scripts are in `tools/blender/`, not next to the `.blend` files, which LFS would make unreadable in a diff.
- The export goes to `unity/Assets/Art/Resources/<Catégorie>/`, for loading through `Resources.Load`.
- `build_asset.py` rotates the root objects by 180° around Z before export, to compensate for the X inversion at import.
- Unity imports the glTF through glTFast (`com.unity.cloud.gltfast`).

**Amendment of 2026-12-07 (ADR 0013)**: Blender and glTF stay. The export targets the web front end, and the materials are recreated in Three.js from the theme's palette.

**Amendment of 2026-12-07 (M14 grill)**: `tools/build-art.ps1` exports the `.glb` files to `web/public/art/<Catégorie>/`, where they are served as they are and loaded by their path, so that a Skin can replace them Skin Part by Skin Part. These `.glb` files are committed without LFS: they are small (567 KB for 30 files), and on a public repository every clone would consume the LFS bandwidth quota. The `.blend` files in `art/` stay in LFS. The 180° rotation in `build_asset.py` compensated for Unity's import: it is reviewed for Three.js.

**Implementation (M14, #270)**:
- The 180° rotation is kept: with it, Three.js sees the player's right as +X, up as +Y and the horizon as −Z, its convention. A point of the Unity scene (X, Y, Z) reads there as (X, Y, −Z). The tests of the direction of `SM_Chevron` and `SM_NoteScratch` (`web/tests/art-assets.test.ts`) check it.
- The export no longer carries UVs: no asset has a texture, and the bevel made the UVs vary by one ULP from one export to the next. Without them, `tools/build-art.ps1` regenerates `web/public/art/` identically.
- The neon materials (`web/src/art/neon.ts`) and the bloom (`web/src/art/bloom.ts`) carry `NeonMaterial`, `NeonSlots` and `NeonPostProcess`.

**Amendment of 2026-12-22 (ADR 0022)**: the pipeline stays for Notes, Zones, icons and Euphoria gates. The Wires and the Hit Line are drawn by code, the booth and the turntable leave the game, and Skins are given up.
