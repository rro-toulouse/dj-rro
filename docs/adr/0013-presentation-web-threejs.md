# Web presentation in Three.js: Unity is abandoned

The presentation leaves Unity for a web application:
- **Scene**: Vite, TypeScript and Three.js (highway, turntables, set).
- **Menus**: Svelte 5 (library, playlists, settings, import), in DOM above the canvas.

It stays a thin layer above the engine and the Judge, both in WASM (ADR 0014, ADR 0015). The same build serves on localhost from a container and online (ADR 0016).

**Transition**: Unity stays in the repo until a Mix plays from start to end on the web, with the keyboard and with both turntables. It is then removed in a single PR, together with the FFI crate, `dotnet/` and the Unity scripts in `tools/`. The README and `CLAUDE.md` are rewritten in the same PR.

**Art**: the Blender → glTF pipeline (ADR 0011) stays. The export targets the web front end's asset folder, and the materials are recreated in Three.js from the theme's palette, as they were in URP. The `.glb` files already produced are reused as they are.

**Tests**: the EditMode and PlayMode tests are replaced by:
- Vitest for the TS logic: input mapping, saving, i18n, skin manifest;
- Playwright in headless Chrome for the end-to-end smoke test: a Mix loads, audio comes out, the score is displayed.

Renders are still validated by eye, under the `manuel` label.

**Rejected alternatives:**
- **Keeping Unity alongside the web**: every feature would have to be done twice.
- **Unity's WebGL build**: it is heavy to load, imposes a Unity licence on contributors, and the native Rust plugin does not load in it as it is.
- **Menus drawn in the canvas**: a lot of in-house code for standard screens.

This choice is hard to undo: scenes, interface and tests are rewritten.

Supersedes ADR 0010, as well as the Unity and C API part of ADR 0007.

Source: grill of the web port and publication (2026-12-07).

**Amendment of 2026-12-22 (ADR 0022)**: the turntables and the set leave the scene, and there is no Skin, so no skin manifest to test.
