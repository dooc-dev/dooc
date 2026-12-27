import { createPlaybackControls } from "./media-controls.js";

export function mountVideos(doc: Document, target?: HTMLMediaElement, signal?: AbortSignal) {
    attachPlayers(doc, createPlaybackControls, target, signal);
}

export function videoScript() {
    return `(${attachPlayers.toString()})(document, ${createPlaybackControls.toString()});`;
}

function attachPlayers(
    doc: Document,
    controls: typeof createPlaybackControls,
    target?: HTMLMediaElement,
    signal?: AbortSignal,
): void {
    if (signal?.aborted) return;
    const view = doc.defaultView ?? window;
    const mobile = view.matchMedia("(max-width: 600px)");
    const mounted = new WeakMap<HTMLMediaElement, () => void>();
    const candidates = () =>
        target ? [target] : doc.querySelectorAll<HTMLVideoElement>("video[data-dooc-video]");
    const listen = <K extends keyof HTMLElementEventMap>(
        element: HTMLElement,
        type: K,
        handler: (event: HTMLElementEventMap[K]) => void,
    ) => element.addEventListener(type, handler, { signal });
    let nextSettingsId = 0;
    const clock = (value: number): string => {
        const seconds = Math.floor(Number.isFinite(value) ? Math.max(0, value) : 0);
        const minutes = Math.floor(seconds / 60);
        return `${minutes >= 60 ? `${Math.floor(minutes / 60)}:` : ""}${minutes >= 60 ? String(minutes % 60).padStart(2, "0") : minutes}:${String(seconds % 60).padStart(2, "0")}`;
    };
    const initialize = () => {
        for (const media of candidates()) {
            if (
                mounted.has(media) ||
                media.closest("a") ||
                (media.closest(".format-list-preview") && !media.closest(".resource-modal"))
            )
                continue;
            const isVideo = media.tagName === "VIDEO";
            const settingsLabel = isVideo ? "Video settings" : "Audio settings";
            const playbackError = isVideo
                ? "Video could not be played"
                : "Audio could not be played";
            // Expanded previews clone the markup, so rebuild controls with live handlers.
            if (media.parentElement?.classList.contains("video-player"))
                media.parentElement.replaceWith(media);
            const player = doc.createElement("div");
            player.className = "video-player";
            media.before(player);
            player.append(media);
            const playback = controls(player, {
                settingsLabel,
                signal,
                id: `video-settings-${++nextSettingsId}`,
            });
            const { bar, play, seek, speed, settings, name, label, icon, button } = playback;
            const soundIcon = icon(
                '<path d="m11 5-6 4H2v6h3l6 4ZM15 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/>',
            );
            const muteIcon = icon('<path d="m11 5-6 4H2v6h3l6 4Zm5 4 6 6m0-6-6 6"/>');
            const mute = button("Mute", soundIcon);
            const volume = doc.createElement("input");
            volume.type = "range";
            volume.min = "0";
            volume.max = "1";
            volume.step = "0.05";
            volume.className = "video-volume";
            settings.before(mute, volume);
            const status = doc.createElement("p");
            status.className = "video-status";
            status.setAttribute("role", "status");
            status.hidden = true;
            const fail = (key: string) => {
                if (signal?.aborted) return;
                status.dataset.i18n = key;
                status.textContent = label(key);
                status.hidden = false;
            };
            const sync = () => {
                const overlay =
                    isVideo &&
                    ((mobile.matches && !media.closest(".format-card")) ||
                        media.matches(":fullscreen") ||
                        !!doc.fullscreenElement?.contains(media));
                media.controls = overlay;
                bar.hidden = overlay;
                if (overlay) playback.close();
                const duration = Number.isFinite(media.duration) ? media.duration : 0;
                playback.update(
                    media.paused || media.ended,
                    media.currentTime,
                    duration,
                    `${clock(media.currentTime)} / ${clock(duration)}`,
                    !!media.error,
                );
                playback.setSpeed(media.playbackRate);
                const silent = media.muted || media.volume === 0;
                name(mute, silent ? "Unmute" : "Mute");
                if (mute.dataset.muted !== String(silent)) {
                    mute.innerHTML = silent ? muteIcon : soundIcon;
                    mute.dataset.muted = String(silent);
                }
                volume.value = String(media.muted ? 0 : media.volume);
                volume.style.setProperty("--video-progress", `${Number(volume.value) * 100}%`);
                volume.setAttribute("aria-valuetext", `${Math.round(Number(volume.value) * 100)}%`);
            };
            listen(play, "click", async () => {
                if (!media.paused && !media.ended) media.pause();
                else {
                    status.hidden = true;
                    try {
                        await media.play();
                    } catch {
                        fail(playbackError);
                    }
                }
            });
            listen(seek, "input", () => {
                media.currentTime = Number(seek.value);
                sync();
            });
            listen(mute, "click", () => {
                if (media.muted || media.volume === 0) {
                    media.muted = false;
                    if (media.volume === 0) media.volume = 1;
                } else media.muted = true;
                sync();
            });
            listen(volume, "input", () => {
                media.volume = Number(volume.value);
                media.muted = media.volume === 0;
                sync();
            });
            listen(speed, "input", () => {
                media.playbackRate = Number(speed.value);
                sync();
            });
            let fullscreen: HTMLButtonElement | undefined;
            if (isVideo) {
                fullscreen = button(
                    "Fullscreen",
                    icon('<path d="M9 3H3v6m12-6h6v6M3 15v6h6m12-6v6h-6"/>'),
                );
                fullscreen.hidden = !doc.fullscreenEnabled || !!media.closest(".format-card");
                listen(fullscreen, "click", async () => {
                    media.controls = true;
                    try {
                        await media.requestFullscreen();
                    } catch {
                        fail("Fullscreen is unavailable");
                    }
                    sync();
                });
                bar.append(fullscreen);
            }
            for (const type of [
                "loadedmetadata",
                "durationchange",
                "timeupdate",
                "play",
                "pause",
                "ended",
                "volumechange",
                "ratechange",
                "emptied",
            ] as const)
                listen(media, type, sync);
            listen(media, "error", () => {
                fail(playbackError);
                sync();
            });
            player.append(status);
            const refresh = () => {
                name(volume, "Volume");
                if (fullscreen) name(fullscreen, "Fullscreen");
                if (status.dataset.i18n) status.textContent = label(status.dataset.i18n);
                sync();
            };
            mounted.set(media, refresh);
            refresh();
            if (media.error) fail(playbackError);
        }
    };
    const syncAll = () => {
        for (const media of candidates()) mounted.get(media)?.();
    };
    if (!target || target.tagName === "VIDEO") {
        mobile.addEventListener("change", syncAll, { signal });
        doc.addEventListener("fullscreenchange", syncAll, { signal });
    }
    doc.addEventListener("docs:ui-language", syncAll, { signal });
    initialize();
    // An isolated file viewer owns just its supplied media element.
    if (target) return;
    const observer = new MutationObserver((records) => {
        if (
            records.some((record) =>
                [...record.addedNodes].some(
                    (node) =>
                        node instanceof Element &&
                        (node.matches("video[data-dooc-video]") ||
                            node.querySelector("video[data-dooc-video]")),
                ),
            )
        )
            initialize();
    });
    observer.observe(doc.documentElement, { childList: true, subtree: true });
    signal?.addEventListener("abort", () => observer.disconnect(), { once: true });
}
