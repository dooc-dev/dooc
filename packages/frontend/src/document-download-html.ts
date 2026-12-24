import {
    type DownloadContent,
    type DownloadPage,
    type DownloadSelection,
    downloadSelection,
} from "../../engine/src/core/download-selection.js";
import { libraryReference } from "../../engine/src/core/library-reference.js";
import { renderLinkGraph } from "./link-graph-view.js";
import { DOCS_ICON, readerNavLink } from "./reader-parts.js";
import { prepareDocumentHtml } from "./resource-download.js";
import type { SearchSection } from "./search.js";

/** Build an offline document without mounting the interactive download card. */
export async function downloadHtml(content: DownloadContent, pages: string[]): Promise<Blob> {
    const selection = downloadSelection(content, new Set(pages));
    const doc = await selectedDocumentHtml(content, selection, "", new AbortController().signal);
    return prepareDocumentHtml(document.body, doc, content.fonts);
}

/** Hash navigation works from a local file and preserves browser back/forward. */
function mountDownloadedPages() {
    const pages = [...document.querySelectorAll<HTMLElement>("main > article")];
    const show = () => {
        let target: HTMLElement | null = null;
        try {
            target = document.getElementById(decodeURIComponent(location.hash.slice(1)));
        } catch {}
        const page = target?.closest("main > article") ?? pages[0];
        for (const item of pages) item.hidden = item !== page;
        if (page) document.title = page.getAttribute("aria-label") ?? document.title;
        (target ?? page)?.scrollIntoView();
    };
    window.addEventListener("hashchange", show);
    show();
}

function populateReaderSidebar(
    doc: Document,
    selection: DownloadSelection,
    homeTitle: string,
    references: DownloadPage,
    href: (page: DownloadPage) => string,
) {
    const tree = doc.getElementById("nav-docs") as HTMLElement;
    const icons = new Map(
        [...tree.querySelectorAll<HTMLElement>("[data-doc-id]")].map((row) => [
            row.dataset.docId,
            row.querySelector(":scope > .nav-row > a > :not(.nav-label)")?.outerHTML,
        ]),
    );
    const disclosure = doc.querySelector("[data-nav-root-toggle]")?.innerHTML ?? "";
    const row = (page: DownloadPage, depth: number): HTMLElement => {
        const item = doc.createElement("div");
        item.className = "nav-item";
        item.dataset.docId = page.id;
        const head = doc.createElement("div");
        head.className = "nav-row";
        head.innerHTML = readerNavLink(
            page.title,
            href(page),
            icons.get(page.id) ?? DOCS_ICON,
            depth,
        );
        item.append(head);
        const children =
            page === references ? selection.references : selection.children.get(page.id);
        if (children?.length) {
            const toggle = doc.createElement("button");
            toggle.className = "nav-tree-toggle";
            toggle.type = "button";
            toggle.setAttribute("aria-expanded", "false");
            toggle.innerHTML = disclosure;
            head.append(toggle);
            const list = doc.createElement("div");
            list.className = "nav-list nav-tree";
            list.style.setProperty("--nav-depth", String(depth + 2));
            list.append(...children.map((child) => row(child, depth + 1)));
            item.append(list);
        }
        return item;
    };
    const roots = selection.root
        ? (selection.children.get(selection.root.id) ?? [])
        : selection.roots;
    tree.replaceChildren(...roots.map((page) => row(page, 0)));
    if (selection.references.length) tree.append(row(references, 0));
    tree.removeAttribute("data-document-link");
    tree.dataset.parent = selection.root?.id ?? "";
    const title = doc.getElementById("site-title") as HTMLAnchorElement;
    title.textContent = title.title = homeTitle;
    title.setAttribute("href", "#/");
    title.removeAttribute("data-jump-url");
}

