/** Shared by editor, preview, and published pages; keep this function self-contained. */
export const mountPanelResize = (): void => {
    const sidebar = document.getElementById("sidebar");
    const slot = document.getElementById("sidebar-slot");
    const editor = document.getElementById("panel");
    const header = document.getElementById("phead");
    const compact = matchMedia("(max-width: 820px)");
    const singlePage = (): boolean => !!document.body.dataset.editorPage;
    const closed = (): boolean => document.body.classList.contains("sidebar-closed");
    const split = (): boolean => !!document.querySelector("#preview-panes.split");
    const contentWidth = (): number =>
        Math.min(
            split() ? 480 : 240,
            Math.max(0, window.innerWidth - (closed() ? 52 : 200) - (editor ? 320 : 0)),
        );
    // Each panel by its direction, so that one can make room for the other while it is dragged.
    const peers: Record<
        number,
        { apply: (width: number) => number; persist: () => void; min: number } | undefined
    > = {};
    const panels = [
        {
            element: sidebar,
            handle: "sidebar-resize",
            key: "docs:sidebar-width",
            min: 200,
            max: 480,
            direction: 1,
        },
        {
            element: editor,
            handle: "resize",
            key: "docs-edit:panelw",
            min: 320,
            max: 960,
            direction: -1,
        },
    ].flatMap((options) => {
        const element = options.element;
        const handle = document.getElementById(options.handle);
        if (!element || !handle) return [];
        const vertical = (): boolean => element === editor && compact.matches;
        let preferred: number | undefined;
        let heightRatio = 0.5;
        try {
            const saved = Number(localStorage.getItem(options.key));
            if (Number.isFinite(saved) && saved > 0) preferred = saved;
            if (element === editor) {
                const height = localStorage.getItem("docs-edit:panel-height");
                const ratio = Number(height);
                if (height !== null && Number.isFinite(ratio) && ratio >= 0 && ratio <= 1)
                    heightRatio = ratio;
            }
        } catch {
            /* Panel size persistence is optional. */
        }
        const property = options.direction === 1 ? "--sidebar-width" : "--panel-width";
        const sizing = element === sidebar && slot ? slot : element;
        const requested = (): number =>
            preferred ??
            (options.direction === 1
                ? 260
                : Math.min(split() ? 480 : 760, window.innerWidth * (split() ? 0.34 : 0.52)));
        if (options.direction === 1 && closed())
            sizing.style.setProperty(property, `${requested()}px`);
        const setRange = (min: number, max: number, value: number): void => {
            handle.setAttribute("aria-valuemin", String(min));
            handle.setAttribute("aria-valuemax", String(max));
            handle.setAttribute("aria-valuenow", String(value));
        };
        const applyHeight = (height: number, remember = true): void => {
            const min = header?.offsetHeight ?? 0;
            const max = document.body.clientHeight;
            if (max <= min) return;
            const value = Math.round(Math.max(min, Math.min(height, max)));
            const ratio = value === min ? 0 : value / max;
            if (remember) heightRatio = ratio;
            document.body.style.setProperty("--editor-height", `${ratio * 100}%`);
            document.body.dataset.editorHeight =
                value === min ? "collapsed" : value === max ? "full" : "split";
            setRange(min, max, value);
        };
        // Whether this drag made the other panel narrower, which is then remembered as well.
        let pushed = false;
        const apply = (width: number, otherWidth?: number, push = false): number => {
            const other = options.direction === 1 ? editor : sidebar;
            if (push) {
                // A panel that is dragged wider takes its room from the other panel, down to
                // that panel's minimum, instead of stopping where the other one happens to be.
                const peer = peers[-options.direction];
                const current = other?.getBoundingClientRect().width ?? 0;
                const wanted = Math.max(options.min, Math.min(width, options.max));
                const excess = wanted + current + contentWidth() - window.innerWidth;
                const closedSidebar = options.direction === -1 && closed();
                if (peer && !closedSidebar && excess > 0 && current > peer.min) {
                    // Its new width is used directly: a sliding sidebar reports a stale one.
                    otherWidth = peer.apply(Math.max(peer.min, current - excess));
                    pushed = true;
                }
            }
            const max = Math.max(
                0,
                Math.min(
                    options.max,
                    window.innerWidth -
                        (otherWidth ?? other?.getBoundingClientRect().width ?? 0) -
                        contentWidth(),
                ),
            );
            const min = Math.min(options.min, max);
            const value = Math.round(Math.max(min, Math.min(width, max)));
            sizing.style.setProperty(property, `${value}px`);
            setRange(min, max, value);
            return value;
        };
        const persist = (height = false): void => {
            try {
                if (height) localStorage.setItem("docs-edit:panel-height", String(heightRatio));
                else {
                    preferred = element.getBoundingClientRect().width;
                    localStorage.setItem(options.key, String(preferred));
                }
            } catch {
                /* Optional. */
            }
        };
        let drag: { id: number; height: boolean; start: number; size: number } | undefined;
        const stop = (event?: PointerEvent): void => {
            if (!drag || (event && drag.id !== event.pointerId)) return;
            const { id, height } = drag;
            drag = undefined;
            if (handle.hasPointerCapture(id)) handle.releasePointerCapture(id);
            handle.classList.remove("drag");
            document.body.classList.remove("resizing");
            persist(height);
            if (pushed) peers[-options.direction]?.persist();
            pushed = false;
            if (document.activeElement === handle) handle.blur();
            document.dispatchEvent(new Event("docs:resize-end"));
        };
        const begin = (event: PointerEvent): void => {
            if (
                event.button !== 0 ||
                !event.isPrimary ||
                document.body.classList.contains("resizing")
            )
                return;
            event.preventDefault();
            try {
                handle.setPointerCapture(event.pointerId);
            } catch {
                return;
            }
            const height = vertical();
            const box = element.getBoundingClientRect();
            drag = {
                id: event.pointerId,
                height,
                start: height ? event.clientY : event.clientX,
                size: height ? box.height : box.width,
            };
            handle.classList.add("drag");
            document.body.classList.add("resizing");
            handle.focus({ preventScroll: true });
        };
        handle.addEventListener("pointerdown", begin);
        if (element === editor)
            header?.addEventListener("pointerdown", (event) => {
                if (
                    vertical() &&
                    !singlePage() &&
                    event.target instanceof Element &&
                    !event.target.closest(
                        "button, input, select, textarea, a, label, #gear, [role=button]",
                    )
                )
                    begin(event);
            });
        handle.addEventListener("pointermove", (event) => {
            if (drag?.id !== event.pointerId) return;
            if (event.pointerType === "mouse" && !(event.buttons & 1)) return stop(event);
            if (drag.height) applyHeight(drag.size - (event.clientY - drag.start));
            else
                apply(
                    drag.size + options.direction * (event.clientX - drag.start),
                    undefined,
                    true,
                );
        });
        window.addEventListener("pointerup", stop, true);
        handle.addEventListener("pointercancel", stop);
        handle.addEventListener("lostpointercapture", stop);
        window.addEventListener("blur", () => {
            // Focusing an embedded preview also blurs the parent window.
            if (!document.hasFocus()) stop();
        });
        document.addEventListener("visibilitychange", () => {
            if (document.hidden) stop();
        });
        handle.addEventListener("dblclick", () => {
            if (vertical()) {
                applyHeight(document.body.clientHeight / 2);
                persist(true);
                return;
            }
            preferred = undefined;
            try {
                localStorage.removeItem(options.key);
            } catch {
                /* Optional. */
            }
            apply(requested());
        });
        window.addEventListener(
            "keydown",
            (event) => {
                if (event.key !== "Escape" || !drag) return;
                event.preventDefault();
                event.stopPropagation();
                stop();
            },
            true,
        );
        handle.addEventListener("keydown", (event) => {
            if (vertical()) {
                const height = element.getBoundingClientRect().height;
                const sizes: Record<string, number> = {
                    ArrowUp: height + 20,
                    ArrowDown: height - 20,
                    Home: 0,
                    End: document.body.clientHeight,
                };
                const size = sizes[event.key];
                if (typeof size !== "number") return;
                event.preventDefault();
                applyHeight(size);
                persist(true);
                return;
            }
            if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
            event.preventDefault();
            apply(
                element.getBoundingClientRect().width +
                    options.direction * (event.key === "ArrowRight" ? 20 : -20),
                undefined,
                true,
            );
            persist();
            if (pushed) peers[-options.direction]?.persist();
            pushed = false;
        });
        const layoutHeight = (): void => {
            if (element !== editor) return;
            handle.setAttribute("aria-orientation", compact.matches ? "horizontal" : "vertical");
            const label = compact.matches ? "Resize editor height" : "Resize editor";
            const translate = (window as Window & { __docsTranslate?: (text: string) => string })
                .__docsTranslate;
            for (const attr of ["title", "aria-label"]) {
                handle.setAttribute(`data-i18n-${attr}`, label);
                handle.setAttribute(attr, translate?.(label) ?? label);
            }
            if (vertical() && !singlePage())
                applyHeight(heightRatio * document.body.clientHeight, false);
        };
        peers[options.direction] = {
            apply: (width) => apply(width),
            persist: () => persist(),
            min: options.min,
        };
        return [{ ...options, element, apply, requested, persist, layoutHeight }];
    });
    const layout = (): void => {
        const right = panels.find((panel) => panel.direction === -1);
        const left = panels.find((panel) => panel.direction === 1);
        right?.layoutHeight();
        if (editor && compact.matches) {
            if (left)
                slot?.style.setProperty(
                    "--sidebar-width",
                    `${Math.min(left.requested(), window.innerWidth - 52)}px`,
                );
            return;
        }
        // Size against the final layout, without forcing a read of the sliding sidebar.
        const available = Math.max(0, window.innerWidth - (closed() ? 52 : 200) - contentWidth());
        const editorWidth =
            right && document.body.dataset.editorPage !== "read"
                ? Math.min(right.requested(), available)
                : 0;
        const navWidth = left && !closed() ? left.apply(left.requested(), editorWidth) : 52;
        right?.apply(right.requested(), navWidth);
    };
    window.addEventListener("resize", layout);
    document.addEventListener("docs:panes-changed", layout);
    document.addEventListener("docs:editor-layout", layout);
    document.getElementById("sidebar-toggle")?.addEventListener("click", layout);
    window.addEventListener("keydown", (event) => {
        if (editor && compact.matches) return;
        if (event.defaultPrevented || !(event.ctrlKey || event.metaKey) || !event.altKey) return;
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        const right = panels.find((panel) => panel.direction === -1);
        if (!right) return;
        event.preventDefault();
        right.apply(
            right.element.getBoundingClientRect().width + (event.key === "ArrowLeft" ? 40 : -40),
        );
        right.persist();
    });
    layout();
};
