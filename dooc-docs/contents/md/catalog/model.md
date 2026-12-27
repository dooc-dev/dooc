Drag the marker to orbit, scroll to zoom, or select an axis for a straight-on view. Double-click to reset the camera.

![](dooc-docs/contents/catalog/model/marker.obj)

## From coordinates to faces

The five `v` lines set the positions and colors. The `f` lines join them into faces. In the editor, change the fifth vertex's height from `1.5` to `2` to raise the peak.

![](dooc-docs/contents/catalog/model/marker.obj#L1-L13)

## A glTF scene

Press **Play** to spin the turbine. Use **Animation settings** to change playback speed or drag the slider to inspect a rotation. Expand **Rotor** and select **Blade A**. The three blades share one mesh in the file. Each blade has its own transform, so you can hide one and watch the others turn.

![Wind turbine with an animated rotor and three blades](dooc-docs/contents/catalog/model/turbine.gltf)

For models with multiple nodes the tree follows the scene loaded by the 3D viewer. Select a part in the model to reveal its row, or choose **Isolate** to see a branch on its own. **Reset** restores visibility. Double-click the model to return to the opening camera angle.

## More scenes

Explore the [inspection gantry in Blender](dooc-docs/contents/md/catalog/blend.md) to see how its 149 parts are grouped. Switch between collections and transform parents to follow the probe assembly.
