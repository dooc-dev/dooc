import type { workspaceFetch } from "../../workspace/src/connection.js";
import type { focusNavTree } from "./nav-focus.js";

type ReadingMode = "joined" | "compact" | "separate";

export interface ReadingFollow {
    path: string;
    signal: AbortSignal;
    activate: (swap: () => void, changesSurface?: boolean) => void;
}

/** Embedded in both workspace pages and published readers. */
export function mountContinuousReading(
    request: typeof workspaceFetch,
    published: boolean,
    focusPage: typeof focusNavTree,
    layouts: Record<ReadingMode, { label: string; icon: string }>,
): void {
    const toggle = document.querySelector<HTMLButtonElement>("#continuous-reading");
    const tree = document.getElementById("nav-docs");
    if (!toggle || !tree) return;
    const editor = document.body.classList.contains("edit");
    const preference = "docs:continuous-reading";
    const nextMode: Record<ReadingMode, ReadingMode> = {
        joined: "compact",
        compact: "separate",
        separate: "joined",
    };
    let mode: ReadingMode = "joined";
    let editorResume: { path: string; offset: number } | undefined;
    try {
        const saved = localStorage.getItem(preference);
        if (saved === "0" || saved === "separate") mode = "separate";
        else if (saved === "compact") mode = "compact";
    } catch {}
    let stream:
        | {
              primary: HTMLElement;
              path: string;
              key: string;
              anchor: () => Element;
              close: () => void;
          }
        | undefined;
    const stop = () => {
        stream?.close();
        stream = undefined;
    };
    function refresh(): void {
        const main = document.querySelector("main");
        const pane = editor ? main?.querySelector<HTMLElement>(".preview-pane.active") : null;
        const scroller = pane ?? main;
        const initial = pane
            ? pane.querySelector<HTMLElement>(
                  ":scope > .preview-content:not([hidden]), :scope > .pane-resource:not([hidden])",
              )
            : main?.querySelector<HTMLElement>(
                  ":scope > :not(.page-actions, .reading-neighbors, noscript)",
              );
        const path = document.body.dataset.documentPath;
        if (mode === "separate" || !scroller?.clientHeight || !initial || !path) {
            stop();
            return;
        }
        let primary = initial;
        const articleOf = (surface: HTMLElement) => surface.querySelector("article") ?? surface;
        const anchors = new WeakMap<HTMLElement, Element>();
        const contentAnchor = (surface: HTMLElement) => {
            const cached = anchors.get(surface);
            if (cached && surface.contains(cached)) return cached;
            const first =
                surface.querySelector("article > :not(.doc-title, .errors)") ??
                surface.querySelector(":scope > :not(.reading-page-title, .reading-placeholder)");
            if (first) anchors.set(surface, first);
            return first ?? surface;
        };
        const primaryTop = () => articleOf(primary).getBoundingClientRect().top;
        const pages = [
            ...document.querySelectorAll<HTMLElement>(
                "#nav-docs[data-reading-path], #nav-docs [data-reading-path]",
            ),
        ];
        const entries = pages.flatMap((node) => {
            const link =
                node === tree
                    ? document.querySelector<HTMLAnchorElement>("#site-title[href]")
                    : node.querySelector<HTMLAnchorElement>(":scope > .nav-row > a[href]");
            const path = node.dataset.readingPath;
            return link && path
                ? [
                      {
                          path,
                          manifest: node.dataset.documentManifest ?? "",
                          linkOnly: node.hasAttribute("data-reading-link"),
                          link,
                          title: link.textContent?.trim() || link.title,
                      },
                  ]
                : [];
        });
        let selected = entries.findIndex((entry) => entry.path === path);
        const current = entries[selected];
        if (!current || current.linkOnly || entries.length < 2) {
            stop();
            return;
        }
        const workspace = pane?.dataset.workspace;
        const language = pane?.dataset.language ?? document.body.dataset.contentLanguage ?? "";
        const key = JSON.stringify([
            workspace,
            language,
            entries.map((entry) => [
                entry.path,
                entry.linkOnly,
                entry.link.href,
                entry.title,
                entry.manifest,
            ]),
        ]);
        if (stream?.primary === primary && stream.path === path && stream.key === key) {
            if (scroller.dataset.continuous !== mode) {
                const anchor = stream.anchor();
                const top = anchor.getBoundingClientRect().top;
                scroller.dataset.continuous = mode;
                scroller.scrollTop += anchor.getBoundingClientRect().top - top;
            }
            return;
        }
        stop();

        const controller = new AbortController();
        const { signal } = controller;
        const before = document.createElement("div");
        const after = document.createElement("div");
        const readingLine = () =>
            scroller.getBoundingClientRect().top + Math.min(scroller.clientHeight / 3, 120);
        before.className = after.className = "reading-neighbors";
        before.classList.add("reading-before");
        after.classList.add("reading-after");
        const sections = new Map<HTMLElement, (typeof entries)[number]>();
        const templates = new Map(
            [...document.querySelectorAll<HTMLTemplateElement>("template[data-route]")].map(
                (template) => [`/${template.dataset.route}`, template],
            ),
        );
        const restoreAnchors = new WeakMap<HTMLElement, () => void>();
        const loaded = new WeakSet<HTMLElement>();
        const renderedPages = new WeakMap<HTMLElement, string>();
        const prepareContent = (
            section: HTMLElement,
            entry: (typeof entries)[number],
            label: Element | null,
        ) => {
            const original: [Element, string, string | null][] = [];
            const set = (el: Element, attribute: string, value: string) => {
                const previous = el.getAttribute(attribute);
                if (previous === value) return;
                original.push([el, attribute, previous]);
                el.setAttribute(attribute, value);
            };
            const firstBlock = section.querySelector("article > :not(.doc-title, .errors)");
            if (
                label &&
                !(firstBlock?.matches("h1,h2") && firstBlock.textContent?.trim() === entry.title)
            )
                section.prepend(label);
            // A section link keeps its shareable URL even when two documents use the same slug.
            const ids = new Map<string, string>();
            for (const node of section.querySelectorAll<HTMLElement>(
                ":is(h1,h2,h3,h4,h5,h6,legend,.term-description)[id]",
            )) {
                const scoped = `reading-${entry.path}-${node.id}`;
                ids.set(node.id, scoped);
                set(node, "id", scoped);
            }
            for (const link of section.querySelectorAll<HTMLElement>(
                "[data-toc-target], [aria-describedby], [aria-labelledby]",
            )) {
                for (const attribute of [
                    "data-toc-target",
                    "aria-describedby",
                    "aria-labelledby",
                ]) {
                    const value = link.getAttribute(attribute);
                    if (value)
                        set(
                            link,
                            attribute,
                            value
                                .split(/\s+/)
                                .map((id) => ids.get(id) ?? id)
                                .join(" "),
                        );
                }
            }
            for (const link of section.querySelectorAll<HTMLAnchorElement>('a[href^="#"]')) {
                const href = link.getAttribute("href") ?? "";
                const anchor = href.startsWith("#/")
                    ? href.split("#")[1]?.split("?")[0] === entry.path
                        ? href.split("#")[2]
                        : ""
                    : href.slice(1);
                if (!anchor) continue;
                if (!href.startsWith("#/")) set(link, "href", entry.link.href.split("#")[0] + href);
                try {
                    const id = decodeURIComponent(anchor);
                    set(link, "data-reading-anchor", ids.get(id) ?? id);
                } catch {}
            }
            if (original.length)
                restoreAnchors.set(section, () => {
                    for (const [el, attribute, previous] of original) {
                        if (previous === null) el.removeAttribute(attribute);
                        else el.setAttribute(attribute, previous);
                    }
                });
        };
        const load = async (section: HTMLElement): Promise<void> => {
            const entry = sections.get(section);
            if (!entry) return;
            section.setAttribute("aria-busy", "true");
            try {
                const template = templates.get(entry.path);
                let html: string;
                if (template && !template.dataset.src) html = template.innerHTML;
                else {
                    const query = new URLSearchParams({ route: entry.path, lang: language });
                    const response = template?.dataset.src
                        ? await fetch(template.dataset.src, { signal })
                        : await request(`/api/reading-page?${query}`, { signal }, workspace);
                    if (!response.ok) throw new Error(String(response.status));
                    html = await response.text();
                    if (!signal.aborted && template) {
                        template.innerHTML = html;
                        delete template.dataset.src;
                    }
                }
                if (signal.aborted || !section.isConnected) return;
                const previous = section.getBoundingClientRect();
                const top = scroller.scrollTop;
                const above = previous.bottom <= readingLine();
                const label = section.firstElementChild;
                section.innerHTML = html;
                section.removeAttribute("aria-busy");
                if (pane) renderedPages.set(section, html);
                prepareContent(section, entry, label);
                loaded.add(section);
                scheduleMark();
                if (above) {
                    scroller.scrollTop =
                        top + section.getBoundingClientRect().height - previous.height;
                    lastScrollTop = scroller.scrollTop;
                }
            } catch {
                if (signal.aborted) return;
                section.removeAttribute("aria-busy");
                const retry = document.createElement("button");
                retry.type = "button";
                retry.dataset.i18n = "Retry";
                retry.textContent =
                    (
                        window as Window & { __docsTranslate?: (key: string) => string }
                    ).__docsTranslate?.("Retry") ?? "Retry";
                retry.addEventListener(
                    "click",
                    () => {
                        retry.remove();
                        void load(section);
                    },
                    { once: true },
                );
                section.append(retry);
            }
        };
        const visibleSections = new Set<HTMLElement>();
        let loading = false;
        let loadTimer = 0;
        const scheduleLoad = () => {
            clearTimeout(loadTimer);
            loadTimer = 0;
            if (!loading && visibleSections.size && !signal.aborted)
                loadTimer = window.setTimeout(loadVisible, 100);
        };
        const loadVisible = async () => {
            loadTimer = 0;
            if (scroller.closest('main[aria-busy="true"]')) {
                scheduleLoad();
                return;
            }
            loading = true;
            for (const section of visibleSections) {
                if (signal.aborted || scroller.closest('main[aria-busy="true"]')) break;
                visibleSections.delete(section);
                observer.unobserve(section);
                await load(section);
                await new Promise(requestAnimationFrame);
            }
            loading = false;
            if (visibleSections.size) scheduleLoad();
        };
        const observer = new IntersectionObserver(
            (changes) => {
                for (const change of changes) {
                    const section = change.target as HTMLElement;
                    if (change.isIntersecting) visibleSections.add(section);
                    else visibleSections.delete(section);
                }
                scheduleLoad();
            },
            { root: scroller },
        );
        const createSection = (entry: (typeof entries)[number]) => {
            const section = document.createElement("section");
            section.className = "reading-section";
            section.dataset.readingPath = entry.path;
            section.setAttribute("aria-label", entry.title);
            const link = document.createElement("a");
            link.href = entry.link.href;
            link.textContent = entry.title;
            if (entry.link.dataset.jumpUrl) link.dataset.jumpUrl = entry.link.dataset.jumpUrl;
            const title = document.createElement("h2");
            title.className = "reading-page-title";
            title.append(link);
            section.append(title);
            sections.set(section, entry);
            return section;
        };
        // Chapter order stays fixed as the current page moves through the stream.
        const surfaces = entries.map((entry, index) => {
            if (index === selected) return primary;
            const section = createSection(entry);
            const divider = document.createElement("div");
            divider.className = "reading-divider";
            divider.setAttribute("aria-hidden", "true");
            if (index < selected) before.append(section, divider);
            else after.append(divider, section);
            const template = templates.get(entry.path);
            if (entry.linkOnly || (published && (!template || template.dataset.redirect)))
                return section;
            section.setAttribute("aria-busy", "true");
            const placeholder = document.createElement("div");
            placeholder.className = "reading-placeholder";
            placeholder.setAttribute("aria-hidden", "true");
            section.append(placeholder);
            observer.observe(section);
            return section;
        });
        const previousTop = primaryTop();
        scroller.dataset.continuous = mode;
        primary.before(before);
        if (pane) primary.after(after);
        else scroller.append(after);
        const offset = primaryTop() - previousTop;
        scroller.scrollTop += offset;

        const atReadingLine = () => {
            const y = readingLine();
            let low = 0;
            let high = surfaces.length;
            while (low + 1 < high) {
                const mid = (low + high) >>> 1;
                const page = surfaces[mid];
                // The first content block stays in place when the page toolbar moves.
                if (page && contentAnchor(page).getBoundingClientRect().top <= y) low = mid;
                else high = mid;
            }
            return low;
        };
        let follow: AbortController | undefined;
        let timer = 0;
        let scrollFrame = 0;
        let lastScrollTop = scroller.scrollTop;
        let readingInput = false;
        let candidate = selected;
        const nav = document.getElementById("nav-groups");
        const move = (
            to: HTMLElement & { moveBefore?: (node: Node, before: Node | null) => void },
            node: Node,
            reference: Node | null = null,
        ) => {
            if (to.moveBefore) to.moveBefore(node, reference);
            else to.insertBefore(node, reference);
        };
        // Keep neighboring chapters and the paragraph under the reading line in place.
        const promote = (index: number, swap: () => void, changesSurface = false) => {
            const section = surfaces[index];
            const entry = entries[index];
            const previous = entries[selected];
            if (
                !stream ||
                !section ||
                !entry ||
                !previous ||
                signal.aborted ||
                scroller.closest('main[aria-busy="true"]') ||
                atReadingLine() !== index
            )
                return;
            const anchor = contentAnchor(section);
            const top = anchor.getBoundingClientRect().top;
            if (changesSurface || primary.matches(".pane-resource")) {
                editorResume = { path: entry.path, offset: top };
                stop();
                swap();
                refresh();
                return;
            }
            for (const page of [primary, section])
                page.dispatchEvent(new Event("docs:before-reading-move", { bubbles: true }));
            const demoted = createSection(previous);
            const title = demoted.firstElementChild;
            title?.remove();
            if (index > selected) {
                before.append(demoted);
                while (after.firstChild && after.firstChild !== section)
                    move(before, after.firstChild);
            } else {
                after.prepend(demoted);
                while (before.lastChild && before.lastChild !== section)
                    move(after, before.lastChild, after.firstChild);
            }
            if (pane) {
                while (primary.firstChild) move(demoted, primary.firstChild);
            } else {
                while (before.nextSibling && before.nextSibling !== after)
                    move(demoted, before.nextSibling);
            }
            prepareContent(demoted, previous, title);
            loaded.add(demoted);
            if (loaded.has(section)) {
                section.querySelector(":scope > .reading-page-title")?.remove();
                restoreAnchors.get(section)?.();
                const original = renderedPages.get(section);
                if (original)
                    section.dispatchEvent(
                        new CustomEvent("docs:reading-content", {
                            bubbles: true,
                            detail: original,
                        }),
                    );
                if (!pane) primary = section.firstElementChild as HTMLElement;
                while (section.firstChild)
                    move(pane ? primary : scroller, section.firstChild, pane ? null : after);
            }
            observer.unobserve(section);
            sections.delete(section);
            visibleSections.delete(section);
            section.remove();
            surfaces[selected] = demoted;
            surfaces[index] = primary;
            selected = index;
            stream.path = entry.path;
            stream.primary = primary;
            swap();
            scroller.dispatchEvent(new Event("docs:reading-moved", { bubbles: true }));
            scroller.scrollTop +=
                (anchor.isConnected ? anchor : contentAnchor(primary)).getBoundingClientRect().top -
                top;
            lastScrollTop = scroller.scrollTop;
            scheduleMark();
        };
        const mark = () => {
            scrollFrame = 0;
            if (!readingInput || scroller.closest('main[aria-busy="true"]')) return;
            const index = atReadingLine();
            const entry = entries[index];
            if (!entry) return;
            if (candidate !== index) {
                candidate = index;
                clearTimeout(timer);
                follow?.abort();
                if (pane && index !== selected && !entry.linkOnly) {
                    const request = new AbortController();
                    follow = request;
                    timer = window.setTimeout(() => {
                        pane.dispatchEvent(
                            new CustomEvent<ReadingFollow>("docs:follow-chapter", {
                                bubbles: true,
                                detail: {
                                    path: entry.path,
                                    signal: request.signal,
                                    activate: (swap, changesSurface) => {
                                        if (!request.signal.aborted)
                                            promote(index, swap, changesSurface);
                                    },
                                },
                            }),
                        );
                    }, 90);
                }
            }
            const section = surfaces[index];
            if (!pane && index !== selected && section && loaded.has(section)) {
                promote(index, () => {
                    const route = new URL(entry.link.href);
                    const navigation = globalThis.__doocAppNavigation;
                    if (!published) {
                        const current = navigation?.page ?? new URL(location.href);
                        for (const key of ["lang", "version", "manifest"]) {
                            const value = current.searchParams.get(key);
                            if (value !== null && !route.searchParams.has(key))
                                route.searchParams.set(key, value);
                        }
                    }
                    history.replaceState(history.state, "", navigation?.href(route) ?? route.href);
                    document.body.dataset.documentPath = entry.path;
                    document.body.dataset.documentManifest = entry.manifest;
                    const title = templates.get(entry.path)?.dataset.title;
                    if (title || scroller.hasAttribute("data-use-page-title"))
                        document.title = title ?? entry.title;
                    focusPage(nav, entry.link, true);
                    document.dispatchEvent(new Event("dooc:document-changed"));
                    document.dispatchEvent(new Event("docs:page-shown"));
                });
            }
            if (pane && index === selected)
                pane.dispatchEvent(
                    new CustomEvent("docs:reading-line", { bubbles: true, detail: readingLine() }),
                );
        };
        const scheduleMark = () => {
            if (!scrollFrame) scrollFrame = requestAnimationFrame(mark);
        };
        const startReading = () => {
            readingInput = true;
        };
        scroller.addEventListener("wheel", startReading, { passive: true, signal });
        scroller.addEventListener("touchmove", startReading, { passive: true, signal });
        document.addEventListener(
            "pointerdown",
            (event) => {
                const target = event.target;
                readingInput =
                    target instanceof Element &&
                    scroller.contains(target) &&
                    !target.closest("a, button, input, select, textarea, [contenteditable=true]");
            },
            { capture: true, signal },
        );
        document.addEventListener(
            "keydown",
            (event) => {
                if (
                    event.target instanceof Node &&
                    (scroller.contains(event.target) ||
                        (!pane && event.target === document.body)) &&
                    [" ", "ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End"].includes(
                        event.key,
                    )
                )
                    startReading();
            },
            { signal },
        );
        scroller.addEventListener(
            "scroll",
            () => {
                if (scroller.scrollTop === lastScrollTop) return;
                lastScrollTop = scroller.scrollTop;
                if (loadTimer) scheduleLoad();
                scheduleMark();
            },
            { signal, passive: true },
        );
        scroller.addEventListener(
            "click",
            (event) => {
                if (
                    event.defaultPrevented ||
                    event.button ||
                    event.metaKey ||
                    event.ctrlKey ||
                    event.shiftKey ||
                    event.altKey
                )
                    return;
                const link =
                    event.target instanceof Element
                        ? event.target.closest<HTMLElement>("[data-reading-anchor]")
                        : null;
                const heading = link
                    ?.closest(".reading-section")
                    ?.querySelector(`#${CSS.escape(link.dataset.readingAnchor ?? "")}`);
                if (!heading || link?.hasAttribute("data-toc-target")) return;
                readingInput = true;
                event.preventDefault();
                heading.dispatchEvent(new Event("docs:reveal-section", { bubbles: true }));
                heading.scrollIntoView({ block: "start" });
            },
            { signal },
        );
        stream = {
            key,
            path,
            primary,
            anchor: () => contentAnchor(surfaces[atReadingLine()] ?? primary),
            close() {
                controller.abort();
                follow?.abort();
                clearTimeout(timer);
                clearTimeout(loadTimer);
                cancelAnimationFrame(scrollFrame);
                observer.disconnect();
                const top = primaryTop();
                before.remove();
                after.remove();
                delete scroller.dataset.continuous;
                if (primary.isConnected) {
                    const offset = primaryTop() - top;
                    scroller.scrollTop += offset;
                }
            },
        };
        if (editorResume?.path === path) {
            scroller.scrollTop +=
                contentAnchor(primary).getBoundingClientRect().top - editorResume.offset;
            lastScrollTop = scroller.scrollTop;
            editorResume = undefined;
        }
    }
    let frame = 0;
    const schedule = () => {
        if (frame) return;
        frame = requestAnimationFrame(() => {
            frame = 0;
            refresh();
        });
    };
    const syncButton = () => {
        const { label, icon } = layouts[mode];
        toggle.dataset.readingMode = mode;
        toggle.innerHTML = icon;
        toggle.dataset.i18nTitle = toggle.dataset.i18nAriaLabel = label;
        toggle.title =
            (window as Window & { __docsTranslate?: (key: string) => string }).__docsTranslate?.(
                label,
            ) ?? label;
        toggle.setAttribute("aria-label", toggle.title);
    };
    syncButton();
    toggle.addEventListener("click", () => {
        mode = nextMode[mode];
        syncButton();
        try {
            localStorage.setItem(preference, mode);
        } catch {}
        refresh();
    });
    document.addEventListener("docs:before-page-shown", stop);
    document.addEventListener("docs:page-shown", schedule);
    document.addEventListener("dooc:document-changed", schedule);
    document.addEventListener("docs:panes-changed", schedule);
    document.addEventListener("docs:editor-layout", schedule);
    new MutationObserver(schedule).observe(tree, {
        childList: true,
        characterData: true,
        subtree: true,
        attributes: true,
        attributeFilter: [
            "data-reading-path",
            "data-reading-link",
            "data-document-manifest",
            "href",
        ],
    });
    document.addEventListener("change", (event) => {
        const select = event.target;
        if (!(select instanceof HTMLSelectElement) || !select.closest(".reader-language")) return;
        const url = new URL(globalThis.__doocAppNavigation?.page ?? location.href);
        url.searchParams.set("lang", select.value);
        const link = document.createElement("a");
        link.href = url.pathname + url.search + url.hash;
        document.body.append(link);
        link.click();
        link.remove();
    });
    schedule();
}
