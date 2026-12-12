import type { workspaceFetch } from "../../workspace/src/connection.js";
import type { focusNavTree } from "./nav-focus.js";

type ReadingMode = "joined" | "compact" | "separate";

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
    let resume: { path: string; offset: number } | undefined;
    try {
        const saved = localStorage.getItem(preference);
        if (saved === "0" || saved === "separate") mode = "separate";
        else if (saved === "compact") mode = "compact";
    } catch {}
    let stream:
        | {
              primary: HTMLElement;
              key: string;
              visible: () =>
                  | { link: HTMLAnchorElement; path: string; anchor: Element; offset: number }
                  | undefined;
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
        const primary = pane
            ? pane.querySelector<HTMLElement>(
                  ":scope > .preview-content:not([hidden]), :scope > .pane-resource:not([hidden])",
              )
            : main?.querySelector<HTMLElement>(
                  ":scope > :not(.page-actions, .reading-neighbors, noscript)",
              );
        const path = editor ? document.body.dataset.documentPath : main?.dataset.readingPath;
        // The reader finishes its normal navigation before restoring the position in this chapter.
        const primaryTop = () =>
            (primary?.querySelector("article") ?? primary)?.getBoundingClientRect().top ?? 0;
        if (mode === "separate" && resume && scroller && path === resume.path) {
            scroller.scrollTop += primaryTop() - resume.offset;
            resume = undefined;
        }
        if (mode === "separate" || !scroller?.clientHeight || !primary || !path) {
            stop();
            return;
        }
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
                          linkOnly: node.hasAttribute("data-reading-link"),
                          link,
                          title: link.textContent?.trim() || link.title,
                      },
                  ]
                : [];
        });
        const selected = entries.findIndex((entry) => entry.path === path);
        const current = entries[selected];
        if (!current || current.linkOnly || entries.length < 2) {
            stop();
            return;
        }
        const workspace = pane?.dataset.workspace;
        const language = pane?.dataset.language ?? document.body.dataset.contentLanguage ?? "";
        const key = JSON.stringify([
            path,
            workspace,
            language,
            entries.map((entry) => [entry.path, entry.linkOnly, entry.link.href, entry.title]),
        ]);
        if (stream?.primary === primary && stream.key === key) {
            if (scroller.dataset.continuous !== mode) {
                const anchor =
                    stream.visible()?.anchor ?? primary.querySelector("article") ?? primary;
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
                if (signal.aborted) return;
                const previous = section.getBoundingClientRect();
                const top = scroller.scrollTop;
                const above = previous.bottom <= readingLine();
                const label = section.firstElementChild;
                section.innerHTML = html;
                section.removeAttribute("aria-busy");
                const firstBlock = section.querySelector("article > :not(.doc-title, .errors)");
                if (
                    label &&
                    !(
                        firstBlock?.matches("h1,h2") &&
                        firstBlock.textContent?.trim() === entry.title
                    )
                )
                    section.prepend(label);
                // A section link keeps its shareable URL even when two documents use the same slug.
                const ids = new Map<string, string>();
                for (const node of section.querySelectorAll<HTMLElement>(
                    ":is(h1,h2,h3,h4,h5,h6,legend,.term-description)[id]",
                )) {
                    const scoped = `reading-${entry.path}-${node.id}`;
                    ids.set(node.id, scoped);
                    node.id = scoped;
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
                            link.setAttribute(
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
                    if (!href.startsWith("#/")) link.href = entry.link.href.split("#")[0] + href;
                    try {
                        const id = decodeURIComponent(anchor);
                        link.dataset.readingAnchor = ids.get(id) ?? id;
                    } catch {}
                }
                if (above)
                    scroller.scrollTop =
                        top + section.getBoundingClientRect().height - previous.height;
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
        const loadVisible = async () => {
            if (loading) return;
            loading = true;
            for (const section of visibleSections) {
                if (signal.aborted) break;
                visibleSections.delete(section);
                observer.unobserve(section);
                await load(section);
                await new Promise(requestAnimationFrame);
            }
            loading = false;
        };
        const observer = new IntersectionObserver(
            (changes) => {
                for (const change of changes) {
                    const section = change.target as HTMLElement;
                    if (change.isIntersecting) visibleSections.add(section);
                    else visibleSections.delete(section);
                }
                void loadVisible();
            },
            { root: scroller },
        );
        entries.forEach((entry, index) => {
            if (index === selected) return;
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
            const divider = document.createElement("div");
            divider.className = "reading-divider";
            divider.setAttribute("aria-hidden", "true");
            if (index < selected) before.append(section, divider);
            else after.append(divider, section);
            const template = templates.get(entry.path);
            if (entry.linkOnly || (published && (!template || template.dataset.redirect))) return;
            section.setAttribute("aria-busy", "true");
            const placeholder = document.createElement("div");
            placeholder.className = "reading-placeholder";
            placeholder.setAttribute("aria-hidden", "true");
            section.append(placeholder);
            observer.observe(section);
        });
        const previousTop = primaryTop();
        scroller.dataset.continuous = mode;
        primary.before(before);
        primary.after(after);
        const offset = primaryTop() - previousTop;
        scroller.scrollTop += offset;

        const visible = () => {
            const rect = scroller.getBoundingClientRect();
            const point = document.elementFromPoint(rect.left + rect.width / 2, readingLine());
            const section = point?.closest<HTMLElement>(".reading-section");
            const entry = section && sections.get(section);
            if (section && entry) {
                const anchor = section.querySelector("article") ?? section;
                return {
                    link: entry.link,
                    path: entry.path,
                    anchor,
                    offset: anchor.getBoundingClientRect().top,
                };
            }
        };
        let marked: HTMLAnchorElement | undefined;
        const mark = () => {
            const link = visible()?.link;
            if (marked === link) return;
            marked?.removeAttribute("data-reading-current");
            marked = link;
            marked?.setAttribute("data-reading-current", "");
            if (!editor && !scroller.hasAttribute("aria-busy"))
                focusPage(document.getElementById("nav-groups"), (link ?? current.link).href);
            scroller.toggleAttribute("data-reading-neighbor", !!link);
        };
        scroller.addEventListener("scroll", mark, { signal, passive: true });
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
                event.preventDefault();
                heading.dispatchEvent(new Event("docs:reveal-section", { bubbles: true }));
                heading.scrollIntoView({ block: "start" });
            },
            { signal },
        );
        stream = {
            key,
            primary,
            visible,
            close() {
                controller.abort();
                observer.disconnect();
                marked?.removeAttribute("data-reading-current");
                const top = primaryTop();
                before.remove();
                after.remove();
                delete scroller.dataset.continuous;
                delete scroller.dataset.readingNeighbor;
                if (primary.isConnected) {
                    const offset = primaryTop() - top;
                    scroller.scrollTop += offset;
                }
            },
        };
        mark();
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
        const destination = !editor && mode === "separate" ? stream?.visible() : undefined;
        resume = destination;
        syncButton();
        try {
            localStorage.setItem(preference, mode);
        } catch {}
        refresh();
        destination?.link.click();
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
        attributeFilter: ["data-reading-path", "data-reading-link", "href"],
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
