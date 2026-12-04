/** Shared by editor, preview, and published pages; keep this function self-contained. */
export const mountPanelResize = (): void => {
    const sidebar = document.getElementById("sidebar");
    const editor = document.getElementById("panel");
    const header = document.getElementById("phead");
    const compact = matchMedia("(max-width: 820px)");
    const singlePage = (): boolean => !!document.body.dataset.editorPage;
    const closed = (): boolean => document.body.classList.contains("sidebar-closed");
    const split = (): boolean => !!document.querySelector("#preview-panes.split");
    const contentWidth = (): number =>
        singlePage()
            ? 240
            : Math.min(
                  split() ? 480 : 240,
                  Math.max(0, window.innerWidth - (closed() ? 52 : 200) - (editor ? 320 : 0)),
              );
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
        const requested = (): number =>
            preferred ??
            (options.direction === 1
                ? 260
                : Math.min(split() ? 480 : 760, window.innerWidth * (split() ? 0.34 : 0.52)));
        if (options.direction === 1 && closed())
            element.style.setProperty(property, `${requested()}px`);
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
        const apply = (width: number): void => {
            const other = options.direction === 1 ? (singlePage() ? null : editor) : sidebar;
            const max = Math.max(
                0,
                Math.min(
                    options.max,
                    window.innerWidth -
                        (other?.getBoundingClientRect().width ?? 0) -
                        contentWidth(),
                ),
            );
            const min = Math.min(options.min, max);
            const value = Math.round(Math.max(min, Math.min(width, max)));
            element.style.setProperty(property, `${value}px`);
            setRange(min, max, value);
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
            else apply(drag.size + options.direction * (event.clientX - drag.start));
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
            );
            persist();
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
        return [{ ...options, element, apply, requested, persist, property, layoutHeight }];
    });
    const layout = (): void => {
        const right = panels.find((panel) => panel.direction === -1);
        right?.layoutHeight();
        if (editor && compact.matches) {
            const left = panels.find((panel) => panel.direction === 1);
            left?.element.style.setProperty(
                left.property,
                `${Math.min(left.requested(), window.innerWidth - 52)}px`,
            );
            return;
        }
        // On a smaller viewport, make room for the navigation before clamping both panels.
        if (right && !singlePage()) {
            const available = Math.max(
                0,
                window.innerWidth - (closed() ? 52 : 200) - contentWidth(),
            );
            right.element.style.setProperty(
                right.property,
                `${Math.min(right.requested(), available)}px`,
            );
        }
        for (const panel of panels) {
            if (panel.direction === 1 && closed()) continue;
            if (panel === right && singlePage()) continue;
            panel.apply(panel.requested());
        }
    };
    window.addEventListener("resize", layout);
    document.addEventListener("docs:panes-changed", layout);
    document.addEventListener("docs:editor-layout", layout);
    document.getElementById("sidebar-toggle")?.addEventListener("click", layout);
    window.addEventListener("keydown", (event) => {
        if (editor && (compact.matches || singlePage())) return;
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
