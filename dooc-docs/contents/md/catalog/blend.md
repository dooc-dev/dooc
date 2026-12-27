This three-axis inspection gantry has 149 mesh objects. The red probe tip sits above a machined ring on the fixture plate. Select a part in the model to find it in the tree, then drag to view it from another angle.

![Inspection gantry with a vertical probe, linear guides and a machined ring](dooc-docs/contents/catalog/model/gantry.blend)

## Collections

Expand **Measuring head › Touch probe** and choose **Probe housing**. Its material is **Amber**. Choose **Isolate** to inspect its stepped profile, then **Reset** to return to the assembly.

The **Ruby tip** belongs to both **Touch probe** and **Calibration**. Hide **Measuring head** with the eye button and the red tip stays in view. Hide **Calibration** as well and it disappears. The counter counts each surface once.

## Parents

Choose **Reset**, select **Probe housing** and switch to **Parents**. Expand **Probe housing › Steel collar**. Turn on **Protective sleeve** to cover the stylus.

The sleeve inherits its position from the collar even though they belong to different collections. Hiding the collar leaves the sleeve in place. To examine both together, turn the collar back on, select it and choose **Isolate**.

## What the preview reads

The tree follows the active scene and view layer. Cameras, empties, excluded collections and linked items can appear in the tree even when they have no surface to draw. The tree shows up to 10,000 entries and 64 levels of nesting. The hierarchy button beside **Grid** hides or restores the tree.

The 3D preview shows meshes at rest with object transforms and basic material colors. **Play** rotates the preview. Blender animation, scene lighting, textures, linked resources and scripts are skipped. Procedural surfaces and modifiers can differ from Blender's render.

All controls affect this preview only. To change the scene or save a different visibility state, edit the original `.blend` in Blender.
