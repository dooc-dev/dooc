The animation opens automatically. Play it to see the planets move, then pause and scrub through the frames. Choose **JSON** to inspect the keyframes, then **Lottie** to return to the animation. The `fr`, `ip` and `op` values set the frame rate and the bounds of the timeline.

![Orbit animation source](dooc-docs/contents/catalog/lottie/orbit.json)

Expand **Planets** and **Inner orbit** in the layer list, then select **Trail 1**. Its parent is **Planet 1**. In the source, the `refId` on each composition layer points to an entry in `assets`. The `parent` on **Trail 1** points to **Planet 1** by its `ind` inside that same composition.

Compare the same animation in a [dotLottie package](dooc-docs/contents/md/catalog/lottie.md).
