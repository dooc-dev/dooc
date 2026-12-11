import { fitLinkGraph, type LinkPoint, linkGraphPath } from "./link-graph-layout.js";
import { mountLinkGraphViewport } from "./link-graph-viewport.js";

/** These handlers also run in standalone HTML, where page URLs have already been rewritten. */
function mountLinkGraphs(
    fit: typeof fitLinkGraph,
    edgePath: typeof linkGraphPath,
    viewport: typeof mountLinkGraphViewport,
): void {
    const selector = ".link-graph-view";
    const mounts = new WeakMap<Element, (width: number, height: number) => void>();
    const observer = new ResizeObserver((entries) => {
        for (const { target, contentRect } of entries)
            mounts.get(target)?.(contentRect.width, contentRect.height);
    });
    const t = (key: string) =>
        (window as Window & { __docsTranslate?: (key: string) => string }).__docsTranslate?.(key) ??
        key;
    let inspector: { node: Element; close: (restoreFocus?: boolean) => void } | undefined;

    const mount = (view: HTMLElement) => {
        if (mounts.has(view)) {
            observer.observe(view);
            return;
        }
        const svg = view.querySelector<SVGSVGElement>("svg[data-link-points]");
        if (!svg) return;
        const points = JSON.parse(svg.getAttribute("data-link-points") as string) as LinkPoint[];
        const nodes = [...svg.querySelectorAll<SVGGElement>(".lg-node")].map((element, index) => {
            const action = element.querySelector(".lg-action") as
                | HTMLButtonElement
                | HTMLAnchorElement;
            const label = element.querySelector("foreignObject") as SVGForeignObjectElement;
            if (action instanceof HTMLButtonElement)
                action.setAttribute("aria-description", t("Missing file"));
            if (document.body.classList.contains("edit") || action instanceof HTMLButtonElement)
                action.setAttribute("aria-expanded", "false");
            return {
                element,
                action,
                label,
                index,
                file: element.dataset.file ?? "",
                related: new Set<Element>([element]),
            };
        });
        type Node = (typeof nodes)[number];
        const byElement = new Map(nodes.map((node) => [node.element, node]));
        const edges = [...svg.querySelectorAll<SVGPathElement>(".lg-edge")].map((element) => ({
            element,
            from: nodes[Number(element.dataset.from)] as Node,
            to: nodes[Number(element.dataset.to)] as Node,
            reciprocal: element.hasAttribute("data-reciprocal"),
        }));
        for (const { element, from, to } of edges) {
            from.related.add(element).add(to.element);
            to.related.add(element).add(from.element);
        }
        const setSize = viewport(view, svg, t);
        const resize = (viewportWidth: number, viewportHeight: number) => {
            if (viewportWidth < 1 || viewportHeight < 1) return;
            const layout = fit(points, viewportWidth, viewportHeight);
            setSize(layout.width, layout.height);
            layout.nodes.forEach(({ x, y, labelWidth }, index) => {
                const { element, label } = nodes[index] as Node;
                element.setAttribute("transform", `translate(${x} ${y})`);
                label.setAttribute("width", String(labelWidth));
                label.setAttribute("x", String(-labelWidth / 2));
            });
            for (const edge of edges)
                edge.element.setAttribute(
                    "d",
                    edgePath(
                        layout.nodes[edge.from.index] as LinkPoint,
                        layout.nodes[edge.to.index] as LinkPoint,
                        edge.reciprocal,
                    ),
                );
        };
        let selected: Node | undefined;
        let hovered: Node | undefined;
        let focused: Node | undefined;
        const empty = new Set<Element>();
        let highlighted = empty;
        const highlight = (node = hovered ?? focused ?? selected) => {
            const related = node?.related ?? empty;
            if (related === highlighted) return;
            for (const element of highlighted)
                if (!related.has(element)) element.classList.remove("lg-related");
            for (const element of related)
                if (!highlighted.has(element)) element.classList.add("lg-related");
            highlighted = related;
        };
        const inspect = (node: Node) => {
            inspector?.close();
            selected = node;
            node.element.dataset.selected = "";
            node.action.setAttribute("aria-expanded", "true");
            highlight(node);
            const details = document.createElement("aside");
            const close = (restoreFocus = false) => {
                details.remove();
                node.element.removeAttribute("data-selected");
                node.action.setAttribute("aria-expanded", "false");
                node.action.removeAttribute("aria-controls");
                inspector = undefined;
                selected = undefined;
                highlight();
                if (restoreFocus && node.action.isConnected)
                    node.action.focus({ preventScroll: true });
            };
            inspector = { node: node.element, close };
            details.className = "link-graph-details";
            details.id = "link-graph-details";
            details.setAttribute("aria-label", t("Link details"));
            node.action.setAttribute("aria-controls", details.id);
            details.innerHTML =
                '<header><h2></h2><button type="button" class="pbtn lg-close">×</button></header><div class="lg-detail-body"></div>';
            const title = details.querySelector("h2") as HTMLElement;
            title.textContent = node.action.textContent;
            const dismiss = details.querySelector("button") as HTMLButtonElement;
            dismiss.title = dismiss.ariaLabel = t("Close");
            dismiss.onclick = () => close(true);
            const body = details.querySelector(".lg-detail-body") as HTMLElement;
            const file = document.createElement("code");
            file.className = "lg-file";
            file.textContent = node.file;
            body.append(file);
            if (node.action instanceof HTMLAnchorElement) {
                const open = document.createElement("a");
                open.textContent = t("Open page");
                open.href = node.action.href;
                body.append(open);
            } else {
                const status = document.createElement("p");
                status.className = "lg-missing-status";
                status.textContent = t("Missing file");
                body.append(status);
            }
            const addLinks = (title: string, neighbors: Node[]) => {
                if (!neighbors.length) return;
                const heading = document.createElement("h3");
                heading.textContent = `${t(title)} (${neighbors.length})`;
                const list = document.createElement("ul");
                body.append(heading, list);
                for (const peer of neighbors) {
                    const item = document.createElement("li");
                    const link = peer.action.cloneNode(false) as
                        | HTMLAnchorElement
                        | HTMLButtonElement;
                    link.removeAttribute("class");
                    link.removeAttribute("aria-expanded");
                    link.removeAttribute("aria-controls");
                    if (link instanceof HTMLButtonElement) link.onclick = () => inspect(peer);
                    link.title = `${peer.action.textContent}\n${peer.file}`;
                    const label = document.createElement("span");
                    label.textContent = peer.action.textContent;
                    const path = document.createElement("code");
                    path.textContent = peer.file;
                    link.append(label, path);
                    item.append(link);
                    list.append(item);
                }
            };
            const incoming = edges.filter((edge) => edge.to === node).map((edge) => edge.from);
            const outgoing = edges.filter((edge) => edge.from === node).map((edge) => edge.to);
            addLinks("Incoming links", incoming);
            addLinks("Outgoing links", outgoing);
            if (!incoming.length && !outgoing.length) {
                const empty = document.createElement("p");
                empty.textContent = t("No page links");
                body.append(empty);
            }
            (document.getElementById("panel") ?? document.body).append(details);
            dismiss.focus({ preventScroll: true });
        };
        const nodeAt = (target: EventTarget | null) => {
            const element = target instanceof Element && target.closest<SVGGElement>(".lg-node");
            return element ? byElement.get(element) : undefined;
        };
        svg.addEventListener("pointerover", (event) => {
            hovered = nodeAt(event.target);
            highlight();
        });
        svg.addEventListener("pointerleave", () => {
            hovered = undefined;
            highlight();
        });
        svg.addEventListener("focusin", (event) => {
            focused = nodeAt(event.target);
            highlight(focused);
        });
        svg.addEventListener("focusout", (event) => {
            focused = nodeAt(event.relatedTarget);
            highlight(focused);
        });
        svg.addEventListener("click", (event) => {
            if (
                event.defaultPrevented ||
                event.button ||
                event.metaKey ||
                event.ctrlKey ||
                event.altKey ||
                event.shiftKey
            )
                return;
            const node = nodeAt(event.target);
            if (
                !node ||
                (!document.body.classList.contains("edit") &&
                    node.action instanceof HTMLAnchorElement)
            )
                return;
            event.preventDefault();
            inspect(node);
        });
        resize(view.clientWidth, view.clientHeight);
        mounts.set(view, resize);
        observer.observe(view);
    };
    const eachView = (root: ParentNode, visit: (view: HTMLElement) => void) => {
        if (root instanceof HTMLElement && root.matches(selector)) visit(root);
        root.querySelectorAll<HTMLElement>(selector).forEach(visit);
    };
    eachView(document, mount);
    new MutationObserver((records) => {
        for (const record of records) {
            for (const node of record.addedNodes)
                if (node instanceof Element && node.isConnected) eachView(node, mount);
            for (const node of record.removedNodes)
                if (node instanceof Element && !node.isConnected)
                    eachView(node, (view) => observer.unobserve(view));
        }
        if (inspector && !inspector.node.isConnected) inspector.close();
    }).observe(document.body, { childList: true, subtree: true });
    document.addEventListener("keydown", (event) => {
        if (inspector && event.key === "Escape") {
            event.preventDefault();
            inspector.close(true);
        }
    });
    document.addEventListener("dooc:document-changed", () => inspector?.close());
    window.addEventListener("hashchange", () => inspector?.close());
}
export const linkGraphScript = (): string =>
    `(${mountLinkGraphs.toString()})(${fitLinkGraph.toString()}, ${linkGraphPath.toString()}, ${mountLinkGraphViewport.toString()});`;
