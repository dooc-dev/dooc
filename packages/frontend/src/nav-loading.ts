export type NavigationProgress = (received: number, total?: number) => void;

export const readNavigationText = async (
    response: Response,
    progress?: NavigationProgress,
    signal?: AbortSignal,
): Promise<string> => {
    signal?.throwIfAborted();
    if (!progress || !response.body) return response.text();
    const length = Number(response.headers.get("content-length"));
    const encoding = response.headers.get("content-encoding");
    let total =
        Number.isSafeInteger(length) && length > 0 && (!encoding || encoding === "identity")
            ? length
            : undefined;
    progress(0, total);
    const reader = response.body.getReader();
    const cancel = () => void reader.cancel(signal?.reason).catch(() => {});
    signal?.addEventListener("abort", cancel, { once: true });
    const decoder = new TextDecoder();
    const parts: string[] = [];
    let received = 0;
    try {
        signal?.throwIfAborted();
        // shortcut: buffered RPC replies arrive at once; stream that transport for intermediate bytes.
        while (true) {
            const { done, value } = await reader.read();
            signal?.throwIfAborted();
            if (done) break;
            received += value.byteLength;
            if (total !== undefined && received > total) total = undefined;
            progress(received, total);
            parts.push(decoder.decode(value, { stream: true }));
        }
        parts.push(decoder.decode());
        return parts.join("");
    } finally {
        signal?.removeEventListener("abort", cancel);
        reader.releaseLock();
    }
};

export const startNavLoading = (signal: AbortSignal) => {
    const started = performance.now();
    const link = document.querySelector<HTMLElement>(
        "#site-title.cur, #nav-groups .nav-row > a.cur",
    );
    const label = link?.querySelector<HTMLElement>(".nav-label") ?? link;
    const timingName = `dooc:navigation:${link?.getAttribute("href")}`;
    const motion = matchMedia("(prefers-reduced-motion: reduce), (forced-colors: active)");
    let finished = false;
    let responded = false;
    let progress = 0;
    let width = 0;
    let animation: Animation | undefined;
    let distance = 0;
    let duration = 1;
    let control = 0;
    const clear = (): void => {
        finished = true;
        signal.removeEventListener("abort", clear);
        motion.removeEventListener("change", reduceMotion);
        animation?.cancel();
        link?.removeAttribute("aria-busy");
        if (!label) return;
        delete label.dataset.navLoading;
        label.style.removeProperty("--nav-progress");
    };
    const animate = (fraction: number, settle = 240, velocity = 0): void => {
        if (!label) return;
        const from = parseFloat(getComputedStyle(label).getPropertyValue("--nav-progress")) || 0;
        const to = width * fraction;
        if (to <= from) return;
        if (animation) {
            const time = Math.min(1, Number(animation.currentTime ?? 0) / duration);
            const rest = 1 - time;
            velocity =
                (distance / duration) *
                (3 * control * rest * rest + 6 * (1 - control) * rest * time);
        }
        animation?.cancel();
        animation = undefined;
        distance = to - from;
        duration = velocity > 0 ? Math.min(settle, (3 * distance) / velocity) : settle;
        // Linear time control points preserve entry velocity and ease to rest without overshoot.
        control = Math.min(1, (velocity * duration) / (3 * distance));
        label.style.setProperty("--nav-progress", `${to}px`);
        if (!motion.matches)
            animation = label.animate(
                { "--nav-progress": [`${from}px`, `${to}px`] },
                { duration, easing: `cubic-bezier(${1 / 3}, ${control}, ${2 / 3}, 1)` },
            );
    };
    const reduceMotion = (): void => {
        if (!motion.matches || !label) return;
        if (label.dataset.navLoading !== "finishing") {
            const current = parseFloat(getComputedStyle(label).getPropertyValue("--nav-progress"));
            animation?.cancel();
            animation = undefined;
            label.style.setProperty("--nav-progress", `${Math.max(current, width * progress)}px`);
        } else animation?.finish();
    };
    if (!signal.aborted && label) {
        // The label flexes to fill its row; measure visible text once, before loading styles change.
        const range = document.createRange();
        range.selectNodeContents(label);
        width = Math.min(label.clientWidth, range.getBoundingClientRect().width);
        link?.setAttribute("aria-busy", "true");
        label.dataset.navLoading = "pending";
        signal.addEventListener("abort", clear, { once: true });
        motion.addEventListener("change", reduceMotion);
        const measured =
            performance.getEntriesByName(timingName).at(-1)?.duration ??
            performance.getEntriesByName("dooc:navigation").at(-1)?.duration;
        // shortcut: the first visit has no timing sample; later loads use measured durations.
        const estimate = Math.max(240, measured ?? 1500);
        if (!motion.matches) animate(0.9, estimate * 3, (width * 0.9) / estimate);
    } else finished = true;
    return {
        update: (received: number, total?: number): void => {
            if (finished || !label) return;
            responded = true;
            if (total === undefined || received === 0) return;
            label.dataset.navLoading = "bytes";
            const next = Math.min(0.95, received / total);
            if (next <= progress) return;
            progress = next;
            animate(progress);
        },
        finish: (success = false): void => {
            if (finished) return;
            if (!success || !label || !link?.classList.contains("cur")) {
                clear();
                return;
            }
            finished = true;
            link.removeAttribute("aria-busy");
            if (responded) {
                const end = performance.now();
                for (const name of [timingName, "dooc:navigation"]) {
                    performance.clearMeasures(name);
                    performance.measure(name, { start: started, end });
                }
            }
            const complete = (): void => {
                if (signal.aborted) return;
                if (!link.classList.contains("cur")) {
                    clear();
                    return;
                }
                motion.removeEventListener("change", reduceMotion);
                label.dataset.navLoading = "complete";
            };
            label.dataset.navLoading = "finishing";
            animate(1);
            if (animation) void animation.finished.then(complete).catch(() => {});
            else complete();
        },
    };
};
