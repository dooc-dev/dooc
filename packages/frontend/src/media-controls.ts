// Share the player styles across embedded media and animation viewers.
export const MEDIA_CONTROLS_CSS = `
.video-player { container-type: inline-size; width: 100%; min-width: 0; color: var(--doc-fg-2, GrayText); }
.video-player > video { display: block; width: 100%; height: auto; border-radius: 8px; background: #000; }
.video-player > video:fullscreen { max-height: none; border-radius: 0; object-fit: contain; }
.video-controls { display: flex; align-items: center; gap: 8px; padding: 4px 0; }
.video-controls > button { display: grid; place-items: center; flex: none; width: 28px; height: 28px; min-height: 28px; padding: 0;
  border: 0; border-radius: 5px; color: inherit; background: transparent; cursor: pointer; }
.video-controls > button svg { display: block; width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 1.6; }
.video-controls > button:enabled:hover, .video-controls > button[aria-expanded="true"] { color: var(--doc-fg, CanvasText); background: var(--doc-bg-3, ButtonFace); }
.video-controls > button:disabled { opacity: .4; cursor: default; }
.video-controls :is(button, input):focus-visible, .video-settings input:focus-visible { outline: 2px solid var(--doc-accent, LinkText); outline-offset: 2px; }
:is(.video-controls, .video-settings) input { height: 24px; padding: 0; margin: 0; border: 0; background: transparent; cursor: pointer; }
:is(.video-controls, .video-settings) input:disabled { opacity: .4; cursor: default; }
@media (forced-colors: none) {
  :is(.video-controls, .video-settings) input { appearance: none; }
  :is(.video-controls, .video-settings) input::-webkit-slider-runnable-track { height: 2px; border-radius: 1px;
    background: linear-gradient(to right, var(--doc-accent, LinkText) var(--video-progress, 0%), var(--doc-border-2, ButtonBorder) var(--video-progress, 0%)); }
  :is(.video-controls, .video-settings) input::-webkit-slider-thumb { appearance: none; width: 8px; height: 8px; margin-top: -3px;
    border: 0; border-radius: 50%; background: var(--doc-accent, LinkText); }
  :is(.video-controls, .video-settings) input::-moz-range-track { height: 2px; border-radius: 1px; background: var(--doc-border-2, ButtonBorder); }
  :is(.video-controls, .video-settings) input::-moz-range-progress { height: 2px; border-radius: 1px; background: var(--doc-accent, LinkText); }
  :is(.video-controls, .video-settings) input::-moz-range-thumb { width: 8px; height: 8px; border: 0; border-radius: 50%; background: var(--doc-accent, LinkText); }
}
.video-controls .video-seek { flex: 1; min-width: 24px; width: 0; }
.video-controls .video-volume { flex: 0 0 60px; width: 60px; }
.video-time { flex: none; font-weight: 400; font-size: 11px; font-variant-numeric: tabular-nums; white-space: nowrap; }
.video-settings { position: fixed; inset: auto; box-sizing: border-box; width: min(240px, calc(100vw - 16px)); margin: 0;
  padding: 12px; border: 1px solid var(--doc-border, ButtonBorder); border-radius: 8px; color: var(--doc-fg, CanvasText);
  background: var(--doc-bg-2, Canvas); box-shadow: 0 8px 24px var(--c-shadow, transparent); }
.video-settings label { display: grid; grid-template-columns: 1fr auto; align-items: center; gap: 8px 12px; font-size: 12px; }
.video-speed-value { color: var(--doc-fg-2, GrayText); font-variant-numeric: tabular-nums; }
.video-settings .video-speed { grid-column: 1 / -1; width: 100%; }
.video-status { color: var(--doc-danger, CanvasText); font-size: 12px; margin: 6px 0; }
.video-player [hidden] { display: none; }
@container (max-width: 420px) { .video-controls .video-volume { display: none; } }
@container (max-width: 260px) { .video-controls { gap: 4px; flex-wrap: wrap; } }
`;

