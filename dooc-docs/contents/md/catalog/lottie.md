Press **Play** to watch three planets orbit the sun. Open **Animation settings** and adjust **Playback speed** from 1× to 5×. Select **Retrograde** to reverse the orbits and change the colors. The second animation keeps your speed setting.

Use **Previous frame**, **Next frame** or the **Frame** slider to pause and inspect any of the 120 frames. With the slider focused, the arrow keys move one frame at a time.

![Two four-second animations in a dotLottie archive](dooc-docs/contents/catalog/lottie/orbit.lottie)

## Inspect the layers

Under **Layers**, expand **Planets** and then **Inner orbit**. Choose **Trail 1** to see the small dot's timing and follow its **Parent** link to **Planet 1**. The dot inherits the rotation of its parent and stays the same distance behind it throughout the animation.

The list keeps each composition's original layer order. An arrow opens a nested composition. The **In / out** values use the frame numbers inside that composition. A layer that starts at 0 and ends at 120 is present on frames 0 through 119.

## JSON source

The same orbit is stored as plain JSON below. Choose **JSON** to read the keyframes and **Lottie** to return to the preview. To change the animation, edit the JSON source.

![Orbit animation source](dooc-docs/contents/catalog/lottie/orbit.json)

The viewer plays local animations without running expressions or loading external files. Embed raster images or include them in the archive. Archive themes and state machines are not applied. Each animation can contain up to 16 MiB of JSON. Archives can contain up to 1,024 entries and 64 MiB of unpacked data.

The viewer checks up to 4,096 layer instances, 24 nested compositions and 64 parent links per layer. Each use of a shared composition counts separately.
