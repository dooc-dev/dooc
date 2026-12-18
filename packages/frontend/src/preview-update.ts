import { workspacePath } from "../../workspace/src/client-path.js";
import { sentBlock } from "./block-source.js";

/** A missing target is valid graph data even when the surrounding draft has diagnostics. */
export const refreshLinkGraphs = (preview: ParentNode, draft: ParentNode): void => {
    const selector = "figure[data-link-source]";
    const key = (graph: HTMLElement) => JSON.stringify([graph.dataset.linkSource, graph.ariaLabel]);
    const graphs = new Map(
        [...draft.querySelectorAll<HTMLElement>(selector)].map((graph) => [key(graph), graph]),
    );
    if (!graphs.size) return;
    for (const current of preview.querySelectorAll<HTMLElement>(selector)) {
        const next = graphs.get(key(current));
        if (next && current.dataset.linkRevision !== next.dataset.linkRevision)
            current.replaceWith(next.cloneNode(true));
    }
};

const embeddedMarkdown = (block: Element): Element | null =>
    block.localName === "dooc-file-view" && block.getAttribute("data-standard") === "markdown"
        ? block
        : block.querySelector(":scope > dooc-file-view[data-standard='markdown']");

const blockMarkup = (block: Element): string => {
    const viewer = embeddedMarkdown(block);
    if (
        !viewer ||
        (!viewer.hasAttribute("data-source") && !block.querySelector("a[data-dooc-client-href]"))
    )
        return block.outerHTML;
    // Blank lines can change the viewer's source without changing any of its rendered content.
    const copy = block.cloneNode(true) as Element;
    embeddedMarkdown(copy)?.removeAttribute("data-source");
    for (const link of copy.querySelectorAll<HTMLAnchorElement>("a[data-dooc-client-href]")) {
        link.setAttribute("href", workspacePath(link.getAttribute("href") ?? ""));
        link.removeAttribute("data-dooc-client-href");
    }
    return copy.outerHTML;
};

const syncViewerSource = (current: Element, next: Element): void => {
    const source = next.getAttribute("data-source");
    if (current.getAttribute("data-source") === source) return;
    if (source === null) current.removeAttribute("data-source");
    else current.setAttribute("data-source", source);
};

export const createPreviewUpdater = (root: ParentNode) => {
    // Compare source markup before interactive cards and diagrams mutate their DOM.
    const markup = new WeakMap<Element, string>();
    const remember = (source: ParentNode, original?: ParentNode): void => {
        const blocks = source.querySelector("article")?.children;
        const originals = original?.querySelector("article")?.children ?? blocks;
        if (!blocks || !originals || blocks.length !== originals.length) return;
        for (let index = 0; index < blocks.length; index++) {
            const block = blocks[index];
            const initial = originals[index];
            if (block && initial && block.localName === initial.localName)
                markup.set(block, blockMarkup(original ? initial : sentBlock(initial)));
        }
    };
    remember(root);
    const update = (target: HTMLElement, source: ParentNode): void => {
        const current = target.querySelector("article");
        const next = source.querySelector("article");
        const previousViewer = target.querySelector<
            HTMLElement & { ownsStaticNode?: (node: Node) => boolean }
        >("dooc-file-view[data-page-view]");
        const nextViewer = source.querySelector<HTMLElement>("dooc-file-view[data-page-view]");
        if (previousViewer || nextViewer) {
            if (
                !previousViewer ||
                !nextViewer ||
                previousViewer.dataset.file !== nextViewer.dataset.file ||
                !current ||
                (current.parentElement !== previousViewer &&
                    !previousViewer.ownsStaticNode?.(current))
            ) {
                remember(source);
                target.replaceChildren(...source.childNodes);
                return;
            }
            syncViewerSource(previousViewer, nextViewer);
        }
        if (!current || !next) {
            remember(source);
            target.replaceChildren(...source.childNodes);
            return;
        }
        for (const { name } of [...current.attributes])
            if (!next.hasAttribute(name)) current.removeAttribute(name);
        for (const { name, value } of next.attributes)
            if (current.getAttribute(name) !== value) current.setAttribute(name, value);
        const available = new Map<string, Element[]>();
        for (const block of current.children) {
            const key = markup.get(block);
            if (key === undefined) continue;
            const matches = available.get(key) ?? [];
            matches.push(block);
            available.set(key, matches);
        }
        const desired = [...next.children].map((block) => {
            const key = blockMarkup(block);
            let reused = available.get(key)?.shift() ?? block;
            if (reused !== block) {
                const nextEmbed = embeddedMarkdown(block);
                if (nextEmbed) {
                    const currentEmbed = embeddedMarkdown(reused);
                    if (currentEmbed) syncViewerSource(currentEmbed, nextEmbed);
                    else reused = block;
                }
            }
            markup.set(reused, key);
            return reused;
        });
        const keep = new Set(desired);
        // Remove obsolete blocks first so an earlier edit never moves an unchanged iframe.
        for (const block of [...current.children]) if (!keep.has(block)) block.remove();
        let cursor = current.firstElementChild;
        for (const block of desired) {
            if (block !== cursor) {
                const parent = current as Element & {
                    moveBefore?: (node: Node, before: Node | null) => void;
                };
                if (block.parentElement === current && parent.moveBefore)
                    parent.moveBefore(block, cursor);
                // shortcut: older browsers reload reordered frames; drop the fallback when moveBefore is widely supported.
                else current.insertBefore(block, cursor);
            }
            cursor = block.nextElementSibling;
        }
    };
    return Object.assign(update, { remember });
};
