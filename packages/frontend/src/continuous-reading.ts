import type { workspaceFetch } from "../../workspace/src/connection.js";
import type { focusNavTree, ReadingNavRoot } from "./nav-focus.js";
import type { readWithVisibleRetry } from "./visible-read.js";

type ReadingMode = "joined" | "compact" | "separate";

export interface ReadingFollow {
    path: string;
    signal: AbortSignal;
    activate: (swap: () => void, changesSurface?: boolean) => void;
    finished: () => void;
}

/** Embedded in both workspace pages and published readers. */
export function mountContinuousReading(
    request: typeof workspaceFetch,
    published: boolean,
    focusPage: typeof focusNavTree,
    readVisible: typeof readWithVisibleRetry,
): void {
    const toggle = document.querySelector<HTMLButtonElement>("#continuous-reading");
    const tree = document.getElementById("nav-docs");
    const menu = document.getElementById("reading-layout-menu");
    if (!toggle || !menu || !tree) return;
    const editor = document.body.classList.contains("edit");
    const preference = "docs:continuous-reading";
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
              setLayout: () => void;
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
        const articleOf = (surface: HTMLElement) =>
            surface.matches("article") ? surface : (surface.querySelector("article") ?? surface);
        const anchors = new WeakMap<HTMLElement, Element>();
        const contentAnchor = (surface: HTMLElement) => {
            const cached = anchors.get(surface);
            if (cached && surface.contains(cached)) return cached;
            const first =
                surface.querySelector("article > :not(.doc-title, .errors)") ??
                surface.querySelector(":scope > :not(.reading-page-title)");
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
                          markdown: !node.matches("[data-subformat-nav], [data-root-resource]"),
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
                entry.markdown,
                entry.link.href,
                entry.title,
                entry.manifest,
            ]),
        ]);
        if (stream?.primary === primary && stream.path === path && stream.key === key) {
            if (scroller.dataset.continuous !== mode) stream.setLayout();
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
        const layoutTemplates = new Map(
            [
                ...document.querySelectorAll<HTMLTemplateElement>("template[data-reading-layout]"),
            ].map((template) => [`/${template.dataset.readingLayout}`, template]),
        );
        const layoutRequests = new Map<HTMLElement, AbortController>();
        const layoutDone = new WeakSet<HTMLElement>();
        const cancelLayout = (section: HTMLElement) => {
            layoutRequests.get(section)?.abort();
            layoutRequests.delete(section);
        };
        const restoreAnchors = new WeakMap<HTMLElement, () => void>();
        const loaded = new WeakSet<HTMLElement>();
        const renderedPages = new WeakMap<HTMLElement, string>();
        const bodyBlocks = (surface: HTMLElement) =>
            articleOf(surface).querySelectorAll(":scope > :not(.doc-title, .errors)");
        const readingAnchor = (surface: HTMLElement) => {
            const article = articleOf(surface);
            if (!article.matches("article")) return { element: contentAnchor(surface), index: -1 };
            const blocks = article.children;
            const line = readingLine();
            let low = 0;
            let high = blocks.length;
            while (low + 1 < high) {
                const mid = (low + high) >>> 1;
                if ((blocks[mid]?.getBoundingClientRect().top ?? Infinity) <= line) low = mid;
                else high = mid;
            }
            const block = blocks[low];
            return {
                element: block?.getClientRects().length ? block : contentAnchor(surface),
                index: article.classList.contains("reading-layout") ? low : -1,
            };
        };
        const afterAnchor = (surface: HTMLElement, index: number) =>
            (index >= 0 ? bodyBlocks(surface)[index] : undefined) ?? contentAnchor(surface);
        const updateSection = (section: HTMLElement, update: () => void) => {
            restorePosition();
            rememberPosition();
            update();
            if (!position.element.isConnected)
                position.element = afterAnchor(section, position.index);
            restorePosition();
            sizes.observe(section);
            scheduleMark();
        };
        const loadLayout = async (section: HTMLElement) => {
            const entry = sections.get(section);
            if (
                !entry?.markdown ||
                loaded.has(section) ||
                layoutDone.has(section) ||
                layoutRequests.has(section)
            )
                return;
            const template = layoutTemplates.get(entry.path);
            if (published && !template) return;
            const requestController = new AbortController();
            layoutRequests.set(section, requestController);
            const signal = requestController.signal;
            try {
                let html: string;
                if (template && !template.dataset.src) html = template.innerHTML;
                else {
                    const query = new URLSearchParams({ route: entry.path, lang: language });
                    const response = template?.dataset.src
                        ? await fetch(template.dataset.src, { signal })
                        : await request(`/api/reading-layout?${query}`, { signal }, workspace);
                    if (signal.aborted || !response.ok) return;
                    html = await response.text();
                }
                if (signal.aborted || !section.isConnected) return;
                layoutDone.add(section);
                if (!html) return;
                const placeholder = section.querySelector(":scope > .reading-placeholder");
                if (!placeholder) return;
                updateSection(section, () => {
                    placeholder.outerHTML = html;
                    const title = section.querySelector<HTMLElement>(".reading-page-title");
                    const first = section.querySelector(".reading-layout")?.firstElementChild;
                    if (
                        title &&
                        first?.matches("h1,h2") &&
                        first.textContent?.trim() === entry.title
                    )
                        title.hidden = true;
                });
            } catch {
                // The complete page loads independently of the preliminary layout.
            } finally {
                if (layoutRequests.get(section) === requestController)
                    layoutRequests.delete(section);
            }
        };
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
        const visibleSections = new Set<HTMLElement>();
        const requests = new Map<HTMLElement, AbortController>();
        let loading: HTMLElement | undefined;
        let loadTimer = 0;
        let settleTimer = 0;
        const cancelLoad = (section: HTMLElement) => {
            requests.get(section)?.abort();
            requests.delete(section);
            if (loading === section) loading = undefined;
        };
        const cancelLoads = () => {
            for (const section of requests.keys()) cancelLoad(section);
        };
        const scheduleLoad = (delay = 100) => {
            if (!loadTimer && !loading && !settleTimer && visibleSections.size && !signal.aborted)
                loadTimer = window.setTimeout(loadVisible, delay);
        };
        const loadVisible = () => {
            loadTimer = 0;
            if (signal.aborted || settleTimer || loading) return;
            if (scroller.closest('main[aria-busy="true"]')) {
                scheduleLoad();
                return;
            }
            const current = surfaces[atReadingLine()];
            const section =
                current && visibleSections.has(current) && !requests.has(current)
                    ? current
                    : [...visibleSections].find((item) => !requests.has(item));
            if (section) void load(section);
        };
        const load = async (section: HTMLElement): Promise<void> => {
            const entry = sections.get(section);
            if (!entry) return;
            const requestController = new AbortController();
            const signal = requestController.signal;
            requests.set(section, requestController);
            loading = section;
            const template = templates.get(entry.path);
            try {
                const html = await readVisible(section, signal, async () => {
                    if (template && !template.dataset.src) return template.innerHTML;
                    const query = new URLSearchParams({ route: entry.path, lang: language });
                    try {
                        const response = template?.dataset.src
                            ? await fetch(template.dataset.src, { signal })
                            : await request(`/api/reading-page?${query}`, { signal }, workspace);
                        if (!response.ok) throw new Error(String(response.status));
                        return await response.text();
                    } catch (error) {
                        // A chapter in backoff must not block other visible chapters.
                        if (!signal.aborted && loading === section) {
                            loading = undefined;
                            scheduleLoad(16);
                        }
                        throw error;
                    }
                });
                if (html === undefined || signal.aborted) return;
                if (template?.dataset.src) {
                    template.innerHTML = html;
                    delete template.dataset.src;
                }
                cancelLayout(section);
                updateSection(section, () => {
                    const label = section.querySelector<HTMLElement>(
                        ":scope > .reading-page-title",
                    );
                    if (label) label.hidden = false;
                    section.innerHTML = html;
                    section.removeAttribute("aria-busy");
                    if (pane) renderedPages.set(section, html);
                    prepareContent(section, entry, label);
                    loaded.add(section);
                });
            } finally {
                if (requests.get(section) === requestController) {
                    requests.delete(section);
                    if (loading === section) loading = undefined;
                    visibleSections.delete(section);
                    if (loaded.has(section)) observer.unobserve(section);
                    scheduleLoad(16);
                }
            }
        };
        const observer = new IntersectionObserver(
            (changes) => {
                for (const change of changes) {
                    const section = change.target as HTMLElement;
                    const visible = change.isIntersecting && section.isConnected;
                    section.toggleAttribute("data-reading-visible", visible);
                    if (visible && section.hasAttribute("aria-busy")) visibleSections.add(section);
                    else visibleSections.delete(section);
                    if (visible) void loadLayout(section);
                    else {
                        cancelLayout(section);
                        cancelLoad(section);
                    }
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
        let lastScrollTime = performance.now();
        // Content coordinates isolate layout changes from concurrent wheel or touch movement.
        const offsetOf = (element: Element) =>
            element.getBoundingClientRect().top -
            scroller.getBoundingClientRect().top +
            scroller.scrollTop;
        // Reader file wrappers use display: contents and have no measurable box.
        const pageBox = (surface: HTMLElement) =>
            surface === primary && !pane ? articleOf(surface) : surface;
        let position: { element: Element; index: number; offset: number; scroll: number };
        const rememberPosition = (index = atReadingLine()) => {
            const surface = surfaces[index] ?? primary;
            // In a divider, hold the upcoming page rather than the end of the preceding card.
            const next = surfaces[index + 1];
            const anchor = readingAnchor(
                next && pageBox(surface).getBoundingClientRect().bottom <= readingLine()
                    ? next
                    : surface,
            );
            position = { ...anchor, offset: offsetOf(anchor.element), scroll: scroller.scrollTop };
        };
        const restorePosition = () => {
            if (!position.element.isConnected || !scroller.clientHeight) return;
            const offset = offsetOf(position.element);
            const delta = offset - position.offset;
            if (!delta) return;
            position.offset = offset;
            const scroll = scroller.scrollTop;
            // A shorter document can already have clamped scrollTop to its new maximum.
            const clamped =
                delta < 0 &&
                scroll < position.scroll &&
                scroll + scroller.clientHeight >= scroller.scrollHeight - 1;
            scroller.scrollTop = (clamped ? position.scroll : scroll) + delta;
            position.scroll = scroller.scrollTop;
            lastScrollTop = clamped ? position.scroll : lastScrollTop + (position.scroll - scroll);
        };
        // Embedded viewers can resize long after their section's HTML was installed.
        const sizes = new ResizeObserver(restorePosition);
        sizes.observe(before);
        sizes.observe(pageBox(primary));
        let readingInput = false;
        let scrollIntent = editorResume?.path === path;
        let candidate = selected;
        const nav: ReadingNavRoot | null = document.getElementById("nav-groups");
        const clearTarget = (restore = false) => {
            if (!nav?.readingTarget) return;
            delete nav.readingTarget;
            const current = entries[selected];
            if (
                restore &&
                current &&
                current.path === document.body.dataset.documentPath &&
                (!pane || pane.classList.contains("active")) &&
                !scroller.closest('main[aria-busy="true"]')
            )
                focusPage(nav, current.link, true);
        };
        const cancelFollow = () => {
            clearTimeout(timer);
            follow?.abort();
            follow = undefined;
        };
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
                settleTimer ||
                scroller.closest('main[aria-busy="true"]') ||
                atReadingLine() !== index
            )
                return;
            const anchor = readingAnchor(section);
            const top = anchor.element.getBoundingClientRect().top;
            clearTarget();
            cancelLayout(section);
            cancelLoad(section);
            if (changesSurface || primary.matches(".pane-resource")) {
                editorResume = { path: entry.path, offset: top };
                stop();
                swap();
                refresh();
                return;
            }
            for (const page of [primary, section])
                page.dispatchEvent(new Event("docs:before-reading-move", { bubbles: true }));
            sizes.unobserve(pageBox(primary));
            sizes.unobserve(section);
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
            sizes.observe(demoted);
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
                (anchor.element.isConnected
                    ? anchor.element
                    : afterAnchor(primary, anchor.index)
                ).getBoundingClientRect().top - top;
            lastScrollTop = scroller.scrollTop;
            rememberPosition();
            sizes.observe(pageBox(primary));
            scheduleMark();
            scheduleLoad();
        };
        const mark = () => {
            scrollFrame = 0;
            if (scroller.closest('main[aria-busy="true"]')) return;
            restorePosition();
            const index = atReadingLine();
            rememberPosition(index);
            if (!readingInput) return;
            const entry = entries[index];
            const section = surfaces[index];
            if (!entry || !section) return;
            if (candidate !== index) {
                candidate = index;
                cancelFollow();
                if (index === selected || entry.linkOnly) clearTarget(true);
                else if (nav) {
                    nav.readingTarget = entry.link;
                    focusPage(nav, entry.link, true);
                }
                if (loading && loading !== section && section.hasAttribute("aria-busy")) {
                    cancelLoad(loading);
                    scheduleLoad(0);
                }
            }
            if (settleTimer) return;
            if (pane && index !== selected && !entry.linkOnly && !follow) {
                const request = new AbortController();
                follow = request;
                timer = window.setTimeout(
                    () => {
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
                                    finished: () => {
                                        if (
                                            !request.signal.aborted &&
                                            index !== selected &&
                                            atReadingLine() === index
                                        ) {
                                            clearTarget(true);
                                            candidate = selected;
                                            readingInput = false;
                                            scrollIntent = false;
                                        }
                                    },
                                },
                            }),
                        );
                    },
                    Math.max(0, 90 - (performance.now() - lastScrollTime)),
                );
            }
            if (!pane && index !== selected && loaded.has(section)) {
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
        const armScroll = () => {
            scrollIntent = true;
        };
        const startReading = () => {
            armScroll();
            readingInput = true;
            scheduleMark();
        };
        scroller.addEventListener("pointerenter", armScroll, { signal });
        scroller.addEventListener("wheel", startReading, { passive: true, signal });
        scroller.addEventListener("touchmove", startReading, { passive: true, signal });
        document.addEventListener(
            "pointerdown",
            (event) => {
                const target = event.target;
                if (!(target instanceof Element)) return;
                if (target.closest("#sidebar") && !target.closest("a[href]")) return;
                scrollIntent =
                    scroller.contains(target) &&
                    !target.closest("a, button, input, select, textarea, [contenteditable=true]");
                if (!scrollIntent) {
                    readingInput = false;
                    cancelFollow();
                    clearTarget(true);
                    candidate = selected;
                }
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
                    armScroll();
            },
            { signal },
        );
        scroller.addEventListener(
            "scroll",
            () => {
                const distance = Math.abs(scroller.scrollTop - lastScrollTop);
                if (!distance) return;
                // Wheel events inside a file iframe can scroll this pane without bubbling out.
                if (
                    scrollIntent ||
                    (!readingInput &&
                        scroller.matches(":hover") &&
                        scroller.querySelector("iframe"))
                )
                    readingInput = true;
                const now = performance.now();
                const elapsed = Math.max(16, now - lastScrollTime);
                lastScrollTime = now;
                lastScrollTop = scroller.scrollTop;
                const height = scroller.clientHeight;
                if (readingInput && (distance > height / 2 || distance / elapsed > height / 450)) {
                    if (!settleTimer) {
                        cancelLoads();
                        cancelFollow();
                        clearTimeout(loadTimer);
                        loadTimer = 0;
                    }
                    clearTimeout(settleTimer);
                    settleTimer = window.setTimeout(() => {
                        settleTimer = 0;
                        scheduleMark();
                        scheduleLoad(0);
                    }, 120);
                }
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
                scrollIntent = true;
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
            setLayout() {
                rememberPosition();
                scroller.dataset.continuous = mode;
                restorePosition();
            },
            close() {
                controller.abort();
                cancelLoads();
                cancelFollow();
                for (const controller of layoutRequests.values()) controller.abort();
                layoutRequests.clear();
                clearTarget(true);
                clearTimeout(settleTimer);
                clearTimeout(loadTimer);
                cancelAnimationFrame(scrollFrame);
                observer.disconnect();
                sizes.disconnect();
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
        rememberPosition();
    }
    let frame = 0;
    const schedule = () => {
        if (frame) return;
        frame = requestAnimationFrame(() => {
            frame = 0;
            refresh();
        });
    };
    const options = [...menu.querySelectorAll<HTMLButtonElement>("[data-reading-value]")];
    const syncMode = () => {
        toggle.dataset.readingMode = mode;
        for (const option of options)
            option.setAttribute("aria-checked", String(option.dataset.readingValue === mode));
    };
    syncMode();
    menu.addEventListener("beforetoggle", (event) => {
        const opened = (event as ToggleEvent).newState === "open";
        toggle.setAttribute("aria-expanded", String(opened));
        if (!opened) return;
        menu.dataset.theme = document.documentElement.dataset.theme ?? "auto";
        const rect = toggle.getBoundingClientRect();
        const below = innerHeight - rect.bottom;
        const above = below < 200 && rect.top > below;
        menu.style.left = `${Math.max(8, Math.min(rect.left, innerWidth - 272))}px`;
        menu.style.top = above ? "auto" : `${rect.bottom + 6}px`;
        menu.style.bottom = above ? `${innerHeight - rect.top + 6}px` : "auto";
        menu.style.maxHeight = `${Math.max(60, (above ? rect.top : below) - 14)}px`;
    });
    const openMenu = () => {
        menu.showPopover();
        menu.querySelector<HTMLElement>('[aria-checked="true"]')?.focus({ preventScroll: true });
    };
    toggle.addEventListener("click", (event) => {
        event.preventDefault();
        if (menu.matches(":popover-open")) menu.hidePopover();
        else openMenu();
    });
    toggle.addEventListener("keydown", (event) => {
        if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
        event.preventDefault();
        openMenu();
    });
    menu.addEventListener("keydown", (event) => {
        const index = options.indexOf(document.activeElement as HTMLButtonElement);
        let next: number;
        switch (event.key) {
            case "Home":
                next = 0;
                break;
            case "End":
                next = options.length - 1;
                break;
            case "ArrowDown":
                next = (index + 1) % options.length;
                break;
            case "ArrowUp":
                next = (index + options.length - 1) % options.length;
                break;
            case "Escape":
                event.preventDefault();
                menu.hidePopover();
                toggle.focus({ preventScroll: true });
                return;
            case "Tab":
                menu.hidePopover();
                toggle.focus({ preventScroll: true });
                return;
            default:
                return;
        }
        event.preventDefault();
        options[next]?.focus({ preventScroll: true });
    });
    for (const option of options)
        option.addEventListener("click", () => {
            menu.hidePopover();
            toggle.focus({ preventScroll: true });
            const selected = option.dataset.readingValue as ReadingMode;
            if (selected === mode) return;
            mode = selected;
            syncMode();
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
            "data-subformat-nav",
            "data-root-resource",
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
