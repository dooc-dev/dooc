import { fileExtension } from "../../../engine/src/core/files.js";
import { MEDIA_CONTROLS_CSS } from "../media-controls.js";
import { mountVideos } from "../video-ui.js";
import { hasOggVideo, waveformPath } from "./audio-data.js";
import { viewerTheme } from "./theme.js";

const types: Record<string, string> = {
    mp3: "audio/mpeg",
    wav: "audio/wav",
    m4a: "audio/mp4",
    ogg: "audio/ogg",
    oga: "audio/ogg",
    aac: "audio/aac",
    flac: "audio/flac",
};

const layout = `
<style>
  ${viewerTheme}
  ${MEDIA_CONTROLS_CSS}
  :host{display:block;min-width:0}
  section{--accent:var(--doc-accent,LinkText);--rule:var(--doc-border,color-mix(in srgb,currentColor 16%,transparent));
    color:var(--doc-fg,CanvasText);background:var(--doc-panel,Canvas);border:1px solid var(--rule);
    border-radius:12px;padding:12px;font:13px/1.5 system-ui,sans-serif;font-variant-numeric:tabular-nums}
  *{box-sizing:border-box}
  [hidden],output:empty{display:none}
  video{max-height:70vh;color-scheme:inherit}
  output{display:block;padding:6px 4px 0;color:var(--doc-fg-2,inherit);overflow-wrap:anywhere}
  output.error{color:var(--doc-danger,inherit)}
  .wave{height:82px;position:relative;isolation:isolate;background:var(--doc-bg-2,color-mix(in srgb,currentColor 4%,transparent));
    border-radius:6px;overflow:hidden;direction:ltr}
  nav :focus-visible,.wave:has(:focus-visible){outline:2px solid var(--accent);outline-offset:2px}
  .wave svg,.wave input,.wave::before,.wave::after{position:absolute;inset:0;width:100%;height:100%;margin:0}
  .wave::before,.wave::after{content:"";pointer-events:none}
  .wave::before{left:var(--start,0%);right:calc(100% - var(--end,100%));width:auto}
  .wave.marked::before{background:color-mix(in srgb,var(--accent) 12%,transparent);border-inline:1px solid var(--accent)}
  .wave::after{width:0;left:clamp(0%,var(--time,0%),100% - 2px);border-left:2px solid var(--accent)}
  .wave svg{fill:none;stroke-width:2;stroke:currentColor}
  .peaks{opacity:.38}
  .played{stroke:var(--accent);clip-path:inset(0 calc(100% - var(--time,0%)) 0 0)}
  .wave input{opacity:0;cursor:pointer}
  nav{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin:10px 0}
  nav button{border:1px solid var(--rule);border-radius:7px;color:inherit;background:none;cursor:pointer;padding:5px 10px;font:inherit}
  nav button:enabled:hover,nav button[aria-pressed=true]{color:var(--accent);border-color:currentColor}
  nav button[aria-pressed=true]{background:color-mix(in srgb,var(--accent) 10%,transparent)}
  nav button:disabled{opacity:.45;cursor:default}
  time{margin-inline:auto 3px;font-size:12px;white-space:nowrap}
  @media (forced-colors: active) {
    /* Native media icons must follow the forced palette even in a manually themed pane. */
    video{color-scheme:light dark}
    .peaks{opacity:1;stroke:GrayText;stroke-width:1}
    .played{stroke:Highlight}
    nav button:disabled{opacity:1;color:GrayText}
    nav button[aria-pressed=true]{color:ButtonText;background:ButtonFace;border-color:Highlight;text-decoration:underline}
  }
</style>
<section>
  <div class="wave" hidden>
    <svg viewBox="0 0 960 100" preserveAspectRatio="none" aria-hidden="true"><path class="peaks"/><path class="played"/></svg>
    <input type="range" min="0" value="0" step="0.01" aria-label="Waveform position">
  </div>
  <nav aria-label="Loop selection" hidden>
    <button type="button" class="start" title="Set loop start at current time">Set start</button>
    <button type="button" class="end" title="Set loop end at current time">Set end</button>
    <button type="button" class="loop" aria-pressed="false">Loop</button>
    <button type="button" class="clear" title="Clear loop selection">Reset</button>
    <time dir="ltr"></time>
  </nav>
  <output role="status">Loading audio…</output>
</section>`;

function clock(seconds: number) {
    const ticks = Math.round(seconds * 100);
    return `${Math.floor(ticks / 6000)}:${((ticks % 6000) / 100).toFixed(2).padStart(5, "0")}`;
}

