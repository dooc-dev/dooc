import { startNavLoading } from "../../packages/frontend/src/nav-loading.ts";

window.testNavLoading = async () => {
    const assert = (condition, message) => {
        if (!condition) throw new Error(message);
    };
    const link = document.querySelector("#site-title.cur, #nav-groups .nav-row > a.cur");
    const label = link.querySelector(".nav-label") ?? link;
    const position = () => parseFloat(getComputedStyle(label).getPropertyValue("--nav-progress"));
    const measure = Range.prototype.getBoundingClientRect;
    let measurements = 0;
    Range.prototype.getBoundingClientRect = function () {
        measurements++;
        return measure.call(this);
    };
    const controller = new AbortController();
    try {
        const loading = startNavLoading(controller.signal);
        const initial = label.getAnimations()[0];
        await initial.ready;
        initial.pause();
        const duration = Number(initial.effect.getTiming().duration);
        const checkpoints = [0, 0.25, 0.5, 0.75, 1].map((fraction) => {
            initial.currentTime = duration * fraction;
            return position();
        });
        const steps = checkpoints.slice(1).map((value, index) => value - checkpoints[index]);
        assert(
            steps.every((step, index) => step > 0 && (!index || step < steps[index - 1])),
            "The estimate slows smoothly instead of stopping at a constant speed",
        );
        initial.currentTime = duration / 4;
        const beforeLateBytes = position();
        loading.update(10, 100);
        loading.update(10, 100);
        loading.update(5, 100);
        loading.update(20);
        assert(label.getAnimations()[0] === initial, "Late or duplicate bytes must keep motion");
        assert(position() === beforeLateBytes, "Late bytes must not move the fill backward");

        const sample = (animation, time) => {
            animation.pause();
            animation.currentTime = time;
            return position();
        };
        const retarget = async (update, time) => {
            const previous = label.getAnimations()[0];
            await previous.ready;
            const before = sample(previous, time - 1);
            const atUpdate = sample(previous, time);
            const incoming = atUpdate - before;
            update();
            const next = label.getAnimations()[0];
            assert(next && next !== previous, "Forward progress retargets the active animation");
            await next.ready;
            const start = sample(next, 0);
            const outgoing = sample(next, 1) - start;
            assert(Math.abs(start - atUpdate) < 0.01, "Retargeting preserves visible position");
            assert(
                Math.abs(outgoing - incoming) < Math.max(0.005, incoming * 0.05),
                `Retargeting preserves velocity: ${incoming} -> ${outgoing}`,
            );
            assert(label.getAnimations().length === 1, "Only one fill animation may run");
            return next;
        };
        await retarget(() => loading.update(80, 100), duration / 4);
        const transfer = await retarget(() => loading.update(90, 100), 60);
        loading.update(90, 100);
        loading.update(70, 100);
        assert(label.getAnimations()[0] === transfer, "Repeated bytes do not restart easing");
        const finishing = await retarget(() => loading.finish(true), 60);
        assert(!link.hasAttribute("aria-busy"), "Rendering clears busy state before easing ends");
        finishing.finish();
        await finishing.finished;
        assert(label.dataset.navLoading === "complete", "Successful rendering completes the fill");
        assert(measurements === 1, `Measure text once per navigation, received ${measurements}`);
    } finally {
        controller.abort();
        Range.prototype.getBoundingClientRect = measure;
    }
    assert(!label.hasAttribute("data-nav-loading"), "Cancellation clears loading state");
    assert(label.getAnimations().length === 0, "Cancellation clears the animation");
    for (const aborted of [false, true]) {
        const failure = new AbortController();
        if (aborted) failure.abort();
        const loading = startNavLoading(failure.signal);
        loading.finish();
        assert(!link.hasAttribute("aria-busy"), "Failure and pre-aborted loads clear busy state");
        assert(!label.hasAttribute("data-nav-loading"), "Failure never shows completion");
        assert(label.getAnimations().length === 0, "Failure leaves no animation");
    }
};
