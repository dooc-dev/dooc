import { forceLink, forceManyBody, forceSimulation, forceX, forceY } from "d3-force";
import { escapeHtml } from "../../engine/src/core/escape-html.js";
import { hashId } from "../../engine/src/core/graph-common.js";
import { fitLinkGraph, type LinkPoint, linkGraphPath } from "./link-graph-layout.js";

export interface LinkGraphPage {
    file: string;
    title: string;
    href?: string;
    links?: readonly string[];
}

/** Unregistered targets can be retained files, missing files, or outside this graph's scope. */
export function renderLinkGraph(
    pages: LinkGraphPage[],
    { title, source, focus }: { title: string; source: string; focus?: string },
    resolve: (file: string) => LinkGraphPage | undefined,
): string {
    const known = new Map(pages.map((page) => [page.file, page]));
    const visible = new Map<string, number>();
    const nodes: LinkGraphPage[] = [];
    const add = (page: LinkGraphPage): number => {
        const index = visible.get(page.file);
        if (index !== undefined) return index;
        visible.set(page.file, nodes.length);
        nodes.push(page);
        return nodes.length - 1;
    };
    for (const page of pages) if (!focus || page.file === focus) add(page);
    const edges: { from: number; to: number; title: string }[] = [];
    for (const page of pages) {
        for (const file of new Set(page.links)) {
            if (file === page.file || (focus && focus !== file && focus !== page.file)) continue;
            const target = known.get(file) ?? resolve(file);
            if (!target) continue;
            known.set(file, target);
            edges.push({
                from: add(page),
                to: add(target),
                title: `${page.title} → ${target.title}`,
            });
        }
    }
    if (!nodes.length)
        return '<p data-library="link-graph" data-i18n="No Markdown pages">No Markdown pages</p>';

    // The simulation initializes unset coordinates in a deterministic spiral.
    const particles = nodes.map(() => ({ x: NaN, y: NaN }));
    const links = edges.map(({ from, to }) => ({ source: from, target: to }));
    forceSimulation(particles)
        .stop()
        .force("link", forceLink(links).distance(35))
        .force("charge", forceManyBody().strength(-85))
        .force("x", forceX(0).strength(0.06))
        .force("y", forceY(0).strength(0.06))
        .tick(100);
    const extents = (axis: "x" | "y") => {
        let min = Infinity;
        let max = -Infinity;
        for (const point of particles) {
            min = Math.min(min, point[axis]);
            max = Math.max(max, point[axis]);
        }
        return (point: LinkPoint) =>
            max > min ? Number(((point[axis] - min) / (max - min)).toFixed(4)) : 0.5;
    };
    const x = extents("x");
    const y = extents("y");
    const points = particles.map((p) => ({ x: x(p), y: y(p) }));
    const layout = fitLinkGraph(points, 640, 400);
    const revision = hashId(
        JSON.stringify([nodes.map(({ file, title, href }) => [file, title, href]), edges]),
    );
    const arrow = `lg-arrow-${revision}`;
    const directions = new Set(edges.map(({ from, to }) => `${from}/${to}`));
    const paths = edges.map(({ from, to, title }) => {
        const reciprocal = directions.has(`${to}/${from}`);
        const d = linkGraphPath(
            layout.nodes[from] as LinkPoint,
            layout.nodes[to] as LinkPoint,
            reciprocal,
        );
        return `<path class="lg-edge" data-from="${from}" data-to="${to}"${reciprocal ? " data-reciprocal" : ""} d="${d}" marker-end="url(#${arrow})"><title>${escapeHtml(title)}</title></path>`;
    });
    const dots = nodes.map((page, i) => {
        const { x, y, labelWidth } = layout.nodes[i] as (typeof layout.nodes)[number];
        const file = escapeHtml(page.file);
        const label = escapeHtml(page.title);
        const action = page.href
            ? `<a class="lg-action" href="${escapeHtml(page.href)}" title="${file}">${label}</a>`
            : `<button type="button" class="lg-action" title="${file}">${label}</button>`;
        return `<g class="lg-node" data-file="${file}"${page.href ? "" : ' data-missing=""'} transform="translate(${x} ${y})"><circle r="7"/><foreignObject x="${-labelWidth / 2}" y="-10" width="${labelWidth}" height="38"><div xmlns="http://www.w3.org/1999/xhtml">${action}</div></foreignObject></g>`;
    });
    return `<figure class="fig" data-library="link-graph" data-link-source="${escapeHtml(source)}" data-link-revision="${revision}" aria-label="${escapeHtml(title)}"><div class="link-graph-view"><svg xmlns="http://www.w3.org/2000/svg" role="group" aria-label="${escapeHtml(title)}" viewBox="0 0 ${layout.width} ${layout.height}" data-link-points="${escapeHtml(JSON.stringify(points))}"><title>${escapeHtml(title)}</title><desc>${nodes.length} nodes, ${edges.length} edges</desc><defs><marker id="${arrow}" viewBox="0 0 6 6" refX="5" refY="3" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0 6 3 0 6Z" fill="context-stroke"/></marker></defs>${paths.join("")}${dots.join("")}</svg></div></figure>`;
}
