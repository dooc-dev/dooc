type EditorPage = "read" | "edit" | "split";

export const mountEditorLayout = (select: HTMLSelectElement, closeSettings: () => void): void => {
    const key = "docs-edit:layout";
    const body = document.body;
    const compact = matchMedia("(max-width: 820px)");
    const toolbar = document.getElementById("editor-page-actions") as HTMLElement;
    const header = toolbar.parentElement as HTMLElement;
    const more = document.getElementById("compact-editor-tools") as HTMLElement;
    const buttons = toolbar.querySelectorAll<HTMLElement>("[data-editor-view]");
    const original = [...header.children];
    const secondary = original.filter((el) => el.matches("#editor-llm"));
    let preference: EditorPage = "split";
    const placeToolbar = (): void => {
        const read = body.dataset.editorPage === "read";
        const host = read ? body.querySelector(".preview-pane.active > .pane-actions") : header;
        if (host && toolbar.parentElement !== host) host.append(toolbar);
    };
    const apply = (): void => {
        const page = compact.matches ? preference : "split";
        if (page === "split") delete body.dataset.editorPage;
        else body.dataset.editorPage = page;
        if (page === "edit" && !more.childElementCount) more.append(...secondary);
        else if (page !== "edit" && more.childElementCount) header.append(...original);
        placeToolbar();
        select.value = preference === "split" ? "split" : "pages";
        for (const button of buttons)
            button.setAttribute("aria-pressed", String(button.dataset.editorView === page));
        document.dispatchEvent(new Event("docs:editor-layout"));
    };
    const change = (page: EditorPage): void => {
        closeSettings();
        preference = page;
        apply();
        try {
            localStorage.setItem(key, page);
        } catch {
            /* Layout changes still apply for this session. */
        }
        body.querySelector<HTMLElement>(
            page === "split" ? "#gear > button" : `[data-editor-view="${page}"]`,
        )?.focus({ preventScroll: true });
    };
    try {
        const saved = localStorage.getItem(key);
        if (saved === "read" || saved === "edit") preference = saved;
    } catch {
        /* Use the default split layout. */
    }
    apply();
    compact.addEventListener("change", () => {
        closeSettings();
        apply();
    });
    document.addEventListener("dooc:document-changed", () => queueMicrotask(placeToolbar));
    more.addEventListener("click", closeSettings);
    select.addEventListener("change", () => change(select.value === "pages" ? "read" : "split"));
    toolbar.addEventListener("click", (event) => {
        const page = (event.target as Element).closest<HTMLElement>("[data-editor-view]")?.dataset
            .editorView;
        if (page === "read" || page === "edit") change(page);
    });

    let start: Touch | undefined;
    body.addEventListener(
        "touchstart",
        (event) => {
            start = undefined;
            const target = event.target;
            if (
                !compact.matches ||
                !body.dataset.editorPage ||
                event.touches.length !== 1 ||
                !(target instanceof Element) ||
                !target.closest("main.editor-workspace, #panel") ||
                target.closest(
                    "button, a, input, select, textarea, [role=dialog], [popover], .resource-surface",
                )
            )
                return;
            for (let el: Element | null = target; el && el !== body; el = el.parentElement)
                if (
                    el.scrollWidth > el.clientWidth + 1 &&
                    /^(auto|scroll)$/.test(getComputedStyle(el).overflowX)
                )
                    return;
            start = event.touches[0];
        },
        { passive: true },
    );
    body.addEventListener(
        "touchcancel",
        () => {
            start = undefined;
        },
        { passive: true },
    );
    body.addEventListener(
        "touchend",
        (event) => {
            const origin = start;
            start = undefined;
            const end = event.changedTouches[0];
            if (
                !origin ||
                !end ||
                origin.identifier !== end.identifier ||
                event.touches.length ||
                !body.dataset.editorPage ||
                window.getSelection()?.type === "Range"
            )
                return;
            const dx = end.clientX - origin.clientX;
            if (Math.abs(dx) < 56 || Math.abs(dx) < Math.abs(end.clientY - origin.clientY) * 1.5)
                return;
            const page = dx < 0 ? "edit" : "read";
            if (body.dataset.editorPage !== page) change(page);
        },
        { passive: true },
    );
};

export const mountEditorSettings = (gear: HTMLElement): void => {
    const gearButton = gear.querySelector<HTMLButtonElement>(":scope > button");
    const placeGearMenu = (): void => {
        const { top, bottom } = gear.getBoundingClientRect();
        const below = document.documentElement.clientHeight - bottom;
        gear.classList.toggle("opens-up", top > below);
        gear.style.setProperty("--gear-room", `${Math.max(top, below) - 12}px`);
    };
    const setGearOpen = (open: boolean): void => {
        if (open) placeGearMenu();
        gear.classList.toggle("open", open);
        gearButton?.setAttribute("aria-expanded", String(open));
    };
    window.addEventListener("resize", () => {
        if (gear.classList.contains("open")) placeGearMenu();
    });
    mountEditorLayout(gear.querySelector("#editor-layout") as HTMLSelectElement, () =>
        setGearOpen(false),
    );
    gear.querySelector("#split-preview")?.addEventListener("click", () => {
        setGearOpen(false);
        gearButton?.focus();
    });
    gearButton?.addEventListener("click", () => {
        setGearOpen(!gear.classList.contains("open"));
    });
    gear.addEventListener("keydown", (ev) => {
        if (ev.target instanceof HTMLOptionElement) return;
        if (ev.key === "Escape") {
            ev.preventDefault();
            ev.stopPropagation();
            setGearOpen(false);
            gearButton?.focus();
        }
    });
    document.addEventListener("click", (ev) => {
        if (!gear.contains(ev.target as Node)) {
            setGearOpen(false);
        }
    });
};