export async function selectedDocumentHtml(
    content: DownloadContent,
    selection: DownloadSelection,
    current: string,
    signal: AbortSignal,
): Promise<Document> {
    const parser = new DOMParser();
    const compact = parser.parseFromString(content.shell, "text/html");
    const reader = selection.pages.length > 1 && content.readerShell;
    const doc = reader ? parser.parseFromString(reader, "text/html") : compact;
    const main = doc.querySelector("main") as HTMLElement;
    if (reader) {
        doc.getElementById("reader-style")?.replaceWith(
            compact.getElementById("reader-style") as HTMLElement,
        );
        doc.documentElement.lang = compact.documentElement.lang;
        doc.documentElement.dataset.theme = compact.documentElement.dataset.theme;
    } else main.replaceChildren();
    const title = selection.root?.title ?? content.contentsTitle;
    doc.title = title;
    const included = [...selection.pages, ...selection.references];
    const paths = new Map(included.map((page) => [page.path, page]));
    const anchors = new Map(included.map((page, index) => [page.id, `download-page-${index + 1}`]));
    const home = selection.root ? (anchors.get(selection.root.id) as string) : "download-contents";
    const references: DownloadPage = {
        id: "/_download/references",
        path: "/_download/references",
        title: content.referencesTitle,
    };
    const route = (page: DownloadPage) =>
        page === selection.root ? "/" : page.path === "/" ? "/_download/root" : page.path;
    const linkTo = (page: DownloadPage, fragment = "") => {
        if (reader) return `#${route(page)}${fragment}`;
        const anchor = anchors.get(page.id);
        if (!fragment) return `#${anchor}`;
        return anchor === home ? fragment : `#${anchor}--${fragment.slice(1)}`;
    };
    if (reader) populateReaderSidebar(doc, selection, title, references, linkTo);
    const searchData = doc.getElementById("selection-search");
    const search: SearchSection[] = searchData
        ? (JSON.parse(searchData.textContent ?? "[]") as SearchSection[]).flatMap((section) => {
              const page = paths.get(section.path);
              return page ? [{ ...section, path: route(page) }] : [];
          })
        : [];
    const indexed = new Set(search.map((section) => section.path));
    const pageLink = (page: DownloadPage) => {
        const a = doc.createElement("a");
        a.href = linkTo(page);
        a.textContent = page.title;
        return a;
    };
    const toc = (pages: DownloadPage[], recursive = true): HTMLElement => {
        const list = doc.createElement("ul");
        list.className = "idx";
        list.dataset.library = "toc";
        for (const page of pages) {
            const item = doc.createElement("li");
            item.append(pageLink(page));
            const children = selection.children.get(page.id);
            if (recursive && children?.length) item.append(toc(children));
            list.append(item);
        }
        return list;
    };
    const article = (id: string, title: string, path = "/"): HTMLElement => {
        const element = doc.createElement("article");
        element.setAttribute("aria-label", title);
        if (reader) {
            const template = doc.createElement("template");
            template.dataset.route = path.slice(1);
            template.dataset.title = title;
            template.content.append(element);
            main.before(template);
        } else {
            element.id = id;
            element.hidden = id !== home;
            main.append(element);
        }
        return element;
    };
    const heading = (title: string) => {
        const element = doc.createElement("h1");
        element.textContent = title;
        return element;
    };
    if (!selection.root) article(home, title).append(heading(title), toc(selection.roots));
    if (reader && selection.references.length)
        article(references.id, references.title, references.path).append(
            heading(references.title),
            toc(selection.references),
        );
    const sourceUrls = new Map(
        included.flatMap((page) => (page.source ? [[page.source, linkTo(page)] as const] : [])),
    );
    let lastYield = performance.now();
    for (const page of included) {
        if (performance.now() - lastYield >= 12) {
            await new Promise((resolve) => setTimeout(resolve, 0));
            signal.throwIfAborted();
            lastYield = performance.now();
        }
        const id = anchors.get(page.id) as string;
        const element = article(id, page.title, route(page));
        if (page.id === current) element.dataset.downloadCurrent = "";
        const part = content.parts[page.id];
        if (!part) throw new Error("Page unavailable for download");
        element.innerHTML = part.html;
        if (!reader)
            for (const control of element.querySelectorAll(
                ".doc-title, .section-copy, .section-fold",
            ))
                control.remove();
        const prefix = reader || id === home ? "" : `${id}--`;
        // Heading IDs are local to the original article.
        for (const target of element.querySelectorAll("[id]")) target.id = prefix + target.id;
        for (const target of element.querySelectorAll("[href]")) {
            const href = target.getAttribute("href") ?? "";
            if (href.startsWith("#")) {
                target.setAttribute("href", linkTo(page, href === "#" ? "" : href));
                continue;
            }
            if (!href.startsWith("/") || href.startsWith("//")) continue;
            const url = new URL(href, "https://dooc.invalid");
            const dest = paths.get(url.pathname);
            if (dest) {
                target.setAttribute("href", linkTo(dest, url.hash));
            } else if (url.pathname.startsWith("/_files/file/")) {
                const file = decodeURIComponent(url.pathname.slice("/_files/file/".length));
                const bytes = content.files[file];
                if (bytes !== undefined && selection.files.has(file)) {
                    target.setAttribute("href", `data:application/octet-stream;base64,${bytes}`);
                    target.setAttribute("download", file.split("/").pop() ?? file);
                } else target.removeAttribute("href");
            } else if (
                url.hash &&
                element.querySelector(
                    `#${CSS.escape(prefix + decodeURIComponent(url.hash.slice(1)))}`,
                )
            ) {
                target.setAttribute("href", linkTo(page, url.hash));
            } else target.removeAttribute("href");
        }
        for (const button of element.querySelectorAll<HTMLElement>("[data-section-url]")) {
            const url = new URL(button.dataset.sectionUrl as string, "https://dooc.invalid");
            button.dataset.sectionUrl = linkTo(page, url.hash);
        }
        if (!element.children.length) element.append(heading(page.title));
        for (const view of element.querySelectorAll<HTMLElement>("[data-download-library]")) {
            const from = view.dataset.from;
            const group = (from && selection.children.get(from)) || selection.roots;
            if (view.dataset.downloadLibrary === "toc")
                view.append(toc(group, view.dataset.recursive === "true"));
            else {
                const section = new Set([from]);
                if (view.hasAttribute("data-section"))
                    for (const item of content.pages)
                        if (item.parent && section.has(item.parent)) section.add(item.id);
                const pages = included.flatMap((item) =>
                    item.source && (!view.hasAttribute("data-section") || section.has(item.id))
                        ? [
                              {
                                  file: item.source,
                                  title: item.title,
                                  href: sourceUrls.get(item.source),
                                  links: content.parts[item.id]?.links,
                              },
                          ]
                        : [],
                );
                const registered = new Set(content.pages.map((item) => item.source));
                view.insertAdjacentHTML(
                    "beforeend",
                    renderLinkGraph(
                        pages,
                        {
                            title: view.textContent || "Link graph",
                            source: from ?? "",
                            focus: view.dataset.focus,
                        },
                        (file) =>
                            registered.has(file)
                                ? undefined
                                : { file, title: file.split("/").pop() || file },
                    ),
                );
                if (
                    page.library === "link-graph" ||
                    (page.url && libraryReference(page.url)?.view === "link-graph")
                ) {
                    element.classList.add("resource-library", "link-graph-page");
                    view.replaceWith(...view.children);
                }
            }
        }
        const children = selection.children.get(page.id);
        if (children?.length && !element.querySelector('[data-download-library="toc"]'))
            element.append(toc(children));
        if (!reader && id !== home) {
            const nav = doc.createElement("nav");
            const back = doc.createElement("a");
            back.href = `#${home}`;
            back.textContent = title;
            nav.append(back);
            element.append(nav);
        }
        if (reader && !indexed.has(route(page)))
            search.push({
                kind: "text",
                path: route(page),
                file: page.source ?? page.path,
                title: page.title,
                heading: "",
                anchor: "",
                text: element.textContent ?? "",
            });
    }
    if (searchData) searchData.textContent = JSON.stringify(search).replace(/</g, "\\u003c");
    const scripts = reader ? [] : [`(${mountDownloadedPages.toString()})();`];
    if (
        content.openApi &&
        included.some((page) => content.parts[page.id]?.html.includes('data-inline-rule="openapi"'))
    )
        scripts.push(content.openApi);
    if (scripts.length) {
        const script = doc.createElement("script");
        script.textContent = `var __name = (f) => f;\n${scripts.join("\n")}`.replace(
            /<\/(script)/gi,
            "<\\/$1",
        );
        doc.body.append(script);
    }
    return doc;
}
