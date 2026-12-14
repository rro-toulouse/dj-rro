# Unity project in Unity 6 (6000.6.10f1) with URP

The `unity/` project is created with Unity 6000.6.10f1, the version installed on the development machine, and the URP render pipeline. The number is pinned in `ProjectVersion.txt`. HDRP was ruled out: it is heavier to set up and to run, and none of its specific features are needed. The Built-in Render Pipeline was ruled out too, as it is end-of-life. URP is enough for the 4K target of the highway and the DJ booth (M8). This choice is hard to undo: changing pipeline once the assets, materials and shaders are in place means migrating all of them. If M8 shows that URP cannot meet the visual target, a new ADR will be needed.

Source: PRD M0 grill (2026-11-24).

**Superseded on 2026-12-07 by ADR 0013**: the presentation moves to Three.js in the browser, and Unity is removed once the game is playable on the web.