// This function is also serialized alongside the video script in published HTML.
export function createPlaybackControls(
    player: HTMLElement,
    {
        settingsLabel,
        seekLabel = "Seek",
        step = "0.1",
        signal,
        id = "video-settings",
    }: {
        settingsLabel: string;
        seekLabel?: string;
        step?: string;
        signal?: AbortSignal;
        id?: string;
    },
) {
    const doc = player.ownerDocument;
    const view = doc.defaultView ?? window;
    const label = (key: string) =>
        (view as Window & { __docsTranslate?: (key: string) => string }).__docsTranslate?.(key) ??
        key;
    const name = (element: HTMLElement, key: string) => {
        element.dataset.i18nAriaLabel = key;
        element.dataset.i18nTitle = key;
        element.setAttribute("aria-label", label(key));
        element.title = label(key);
    };
    const icon = (path: string) =>
        `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
    const playIcon = icon('<path d="m8 5 11 7-11 7Z"/>');
    const pauseIcon = icon('<path d="M8 5v14M16 5v14"/>');
    const bar = doc.createElement("div");
    bar.className = "video-controls";
    const button = (key: string, markup: string) => {
        const element = doc.createElement("button");
        element.type = "button";
        name(element, key);
        element.innerHTML = markup;
        return element;
    };
    const play = button("Play", playIcon);
    const seek = doc.createElement("input");
    seek.type = "range";
    seek.min = "0";
    seek.max = "0";
    seek.step = step;
    seek.value = "0";
    seek.className = "video-seek";
    const time = doc.createElement("span");
    time.className = "video-time";
    const settings = button(
        settingsLabel,
        icon(
            '<path d="M4 7h2m6 0h8M4 17h8m6 0h2"/><circle cx="9" cy="7" r="3"/><circle cx="15" cy="17" r="3"/>',
        ),
    );
    settings.setAttribute("aria-expanded", "false");
    const options = doc.createElement("div");
    options.className = "video-settings";
    options.id = id;
    options.popover = "auto";
    options.setAttribute("role", "dialog");
    settings.setAttribute("aria-haspopup", "dialog");
    settings.setAttribute("aria-controls", options.id);
    const speedLabel = doc.createElement("label");
    const speedText = doc.createElement("span");
    speedText.dataset.i18n = "Playback speed";
    const speed = doc.createElement("input");
    speed.type = "range";
    speed.min = "1";
    speed.max = "5";
    speed.step = "0.25";
    speed.className = "video-speed";
    const speedValue = doc.createElement("span");
    speedValue.className = "video-speed-value";
    speedLabel.append(speedText, speedValue, speed);
    options.append(speedLabel);
    bar.append(play, seek, time, settings);
    player.append(bar, options);

    const setSpeed = (value: number) => {
        speed.value = String(value);
        speed.style.setProperty("--video-progress", `${((speed.valueAsNumber - 1) / 4) * 100}%`);
        speed.setAttribute("aria-valuetext", `${value}×`);
        speedValue.textContent = `${value}×`;
    };
    speed.addEventListener("input", () => setSpeed(speed.valueAsNumber));
    setSpeed(1);

    // Listen globally only while open. Cards can be removed at any time.
    const close = () => {
        if (options.matches(":popover-open")) options.hidePopover();
        settings.setAttribute("aria-expanded", "false");
        view.removeEventListener("resize", close);
        doc.removeEventListener("scroll", onScroll, true);
    };
    let anchor: DOMRect;
    const onScroll = () => {
        // Other panes and pending scroll events may leave the trigger in place.
        const rect = settings.getBoundingClientRect();
        if (rect.top !== anchor.top || rect.left !== anchor.left) close();
    };
    // Mark the button as the invoker so the browser keeps an open popover
    // alive through pointerdown. Positioning and toggling are handled below.
    settings.popoverTargetElement = options;
    settings.onclick = (event) => {
        event.preventDefault();
        if (options.matches(":popover-open")) return close();
        options.showPopover();
        anchor = settings.getBoundingClientRect();
        options.style.left = `${Math.max(8, Math.min(anchor.right - options.offsetWidth, view.innerWidth - options.offsetWidth - 8))}px`;
        options.style.top = `${Math.max(8, Math.min(anchor.bottom + 6, view.innerHeight - options.offsetHeight - 8))}px`;
        settings.setAttribute("aria-expanded", "true");
        view.addEventListener("resize", close);
        doc.addEventListener("scroll", onScroll, true);
        speed.focus({ preventScroll: true });
    };
    signal?.addEventListener("abort", close, { once: true });
    options.addEventListener("toggle", () => {
        if (!options.matches(":popover-open")) close();
    });
    options.onkeydown = (event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        close();
        settings.focus();
    };

    // The page's language updater cannot walk into a viewer's shadow root.
    const refresh = () => {
        name(play, play.dataset.paused === "false" ? "Pause" : "Play");
        name(seek, seekLabel);
        name(options, settingsLabel);
        name(settings, settingsLabel);
        name(speed, "Playback speed");
        speedText.textContent = label("Playback speed");
    };
    if (signal) doc.addEventListener("docs:ui-language", refresh, { signal });
    refresh();

    const update = (
        paused: boolean,
        current: number,
        max: number,
        readout: string,
        disabled = false,
    ) => {
        if (play.dataset.paused !== String(paused)) {
            name(play, paused ? "Play" : "Pause");
            play.innerHTML = paused ? playIcon : pauseIcon;
            play.dataset.paused = String(paused);
        }
        if (play.disabled !== disabled) play.disabled = disabled;
        if (seek.disabled !== (disabled || max <= 0)) seek.disabled = disabled || max <= 0;
        if (seek.max !== String(max)) seek.max = String(max);
        seek.value = String(current);
        seek.style.setProperty(
            "--video-progress",
            `${max > 0 ? Math.min(100, (current / max) * 100) : 0}%`,
        );
        if (time.textContent !== readout) {
            time.textContent = readout;
            seek.setAttribute("aria-valuetext", readout);
        }
    };
    return {
        bar,
        play,
        seek,
        time,
        settings,
        speed,
        button,
        icon,
        label,
        name,
        close,
        update,
        setSpeed,
    };
}
