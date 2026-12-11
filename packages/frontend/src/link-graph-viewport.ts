/** This function also runs inside standalone HTML publications. */
export function mountLinkGraphViewport(
    view: HTMLElement,
    svg: SVGSVGElement,
    t: (key: string) => string,
) {
    let width = 1;
    let height = 1;
    let viewportWidth = 1;
    let viewportHeight = 1;
    const home = { x: 0.5, y: 0.5, span: 1 };
    let camera = { ...home };
    let target = camera;
    let animation = 0;
    let lastFrame = 0;
    let finishAt = 0;
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    const draw = () => {
        const left = camera.x - camera.span / 2;
        const top = camera.y - camera.span / 2;
        svg.setAttribute(
            "viewBox",
            `${left * width} ${top * height} ${camera.span * width} ${camera.span * height}`,
        );
        const spacing = 22 / camera.span;
        view.style.backgroundSize = `${spacing}px ${spacing}px`;
        view.style.backgroundPosition = `${(-left * viewportWidth) / camera.span}px ${(-top * viewportHeight) / camera.span}px`;
    };
    const frame = (time: number) => {
        const done = time >= finishAt || motion.matches;
        const ease = 1 - Math.exp(-Math.max(0, time - lastFrame) / 40);
        lastFrame = time;
        camera = done
            ? target
            : {
                  x: camera.x + (target.x - camera.x) * ease,
                  y: camera.y + (target.y - camera.y) * ease,
                  span: camera.span + (target.span - camera.span) * ease,
              };
        draw();
        animation = !done && view.isConnected ? requestAnimationFrame(frame) : 0;
    };
    const moveTo = (next: typeof camera) => {
        target = next;
        finishAt = performance.now() + 180;
        buttons[0].disabled = next.span === 1 / 16;
        buttons[1].disabled = next.span === 4;
        if (!animation) {
            lastFrame = performance.now();
            if (motion.matches) frame(lastFrame);
            else animation = requestAnimationFrame(frame);
        }
    };
    const zoomBy = (factor: number, x = 0.5, y = 0.5) => {
        const span = Math.max(1 / 16, Math.min(4, target.span * factor));
        moveTo({
            x: camera.x + (x - 0.5) * (camera.span - span),
            y: camera.y + (y - 0.5) * (camera.span - span),
            span,
        });
    };
    const toolbar = document.createElement("div");
    toolbar.className = "lg-tools";
    toolbar.setAttribute("role", "group");
    toolbar.dataset.i18nAriaLabel = "Graph controls";
    toolbar.ariaLabel = t("Graph controls");
    const button = (label: string, path: string, click: () => void) => {
        const control = document.createElement("button");
        control.type = "button";
        control.dataset.i18nTitle = control.dataset.i18nAriaLabel = label;
        control.title = control.ariaLabel = t(label);
        control.innerHTML = `<svg viewBox="0 0 20 20" aria-hidden="true"><path d="${path}"/></svg>`;
        control.onclick = click;
        toolbar.append(control);
        return control;
    };
    const buttons = [
        button("Zoom in", "M4 10h12M10 4v12", () => zoomBy(0.8)),
        button("Zoom out", "M4 10h12", () => zoomBy(1.25)),
    ] as const;
    button("Fit graph", "M3 8V3h5m4 0h5v5m0 4v5h-5m-4 0H3v-5", () => moveTo(home));
    view.append(toolbar);

    svg.addEventListener(
        "wheel",
        (event) => {
            if (!event.deltaY) return;
            event.preventDefault();
            const rect = svg.getBoundingClientRect();
            const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? rect.height : 1;
            zoomBy(
                Math.exp(event.deltaY * unit * 0.002),
                (event.clientX - rect.left) / rect.width,
                (event.clientY - rect.top) / rect.height,
            );
        },
        { passive: false },
    );
    let drag: { id: number; x: number; y: number } | undefined;
    svg.tabIndex = -1;
    const endDrag = () => {
        if (!drag) return;
        const { id } = drag;
        drag = undefined;
        delete view.dataset.panning;
        if (svg.hasPointerCapture(id)) svg.releasePointerCapture(id);
        window.removeEventListener("blur", endDrag);
    };
    svg.addEventListener("pointerdown", (event) => {
        if (event.button !== 1 || drag) return;
        event.preventDefault();
        // Middle-button paste goes to the focused element on Linux.
        svg.focus({ preventScroll: true });
        cancelAnimationFrame(animation);
        animation = 0;
        target = camera;
        buttons[0].disabled = camera.span === 1 / 16;
        buttons[1].disabled = camera.span === 4;
        drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
        view.dataset.panning = "";
        svg.setPointerCapture(event.pointerId);
        window.addEventListener("blur", endDrag);
    });
    svg.addEventListener("pointermove", (event) => {
        if (!drag || event.pointerId !== drag.id) return;
        if (!(event.buttons & 4)) return endDrag();
        camera = {
            x: camera.x - ((event.clientX - drag.x) * camera.span) / viewportWidth,
            y: camera.y - ((event.clientY - drag.y) * camera.span) / viewportHeight,
            span: camera.span,
        };
        target = camera;
        drag.x = event.clientX;
        drag.y = event.clientY;
        draw();
    });
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"] as const)
        svg.addEventListener(type, (event) => {
            if (drag?.id === event.pointerId) endDrag();
        });
    for (const type of ["mousedown", "auxclick"] as const)
        svg.addEventListener(type, (event) => {
            if (event.button === 1) event.preventDefault();
        });
    return (w: number, h: number) => {
        width = w;
        height = h;
        viewportWidth = view.clientWidth;
        viewportHeight = view.clientHeight;
        draw();
    };
}
