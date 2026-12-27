import type { AnimationItem, LottiePlayer } from "lottie-web";
// The light canvas build does not include the expression evaluator.
import lottie from "lottie-web/build/player/lottie_light_canvas.js";
import { createPlaybackControls, MEDIA_CONTROLS_CSS } from "../media-controls.js";
import { ArtworkViewer, artworkStyle, backgrounds, part } from "./artwork.js";
import { matchesLottie, openLottie } from "./lottie/document.js";
import { inspectorStyle, showLayers } from "./lottie/inspector.js";
import { readLayers } from "./lottie/layers.js";

// The published light bundle is CommonJS, but its declaration describes an ESM default.
const player = lottie as unknown as LottiePlayer;

const controls = `
<style>
  ${artworkStyle}
  ${inspectorStyle}
  .frame{position:relative;display:flex;flex-direction:column;flex-grow:1;min-height:0}
  .stage{flex-grow:1;overflow:hidden}
  nav{flex-wrap:nowrap;padding:4px 8px}
  nav .video-player{flex:1}
  nav .video-controls button{min-height:0}
  nav .video-time{min-width:9ch;text-align:center}
  nav select{max-width:min(24%,18ch)}
  .stage:not([hidden]) + output:not(:empty){position:absolute;inset:0;display:grid;place-items:center;background:var(--doc-bg-2,Canvas);color:var(--doc-fg-2,CanvasText)}
  section{position:relative;display:flex;flex-direction:column}
  /* In a bounded preview the stage grows into the space left by the controls. */
  @container inline-preview (height > 0px){
    section{min-height:100%}
    .stage{height:120px}
  }
  @container inline-preview (max-width:480px){
    .layers{--row:clamp(80px,18cqh,155px)}
  }
  @container(max-width:580px){
    nav{flex-wrap:wrap;gap:4px;padding-bottom:8px}
    nav .video-player{flex-basis:100%}
    nav select{flex:1 1 112px;max-width:100%}
  }
  @container(max-width:260px){
    nav .video-controls .video-seek{order:-1;flex-basis:100%}
  }
  ${MEDIA_CONTROLS_CSS}
</style>
<section>
  <div class="frame">
    <div class="stage" role="img" aria-label="Animation preview"></div>
    <output role="status"></output>
  </div>
  <nav aria-label="Lottie playback">
    <div class="video-player"></div>
    <select aria-label="Animation" hidden></select>
    ${backgrounds}
  </nav>
  <div class="layers" hidden></div>
</section>`;

export default class LottieViewer extends ArtworkViewer {
    readonly kind = "lottie";
    static matches = matchesLottie;

    async mount(root: ShadowRoot, signal: AbortSignal) {
        const archive = await openLottie(this.file, signal);
        if (signal.aborted) return;
        root.innerHTML = controls;
        const stage = part(root, ".stage");
        const panel = part(root, ".layers");
        const status = part(root, "output");
        const menu = part<HTMLSelectElement>(root, '[aria-label="Animation"]');
        const playback = createPlaybackControls(part(root, ".video-player"), {
            settingsLabel: "Animation settings",
            seekLabel: "Frame",
            step: "1",
            signal,
        });
        const { play, seek: range, speed, time, button, icon } = playback;
        const previous = button("Previous frame", icon('<path d="M5 5v14M18 5 8 12l10 7Z"/>'));
        const next = button("Next frame", icon('<path d="M19 5v14M6 5l10 7-10 7Z"/>'));
        play.before(previous);
        play.after(next);
        document.addEventListener(
            "docs:ui-language",
            () => {
                playback.name(previous, "Previous frame");
                playback.name(next, "Next frame");
            },
            { signal },
        );
        const rendererSettings = {
            dpr: Math.min(devicePixelRatio, 2),
            runExpressions: false,
            clearCanvas: false,
        };
        let animation: AnimationItem | undefined;
        let timer: number | undefined;
        const update = () => {
            const current = Math.floor(animation?.currentFrame ?? 0);
            const last = Math.max(0, (animation?.totalFrames ?? 0) - 1);
            const loaded = !!animation?.isLoaded;
            previous.disabled = !loaded || current === 0;
            next.disabled = !loaded || current >= last;
            playback.update(
                animation?.isPaused ?? true,
                current,
                last,
                loaded ? `${current + 1} / ${last + 1}` : "",
                !loaded || last === 0,
            );
            if (loaded) {
                clearTimeout(timer);
                status.textContent = "";
            }
        };
        const dispose = () => {
            clearTimeout(timer);
            animation?.destroy();
            time.removeAttribute("title");
            stage.replaceChildren();
            panel.hidden = true;
            panel.replaceChildren();
            animation = undefined;
        };
        const fail = (message: string) => {
            dispose();
            stage.hidden = true;
            status.classList.add("error");
            status.textContent = message;
            update();
        };
        const load = () => {
            dispose();
            stage.hidden = false;
            status.classList.remove("error");
            try {
                const data = archive.load(menu.value);
                const layers = readLayers(data);
                const name = typeof data.nm === "string" && data.nm ? data.nm : menu.value;
                showLayers(panel, layers, name.slice(0, 256), data.fr);
                time.title = `${data.w} × ${data.h} · ${data.fr} fps`;
                animation = player.loadAnimation({
                    container: stage,
                    renderer: "canvas",
                    autoplay: false,
                    loop: true,
                    animationData: data,
                    rendererSettings,
                });
                animation.setSubframe(false);
                animation.setSpeed(speed.valueAsNumber);
                // Use native save/restore. The player's internal style cache retains stale
                // stroke and fill colors when a resize resets the canvas context.
                const context = stage.querySelector("canvas")?.getContext("2d");
                animation.addEventListener("enterFrame", () => {
                    context?.clearRect(0, 0, data.w, data.h);
                    update();
                });
                animation.addEventListener("DOMLoaded", update);
                animation.addEventListener("error", () => fail("Cannot render this animation."));
                if (!animation.isLoaded) {
                    status.textContent = "Loading frames…";
                    timer = window.setTimeout(() => fail("Cannot load animation frames."), 8000);
                }
                update();
            } catch (error) {
                fail(error instanceof Error ? error.message : "Cannot open this animation.");
            }
        };
        const seek = (position: number) => {
            animation?.goToAndStop(position, true);
            update();
        };
        previous.onclick = () => seek(range.valueAsNumber - 1);
        next.onclick = () => seek(range.valueAsNumber + 1);
        range.oninput = () => seek(range.valueAsNumber);
        speed.oninput = () => animation?.setSpeed(speed.valueAsNumber);
        play.onclick = () => {
            animation?.togglePause();
            update();
        };
        for (const name of archive.names) menu.add(new Option(name, name));
        menu.hidden = archive.names.length < 2;
        menu.onchange = load;
        const resize = new ResizeObserver(() => animation?.resize());
        resize.observe(stage);
        signal.addEventListener("abort", () => {
            resize.disconnect();
            dispose();
        });
        document.addEventListener(
            "visibilitychange",
            () => {
                if (document.hidden) {
                    animation?.pause();
                    update();
                }
            },
            { signal },
        );
        load();
    }
}
