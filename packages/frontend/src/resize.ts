/** Shared by editor, preview, and published pages; keep this function self-contained. */
export const mountPanelResize = (): void => {
    const sidebar = document.getElementById("sidebar");
    const slot = document.getElementById("sidebar-slot");
    const editor = document.getElementById("panel");
    const preview = document.querySelector("main");
    const header = document.getElementById("phead");
    const compact = matchMedia("(max-width: 820px)");
    const singlePage = (): boolean => !!document.body.dataset.editorPage;
    const closed = (): boolean => document.body.classList.contains("sidebar-closed");
    const split = (): boolean => !!document.querySelector("#preview-panes.split");
    const sidebarDefault = 260;
    const sidebarMin = 200;
    const editorMin = 320;
    const previewMin = 240;
    const splitTravel = 40;
    const minimumNavigationWidth = (): number => (closed() ? 52 : sidebarMin);
    const panelSpace = (interactive = false): number => {
        if (interactive && editor && slot && preview) {
            // Use the space these three columns actually share. Docked search and chat
            // can take part of the viewport and impose a larger minimum on the preview.
            const minimum = Math.max(
                previewMin,
                Number.parseFloat(getComputedStyle(preview).minWidth) || 0,
            );
            return Math.floor(
                slot.getBoundingClientRect().width +
                    preview.getBoundingClientRect().width +
                    editor.getBoundingClientRect().width -
                    minimum,
            );
        }
        const minimum = minimumNavigationWidth() + (editor ? editorMin : 0);
        const available = Math.max(minimum, window.innerWidth - previewMin);
        if (!split()) return available;
        // Prefer two full previews, but leave room to move the divider either way
        // instead of pinning the editor to its minimum in a narrow split.
        const travel = Math.min(splitTravel, Math.floor((available - minimum) / 2));
        return Math.max(minimum + travel, available - previewMin);
    };
    const defaultEditorWidth = (): number => {
        if (split())
            return Math.max(editorMin + splitTravel, Math.min(480, window.innerWidth * 0.34));
        const width = Math.min(760, window.innerWidth * 0.52);
        if (closed()) return width;
        // Keep the default sidebar when it fits. In very tight windows share the
        // spare pixels so the divider starts with room to move in both directions.
        const space = panelSpace();
        const midpoint = editorMin + (space - sidebarMin - editorMin) / 2;
        return Math.min(width, Math.max(space - sidebarDefault, midpoint));
    };
    // Each panel by its direction, so that one can make room for the other while it is dragged.
    const peers: Record<
        number,
        | { setWidth: (width: number, limit: number) => number; persist: () => void; min: number }
        | undefined
    > = {};
    const panels = [
        {
            element: sidebar,
            handle: "sidebar-resize",
            key: "docs:sidebar-width",
            min: sidebarMin,
            max: 480,
            direction: 1,
        },
        {
            element: editor,
            handle: "resize",
            key: "docs-edit:panelw",
            min: editorMin,
            max: Number.POSITIVE_INFINITY,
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
            preferred ?? (options.direction === 1 ? sidebarDefault : defaultEditorWidth());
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
        const setWidth = (width: number, limit: number): number => {
            const max = Math.max(0, Math.min(options.max, limit));
            const min = Math.min(options.min, max);
            const value = Math.round(Math.max(min, Math.min(width, max)));
            sizing.style.setProperty(property, `${value}px`);
            setRange(min, max, value);
            return value;
        };
        // Whether this drag made the other panel narrower, which is then remembered as well.
        let pushed = false;
        const apply = (width: number, otherWidth?: number, push = false): number => {
            const other = options.direction === 1 ? editor : sidebar;
            const space = panelSpace(push);
            let current = otherWidth ?? other?.getBoundingClientRect().width ?? 0;
            const peer = peers[-options.direction];
            if (push && peer && !(other === sidebar && closed())) {
                const wanted = Math.max(options.min, Math.min(width, options.max));
                const room = Math.max(peer.min, space - wanted);
                if (room < current) {
                    current = peer.setWidth(current, room);
                    pushed = true;
                }
            }
            return setWidth(width, space - current);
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
            if (drag.height) return applyHeight(drag.size - (event.clientY - drag.start));
            const width = drag.size + options.direction * (event.clientX - drag.start);
            const applied = apply(width, undefined, true);
            if (applied !== Math.round(width)) {
                // Discard overshoot so reversing direction moves the divider immediately.
                drag.size = applied;
                drag.start = event.clientX;
            }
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
            setWidth,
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
        const available = panelSpace() - minimumNavigationWidth();
        const editorWidth =
            right && document.body.dataset.editorPage !== "read"
                ? Math.max(right.min, Math.min(right.requested(), available))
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