function enableSeeking(root: ShadowRoot, audio: HTMLAudioElement, signal: AbortSignal) {
    const wave = root.querySelector<HTMLElement>(".wave");
    const seek = wave?.querySelector("input");
    const nav = root.querySelector("nav");
    const time = root.querySelector("time");
    const start = root.querySelector<HTMLButtonElement>(".start");
    const end = root.querySelector<HTMLButtonElement>(".end");
    const loop = root.querySelector<HTMLButtonElement>(".loop");
    const clear = root.querySelector<HTMLButtonElement>(".clear");
    if (!wave || !seek || !nav || !time || !start || !end || !loop || !clear) return;
    nav.hidden = false;
    let from = 0;
    let to = audio.duration;
    let repeat = false;
    let frame = 0;
    const update = () => {
        const current = audio.currentTime;
        seek.max = String(audio.duration);
        seek.valueAsNumber = current;
        seek.setAttribute("aria-valuetext", clock(current));
        wave.style.setProperty("--time", `${(100 * current) / audio.duration}%`);
        wave.style.setProperty("--start", `${(100 * from) / audio.duration}%`);
        wave.style.setProperty("--end", `${(100 * to) / audio.duration}%`);
        wave.classList.toggle("marked", from > 0 || to < audio.duration);
        start.disabled = to - current < 0.05;
        end.disabled = current - from < 0.05;
        loop.setAttribute("aria-pressed", String(repeat));
        clear.disabled = !repeat && from === 0 && to === audio.duration;
        time.textContent = `${clock(from)} – ${clock(to)}`;
    };
    const tick = () => {
        if (!audio.paused && repeat && audio.currentTime >= to) audio.currentTime = from;
        wave.style.setProperty("--time", `${(100 * audio.currentTime) / audio.duration}%`);
        frame = requestAnimationFrame(tick);
    };
    const stop = () => cancelAnimationFrame(frame);
    signal.addEventListener("abort", stop);
    const play = () => {
        stop();
        if (repeat && (audio.currentTime < from || audio.currentTime >= to))
            audio.currentTime = from;
        tick();
    };
    audio.addEventListener("play", play, { signal });
    audio.addEventListener("pause", stop, { signal });
    audio.addEventListener("timeupdate", update, { signal });
    audio.addEventListener(
        "ended",
        () => {
            if (!repeat) return;
            audio.currentTime = from;
            void audio.play().catch(() => {
                repeat = false;
                update();
            });
        },
        { signal },
    );
    seek.oninput = () => {
        audio.currentTime = seek.valueAsNumber;
        update();
    };
    start.onclick = () => {
        from = audio.currentTime;
        update();
    };
    end.onclick = () => {
        to = audio.currentTime;
        update();
    };
    loop.onclick = () => {
        repeat = !repeat;
        if (repeat && (audio.currentTime < from || audio.currentTime >= to))
            audio.currentTime = from;
        update();
    };
    clear.onclick = () => {
        from = 0;
        to = audio.duration;
        repeat = false;
        update();
    };
    if (!audio.paused) play();
    update();
}

export default class AudioViewer extends HTMLElement {
    declare file: File;
    private controller?: AbortController;

    async connectedCallback() {
        const root = this.shadowRoot || this.attachShadow({ mode: "open" });
        root.innerHTML = layout;
        const output = root.querySelector("output");
        const wave = root.querySelector<HTMLElement>(".wave");
        const nav = root.querySelector("nav");
        if (!output || !wave || !nav) return;
        this.controller = new AbortController();
        const { signal } = this.controller;
        const file = this.file;
        const extension = fileExtension(file.name);
        try {
            const isVideo =
                extension === "ogg" &&
                hasOggVideo(new Uint8Array(await file.slice(0, 65536).arrayBuffer()));
            if (signal.aborted) return;
            const media = document.createElement(isVideo ? "video" : "audio");
            const mime = isVideo ? "video/ogg" : (types[extension] ?? file.type);
            const url = URL.createObjectURL(file.slice(0, file.size, mime));
            signal.addEventListener("abort", () => {
                media.pause();
                media.removeAttribute("src");
                media.load();
                URL.revokeObjectURL(url);
            });
            media.preload = "metadata";
            media.setAttribute("controlslist", "nodownload");
            media.setAttribute("aria-label", isVideo ? "Video preview" : "Audio preview");
            if (isVideo) media.setAttribute("playsinline", "");
            media.addEventListener(
                "error",
                () => {
                    // The shared player supplies the localized playback error.
                    output.textContent = "";
                    wave.hidden = nav.hidden = true;
                },
                { signal },
            );
            media.addEventListener(
                "loadedmetadata",
                async () => {
                    output.textContent = "";
                    if (isVideo || !Number.isFinite(media.duration) || media.duration <= 0) return;
                    enableSeeking(root, media, signal);
                    // Decoding allocates the entire PCM buffer. Keep native playback for longer clips.
                    if (
                        file.size > 32 * 1024 * 1024 ||
                        media.duration > 300 ||
                        !window.OfflineAudioContext
                    )
                        return;
                    try {
                        const context = new OfflineAudioContext(1, 1, 44100);
                        const data = await file.arrayBuffer();
                        if (signal.aborted) return;
                        const buffer = await context.decodeAudioData(data);
                        if (signal.aborted || media.error) return;
                        const path = waveformPath(buffer);
                        for (const line of wave.querySelectorAll("path"))
                            line.setAttribute("d", path);
                        wave.hidden = false;
                    } catch {
                        if (!signal.aborted && !media.error)
                            output.textContent = "Waveform unavailable. Use the player to seek.";
                    }
                },
                { once: true, signal },
            );
            output.before(media);
            mountVideos(this.ownerDocument, media, signal);
            media.src = url;
        } catch {
            if (signal.aborted) return;
            output.className = "error";
            output.textContent =
                "This media file is invalid or uses a codec the browser cannot play.";
        }
    }
    disconnectedCallback() {
        this.controller?.abort();
        this.shadowRoot?.replaceChildren();
    }
    connectedMoveCallback() {}
}
