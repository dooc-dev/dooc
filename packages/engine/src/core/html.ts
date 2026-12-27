// Normalized Block AST → HTML (renderer for the local preview). The preview goes through the same
// "just map blocks + inline segments to output" pipeline as consumers (= prevents rendering
// semantics from drifting). Headings and body text share the same weight (headings are also
// font-weight 400).

import type { Block, ListItem, TocEntry } from "./blocks.js";
import type { FigureEntry, TermEntry } from "./content-types.js";
import { escapeHtml } from "./escape-html.js";
import { figureFrameHtml } from "./figure-frame.js";
import { parseFigureLink } from "./file-embed.js";
import type { FileViewReference } from "./file-view.js";
import { fileExtension, localFile } from "./files.js";
import { formatIcon, sourceButton, viewerIcon } from "./format-icons.js";
import {
    GRAPH_LAYOUT_MARGIN,
    GRAPH_LEGEND,
    type GraphLayoutNode,
    graphUid,
    layoutGraph,
} from "./graph.js";
import { CHECK_ICON, SEARCH_ICON_PATH } from "./icons.js";
import { type InlineSegment, inlineParser, termMap } from "./inline.js";
import { jsonView } from "./json-views.js";
import { type LanguageAdapter, termComparator } from "./language.js";
import { isOpenApiSource } from "./openapi.js";
import { defaultViewerMap, fileOnlyViewers, type PreviewerId } from "./previewers.js";
import { renderStatic } from "./render-static.js";
import { isReferenceUrl, parseDocLink } from "./routing.js";
import {
    layoutSchemaGraph,
    SCHEMA_LAYOUT_MARGIN,
    type SchemaLayoutTable,
    schemaGraphClientData,
    schemaGraphUid,
} from "./schema-graph.js";
import type { SubformatCollection } from "./subformats.js";
import type { Frontmatter } from "./taxonomy.js";
import { termAnchor } from "./term-reference.js";
import { parseFileReference, textfileName } from "./textfile.js";

export { escapeHtml } from "./escape-html.js";

export interface RenderCtx {
    publishedViewers?: Set<PreviewerId>;
    fileView?: (ref: FileViewReference, html: string) => string;
    minimumViewers?: boolean;
    /** Maps links into a standalone document with a limited set of pages. */
    linkHref?: (source: string) => string | undefined;
    /** Render escaped text runs with source annotations, without modifying tags or URLs. */
    inlineText?: (text: string) => string;
    pageContents?: (file: string, recursive: boolean, title?: string) => string;
    linkGraph?: (file: string, title?: string) => string;
    downloads?: ReadonlyMap<string, string>;
    /** Source file to published document route. */
    docLinks?: ReadonlyMap<string, string>;
    /** Figures including their markup (name → entry). */
    figures: ReadonlyMap<string, FigureEntry>;
    /** Local readers may defer large figures; published HTML embeds them directly. */
    figurePreview?: typeof figureFrameHtml;
    terms: readonly TermEntry[];
    termLinks?: ReadonlyMap<string, string>;
    /** The doc's language tag (BCP 47), emitted as `<article lang>`. */
    lang?: string;
    /** Localized in-page table of contents title. Default: Contents. */
    tocTitle?: string;
    /** Download URLs for the page's source and standalone HTML. */
    pageDownload?: string;
    /** Document URL for the reader's section-copy buttons. */
    sectionUrl?: string;
    /**
     * Adapter for the doc's language (term ordering). Default: generic
     * Unicode rules (language.ts).
     */
    language?: LanguageAdapter;
}

export const emptyCtx: RenderCtx = { figures: new Map(), terms: [] };

type Segmenter = (text: string) => InlineSegment[];

const sectionButtons = (slug: string, ctx: RenderCtx): string =>
    ctx.sectionUrl === undefined
        ? ""
        : `<button class="section-fold" type="button" aria-expanded="true" title="Collapse section" aria-label="Collapse section" data-i18n-title="Collapse section" data-i18n-aria-label="Collapse section"><svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 6 4 4 4-4"/></svg></button><button class="section-copy" type="button" data-section-url="${escapeHtml(ctx.sectionUrl)}#${encodeURIComponent(slug)}" title="Copy section URL" aria-label="Copy section URL" data-i18n-title="Copy section URL" data-i18n-aria-label="Copy section URL"><svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="m8 12 4-4m-5 2-2 2a3 3 0 0 0 4 4l2-2m-2-8 2-2a3 3 0 0 1 4 4l-2 2"/></svg>${CHECK_ICON}</button>`;

// File links open their resource page; figures and terms carry reusable hover previews.
const segmentsHtml = (text: string, ctx: RenderCtx, seg: Segmenter): string =>
    inlineHtml(seg(text), ctx);

/** Unlike inline SVG, an image document is XML, where every attribute needs a value. */
const svgDocument = (markup: string): string =>
    markup.replace("<style data-doc-figure-theme>", '<style data-doc-figure-theme="">');

/** An image inside text. Local files come from the figure catalog; as <img> their scripts never run. */
const inlineImageHtml = (
    { url, alt, width, height, themes }: Extract<InlineSegment, { kind: "image" }>,
    ctx: RenderCtx,
): string => {
    const source = (url: string): string | undefined => {
        if (/^https:\/\//i.test(url)) return url;
        const file = url.split(/[?#]/)[0]?.replace(/^(\.\/)+/, "");
        const figure = [...ctx.figures.values()].find((figure) => figure.file === file);
        if (figure?.kind === "svg")
            return `data:image/svg+xml,${encodeURIComponent(svgDocument(figure.markup))}`;
        return figure?.kind === "image" ? /\ssrc="([^"]+)"/.exec(figure.markup)?.[1] : undefined;
    };
    const size = `${width ? ` width="${width}"` : ""}${height ? ` height="${height}"` : ""}`;
    const image = (url: string, attributes = ""): string => {
        const src = source(url);
        if (!src) return `<span${attributes}>${escapeHtml(alt || url)}</span>`;
        const remote = src === url ? ' loading="lazy" referrerpolicy="no-referrer"' : "";
        return `<img class="inline-image"${attributes} src="${escapeHtml(src)}" alt="${escapeHtml(alt)}"${size}${remote}>`;
    };
    if (!themes) return image(url);
    return `<span data-theme-variants>${image(url, ' data-theme-variant=""')}${Object.entries(
        themes,
    )
        .map(([theme, url]) => image(url, ` data-theme-variant="${theme}" hidden`))
        .join("")}</span>`;
};

const inlineHtml = (segments: InlineSegment[], ctx: RenderCtx): string =>
    segments
        .map((s) => {
            switch (s.kind) {
                case "text":
                    return (ctx.inlineText ?? escapeHtml)(s.text);
                case "code":
                    return `<code>${(ctx.inlineText ?? escapeHtml)(s.text)}</code>`;
                case "strong":
                    return `<strong>${inlineHtml(s.children, ctx)}</strong>`;
                case "emphasis":
                    return `<em>${inlineHtml(s.children, ctx)}</em>`;
                case "markup":
                    return `<${s.tag}>${inlineHtml(s.children, ctx)}</${s.tag}>`;
                case "break":
                    return "<br>";
                case "image":
                    return inlineImageHtml(s, ctx);
                case "link": {
                    const label = s.children
                        ? inlineHtml(s.children, ctx)
                        : (ctx.inlineText ?? escapeHtml)(s.text);
                    if (!isReferenceUrl(s.url)) return label;
                    if (ctx.linkHref) {
                        const href = ctx.linkHref(s.url);
                        return href ? `<a href="${escapeHtml(href)}">${label}</a>` : label;
                    }
                    let href = s.url;
                    try {
                        const ref = parseDocLink(s.url);
                        if (ref) {
                            const target =
                                ctx.docLinks?.get(ref.file) ??
                                `/_files/file/${encodeURIComponent(ref.file)}`;
                            href =
                                target +
                                (ref.fragment ? `#${encodeURIComponent(ref.fragment)}` : "");
                        } else if (!/^(?:[a-z][a-z\d+.-]*:|[/#])/i.test(s.url)) {
                            const { file, range } = parseFileReference(s.url);
                            const local = file.replace(/^(\.\/)+/, "");
                            if (localFile(local))
                                href =
                                    `/_files/file/${encodeURIComponent(local)}` +
                                    (range ? `#${encodeURIComponent(range.slice(1))}` : "");
                        }
                        const figureRef = parseFigureLink(s.url);
                        const fig =
                            figureRef &&
                            [...ctx.figures.values()].find((fig) => fig.file === figureRef.file);
                        if (fig && figureRef) {
                            href =
                                `/_files/file/${encodeURIComponent(fig.file)}` +
                                (figureRef.fragment
                                    ? `#${encodeURIComponent(figureRef.fragment)}`
                                    : "");
                            const preview = (ctx.figurePreview ?? figureFrameHtml)(
                                fig,
                                "fig-frame figpop-frame",
                            );
                            const pop = `<span class="figpop">${ctx.fileView?.({ file: fig.file, link: false }, preview) ?? preview}</span>`;
                            return `<a class="figref" href="${escapeHtml(href)}">${label}${pop}</a>`;
                        }
                    } catch {
                        /* Invalid drafts retain their source link; validation reports the error. */
                    }
                    return `<a href="${escapeHtml(href)}">${label}</a>`;
                }
                case "term": {
                    const label = s.children
                        ? inlineHtml(s.children, ctx)
                        : (ctx.inlineText ?? escapeHtml)(s.text);
                    const entry = termMap(ctx.terms).get(s.id);
                    if (!entry) return label;
                    const href =
                        ctx.termLinks?.get(s.id) ??
                        `/_files/terms#${encodeURIComponent(termAnchor(s.id))}`;
                    return `<a class="dictref" href="${escapeHtml(href)}">${label}<span class="dictpop">${escapeHtml(entry.definition)}${entry.description ? `<span class="dictpop-description">${escapeHtml(entry.description)}</span>` : ""}</span></a>`;
                }
                default:
                    return "";
            }
        })
        .join("");

const listHtml = (items: ListItem[], ctx: RenderCtx, seg: Segmenter, ordered = false): string => {
    const tag = ordered ? "ol" : "ul";
    const lis = items
        .map((it) => {
            if (typeof it !== "string" && "blocks" in it)
                return `<li>${it.blocks.map((block) => blockHtml(block, ctx, seg)).join("\n")}</li>`;
            const text = typeof it === "string" ? it : it.text;
            const children =
                typeof it === "string" || it.children.length === 0
                    ? ""
                    : listHtml(it.children, ctx, seg, it.ordered === true);
            return `<li>${segmentsHtml(text, ctx, seg)}${children}</li>`;
        })
        .join("");
    return `<${tag}>${lis}</${tag}>`;
};

// caption: line 1 = the label "Fig.<name>", then a newline and the description (.cap keeps it via
// pre-line). The figure content is figure-frame.ts's sandboxed iframe (fully isolates svg / html;
// raster images use <img>).
const figureHtml = (
    fig: FigureEntry,
    ctx: RenderCtx,
    withLabel = true,
    caption?: string,
): string => {
    const label = caption ?? fig.title ?? `Fig.${fig.name}`;
    const cap = [withLabel ? label : undefined, fig.desc].filter(Boolean).join("\n");
    return `<figure class="fig">${(ctx.figurePreview ?? figureFrameHtml)(fig, "fig-frame", caption)}${
        cap ? `<figcaption class="cap">${escapeHtml(cap)}</figcaption>` : ""
    }</figure>`;
};

export const dataTableHtml = (
    b: Extract<Block, { type: "table" }>,
    source: string,
    renderCell = escapeHtml,
): string => {
    const rows = [b.headers, ...b.rows];
    const mode = b.tableMode ?? "data";
    const header = mode === "header";
    const body = rows.slice(header ? 1 : 0);
    const headings = b.headers
        .map(
            (cell, index) =>
                `<th scope="col">${header ? renderCell(cell) : `<span data-i18n="Column">Column</span> ${index + 1}`}</th>`,
        )
        .join("");
    const content = body
        .map(
            (row, index) =>
                `<tr><th scope="row">${index + (header ? 2 : 1)}</th>${row.map((cell) => `<td>${renderCell(cell)}</td>`).join("")}</tr>`,
        )
        .join("");
    return `<section class="data-table" data-table-source="${escapeHtml(source)}" data-table-mode="${mode}">
<div class="data-table-scroll" tabindex="0" role="region" aria-label="${escapeHtml(b.alt ?? b.caption ?? source)}"><table><thead title="Click a column to sort; row numbers refer to the source" data-i18n-title="Click a column to sort; row numbers refer to the source"><tr><th scope="col">#</th>${headings}</tr></thead><tbody>${content}</tbody></table></div>
<div class="data-table-resize" role="separator" tabindex="0" aria-orientation="horizontal" aria-label="Resize table" data-i18n-aria-label="Resize table"></div>
<span hidden data-table-column-label data-i18n="Column">Column</span>
<template data-table-rows>${escapeHtml(JSON.stringify(rows))}</template></section>`;
};

const tableHtml = (
    b: Extract<Block, { type: "table" }>,
    ctx: RenderCtx,
    seg: Segmenter,
): string => {
    if (b.dataSource) return dataTableHtml(b, b.dataSource, ctx.inlineText);
    const th = b.headers.map((h) => `<th>${segmentsHtml(h, ctx, seg)}</th>`).join("");
    const trs = b.rows
        .map((r) => `<tr>${r.map((c) => `<td>${segmentsHtml(c, ctx, seg)}</td>`).join("")}</tr>`)
        .join("");
    const table = `<table><thead><tr>${th}</tr></thead><tbody>${trs}</tbody></table>`;
    if (b.collapsible) {
        return `<details><summary>${escapeHtml(b.caption ?? "table")}</summary>${table}</details>`;
    }
    return `${table}${b.caption ? `<div class="cap">${escapeHtml(b.caption)}</div>` : ""}`;
};

// Numbers are rounded to one decimal place (keeps the SVG stable and short).
const n1 = (v: number): string => String(Math.round(v * 10) / 10);

// One table box: header (rounded top edge) + field rows + note rows + transparent rects for hover
// hit-testing.
const schemaBoxHtml = (t: SchemaLayoutTable): string => {
    const r = t.radius;
    const head = [
        `M${n1(t.x)},${n1(t.y + r)}`,
        `a${r},${r} 0 0 1 ${r},-${r}`,
        `h${n1(t.w - r * 2)}`,
        `a${r},${r} 0 0 1 ${r},${r}`,
        `v${n1(t.headerH - r)}`,
        `h-${n1(t.w)}`,
        "z",
    ].join(" ");
    const rows = t.rows
        .map((row) => {
            if (row.kind === "note") {
                return `<text class="sg-note" x="${n1(row.x)}" y="${n1(row.baseline)}">${escapeHtml(row.name)}</text>`;
            }
            const typeCls = row.kind === "pk" ? " sg-key" : row.kind === "scalar" ? "" : " sg-ref";
            return [
                `<text class="sg-fname" x="${n1(row.x)}" y="${n1(row.baseline)}">${escapeHtml(row.name)}</text>`,
                `<text class="sg-ftype${typeCls}" x="${n1(row.typeX)}" y="${n1(row.baseline)}" text-anchor="end">${escapeHtml(row.type)}</text>`,
            ].join("");
        })
        .join("");
    // Hover targets = the whole box (table) + fk rows (field). Field targets come last so they sit
    // on top.
    const hits = t.rows
        .filter((row) => row.fieldIndex != null && (row.kind === "fk" || row.kind === "fkList"))
        .map(
            (row) =>
                `<rect class="sg-hit sg-hf${t.index}-${row.fieldIndex}" x="${n1(t.x)}" y="${n1(row.y - 9.5)}" width="${n1(t.w)}" height="19"></rect>`,
        )
        .join("");
    // data-sg-t = key the interaction layer (schema-graph-client.ts) uses to look up drag targets.
    return [
        `<g class="sg-g" data-sg-t="${t.index}">`,
        `<rect class="sg-box sg-b${t.index}" x="${n1(t.x)}" y="${n1(t.y)}" width="${n1(t.w)}" height="${n1(t.h)}" rx="${r}"></rect>`,
        `<path class="sg-head" d="${head}"></path>`,
        `<text class="sg-tname" x="${n1(t.rows[0]?.x ?? t.x)}" y="${n1(t.headerBaseline)}">${escapeHtml(t.name)}</text>`,
        rows,
        `<rect class="sg-hit sg-h${t.index}" x="${n1(t.x)}" y="${n1(t.y)}" width="${n1(t.w)}" height="${n1(t.h)}"></rect>`,
        hits,
        "</g>",
    ].join("");
};

// schema graph (`schemath`) → self-contained SVG. Geometry comes from schema-graph.ts
// (deterministic layout); this is markup only. Colors reference `var(--doc-*, fallback)` like
// figures, and linked hover (highlighting related edges) is done entirely with CSS :has() (no JS =
// same behavior on every consumer). Classes / marker ids are namespaced by the model hash, so
// multiple graphs on the same page don't collide.
export const schemaGraphHtml = (b: Extract<Block, { type: "schemaGraph" }>): string => {
    if (b.graph.tables.length === 0) {
        return `<div class="ph">${escapeHtml(b.alt || "schema graph")}<span> — no tables declared</span></div>`;
    }
    const layout = layoutSchemaGraph(b.graph);
    const cls = `sg-${schemaGraphUid(b.graph)}`;
    const arrow = `${cls}-arw`;
    const accent = "var(--doc-accent-2, #0277bd)";
    const rules = [
        `.${cls}{width:100%;max-width:${layout.width}px;height:auto;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}`,
        `.${cls} .sg-frame{fill:color-mix(in srgb, var(--doc-fg, #000000) 3%, transparent);stroke:var(--doc-border, #dde3eb);stroke-width:1;stroke-dasharray:5 4}`,
        `.${cls} .sg-glabel{font-size:11.5px;fill:var(--doc-fg-3, #5b6271)}`,
        `.${cls} .sg-box{fill:var(--doc-panel, #ffffff);stroke:var(--doc-border, #dde3eb);stroke-width:1}`,
        `.${cls} .sg-head{fill:color-mix(in srgb, ${accent} 10%, transparent)}`,
        `.${cls} .sg-tname{font-size:12.5px;fill:var(--doc-fg, #000000)}`,
        `.${cls} .sg-fname{font-size:11.5px;fill:var(--doc-fg-2, #2a3140)}`,
        `.${cls} .sg-ftype{font-size:10.5px;fill:var(--doc-fg-3, #5b6271)}`,
        `.${cls} .sg-key{fill:${accent}}`,
        `.${cls} .sg-ref{fill:var(--doc-accent, #1b4994)}`,
        `.${cls} .sg-note{font-size:10.5px;fill:var(--doc-fg-4, #9099a8)}`,
        `.${cls} .sg-e{fill:none;stroke:color-mix(in srgb, var(--doc-fg, #000000) 26%, transparent);stroke-width:1.2}`,
        `.${cls} .sg-list{stroke-dasharray:5 4}`,
        `.${cls} .sg-hit{fill:transparent}`,
        `.${cls} .sg-legend{font-size:10.5px;fill:var(--doc-fg-3, #5b6271)}`,
        // Classes added by the interaction layer (schema-graph-client.ts). Where JS doesn't run
        // they never appear, so the SVG stays static (= progressive enhancement).
        `.${cls}.sg-live{touch-action:none}`,
        `.${cls}.sg-live .sg-g{cursor:grab}`,
        `.${cls}.sg-grabbing .sg-g{cursor:grabbing}`,
        `.${cls} .sg-tool{opacity:0.35;transition:opacity .12s}`,
        `.${cls}:hover .sg-tool,.${cls}.sg-expanded .sg-tool{opacity:1}`,
        `.${cls} .sg-btn{cursor:pointer}`,
        `.${cls} .sg-btn-bg{fill:var(--doc-panel, #ffffff);stroke:var(--doc-border, #dde3eb);stroke-width:1}`,
        `.${cls} .sg-btn:hover .sg-btn-bg{stroke:${accent}}`,
        `.${cls} .sg-btn-t{font-size:12px;fill:var(--doc-fg-2, #2a3140)}`,
    ];
    // Table hover = highlight every edge connected to that table (dimming the rest); fk row hover =
    // strongest highlight on that one edge.
    for (const t of layout.tables) {
        rules.push(
            `.${cls}:has(.sg-h${t.index}:hover) .sg-e{opacity:0.12}`,
            `.${cls}:has(.sg-h${t.index}:hover) .sg-et${t.index}{opacity:1;stroke:${accent};stroke-width:1.8}`,
            `.${cls}:has(.sg-h${t.index}:hover) .sg-b${t.index}{stroke:${accent}}`,
        );
    }
    for (const e of layout.edges) {
        rules.push(
            `.${cls}:has(.sg-hf${e.from}-${e.fieldIndex}:hover) .sg-ef${e.from}-${e.fieldIndex}{opacity:1;stroke:${accent};stroke-width:2.4}`,
        );
    }
    const frames = layout.groups
        .map(
            (g) =>
                `<rect class="sg-frame" x="${n1(g.x)}" y="${n1(g.y)}" width="${n1(g.w)}" height="${n1(g.h)}" rx="14"></rect><text class="sg-glabel" x="${n1(g.x + 4)}" y="${n1(g.y - 7)}">${escapeHtml(g.label)}</text>`,
        )
        .join("");
    // data-sg-e = index the interaction layer uses to replace d after a drag (in lockstep with
    // layout.edges).
    const edges = layout.edges
        .map(
            (e, i) =>
                `<path class="sg-e sg-et${e.from} sg-et${e.to} sg-ef${e.from}-${e.fieldIndex}${e.list ? " sg-list" : ""}" data-sg-e="${i}" d="${e.d}" marker-end="url(#${arrow})"></path>`,
        )
        .join("");
    const legend =
        layout.legendY == null
            ? ""
            : `<text class="sg-legend" x="${SCHEMA_LAYOUT_MARGIN}" y="${n1(layout.legendY)}">Solid = fk (1:1) / dashed = fk[] (1:N) / hover to highlight related references</text>`;
    const desc = `${b.graph.tables.length} tables, ${b.graph.edges.length} references: ${b.graph.tables
        .map((t) => t.name)
        .join(", ")}`;
    // Data read by the interactive UI (React Flow). It starts from the same model / same initial
    // placement, so the picture doesn't jump when switching from static SVG → interactive graph
    // (before mount / without JS, this SVG is the fallback as-is).
    const clientData = schemaGraphClientData(cls, b.graph, layout, b.source);
    const svg = [
        `<svg xmlns="http://www.w3.org/2000/svg" class="${cls}" viewBox="0 0 ${layout.width} ${layout.height}" role="img" data-sg-layout="${escapeHtml(JSON.stringify(clientData))}">`,
        `<title>${escapeHtml(b.alt ?? b.caption ?? "schema graph")}</title>`,
        `<desc>${escapeHtml(desc)}</desc>`,
        `<defs><marker id="${arrow}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" style="fill:context-stroke"></path></marker></defs>`,
        `<style>${rules.join("\n")}</style>`,
        // sg-view = target of zoom / pan (the toolbar band and legend stay in screen coordinates).
        '<g class="sg-view">',
        frames,
        edges,
        layout.tables.map(schemaBoxHtml).join(""),
        "</g>",
        legend,
        "</svg>",
    ].join("");
    return `<figure class="fig"${b.alt ? ` aria-label="${escapeHtml(b.alt)}"` : ""}>${svg}${
        b.caption ? `<figcaption class="cap">${escapeHtml(b.caption)}</figcaption>` : ""
    }</figure>`;
};

// One node box (rounded rect + centered label + transparent rect for hover hit-testing).
const graphBoxHtml = (n: GraphLayoutNode): string =>
    [
        `<g class="gr-g" data-gr-n="${n.index}">`,
        `<rect class="gr-box gr-b${n.index}" x="${n1(n.x)}" y="${n1(n.y)}" width="${n1(n.w)}" height="${n1(n.h)}" rx="${n.radius}"></rect>`,
        `<text class="gr-nlabel" x="${n1(n.textX)}" y="${n1(n.baseline)}" text-anchor="middle">${escapeHtml(n.label)}</text><rect class="gr-hit gr-h${n.index}" x="${n1(n.x)}" y="${n1(n.y)}" width="${n1(n.w)}" height="${n1(n.h)}"></rect>`,
        "</g>",
    ].join("");

// Relationship graph (`graphth`) → self-contained SVG. Geometry comes from graph.ts
// (deterministic layout); this is markup only. Colors reference `var(--doc-*, fallback)` like
// figures / schema graph, and linked hover (highlighting related edges) is done entirely with CSS
// :has() (no JS = same behavior on every consumer). Classes / marker ids are namespaced by the
// model hash, so multiple graphs on the same page don't collide.
export const graphHtml = (b: Extract<Block, { type: "graph" }>): string => {
    if (b.graph.nodes.length === 0) {
        return `<div class="ph">${escapeHtml(b.alt || "graph")}<span> — no nodes declared</span></div>`;
    }
    const layout = layoutGraph(b.graph);
    const cls = `gr-${graphUid(b.graph)}`;
    const arrow = `${cls}-arw`;
    const accent = "var(--doc-accent-2, #0277bd)";
    const rules = [
        `.${cls}{width:100%;max-width:${layout.width}px;height:auto;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}`,
        `.${cls} .gr-frame{fill:color-mix(in srgb, var(--doc-fg, #000000) 3%, transparent);stroke:var(--doc-border, #dde3eb);stroke-width:1;stroke-dasharray:5 4}`,
        `.${cls} .gr-glabel{font-size:11.5px;fill:var(--doc-fg-3, #5b6271)}`,
        `.${cls} .gr-box{fill:var(--doc-panel, #ffffff);stroke:var(--doc-border, #dde3eb);stroke-width:1}`,
        `.${cls} .gr-nlabel{font-size:12.5px;fill:var(--doc-fg, #000000)}`,
        `.${cls} .gr-e{fill:none;stroke:color-mix(in srgb, var(--doc-fg, #000000) 26%, transparent);stroke-width:1.2}`,
        `.${cls} .gr-dashed{stroke-dasharray:5 4}`,
        `.${cls} .gr-elabel{font-size:10.5px;fill:var(--doc-fg-3, #5b6271)}`,
        `.${cls} .gr-hit{fill:transparent}`,
        `.${cls} .gr-legend{font-size:10.5px;fill:var(--doc-fg-3, #5b6271)}`,
    ];
    // Node hover = highlight every edge connected to that node (dimming the rest).
    for (const n of layout.nodes) {
        const active = `.${cls}:has(.gr-h${n.index}:hover)`;
        rules.push(
            `${active} .gr-e{opacity:0.12}`,
            `${active} .gr-et${n.index}{opacity:1;stroke:${accent};stroke-width:1.8}`,
            `${active} .gr-b${n.index}{stroke:${accent}}`,
        );
    }
    const frames = layout.regions
        .map(
            (g) =>
                `<rect class="gr-frame" x="${n1(g.x)}" y="${n1(g.y)}" width="${n1(g.w)}" height="${n1(g.h)}" rx="14"></rect><text class="gr-glabel" x="${n1(g.x + 4)}" y="${n1(g.y - 7)}">${escapeHtml(g.label)}</text>`,
        )
        .join("");
    const edges = layout.edges
        .map((e, i) => {
            const marker = e.kind === "undirected" ? "" : ` marker-end="url(#${arrow})"`;
            const dash = e.kind === "dashed" ? " gr-dashed" : "";
            const path = `<path class="gr-e gr-et${e.from} gr-et${e.to}${dash}" data-gr-e="${i}" d="${e.d}"${marker}></path>`;
            if (e.label == null) {
                return path;
            }
            return `${path}<text class="gr-elabel" x="${n1(e.labelX ?? 0)}" y="${n1(e.labelY ?? 0)}" text-anchor="${e.labelAnchor === "middle" ? "middle" : "start"}">${escapeHtml(e.label)}</text>`;
        })
        .join("");
    const legend =
        layout.legendY == null
            ? ""
            : `<text class="gr-legend" x="${GRAPH_LAYOUT_MARGIN}" y="${n1(layout.legendY)}">${escapeHtml(GRAPH_LEGEND)}</text>`;
    const desc = `${b.graph.nodes.length} nodes, ${b.graph.edges.length} edges: ${b.graph.nodes
        .map((n) => n.label)
        .join(", ")}`;
    const svg = [
        `<svg xmlns="http://www.w3.org/2000/svg" class="${cls}" viewBox="0 0 ${layout.width} ${layout.height}" role="img">`,
        `<title>${escapeHtml(b.alt ?? b.caption ?? "graph")}</title>`,
        `<desc>${escapeHtml(desc)}</desc>`,
        `<defs><marker id="${arrow}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" style="fill:context-stroke"></path></marker></defs>`,
        `<style>${rules.join("\n")}</style>`,
        frames,
        edges,
        layout.nodes.map(graphBoxHtml).join(""),
        legend,
        "</svg>",
    ].join("");
    return `<figure class="fig"${b.alt ? ` aria-label="${escapeHtml(b.alt)}"` : ""}>${svg}${
        b.caption ? `<figcaption class="cap">${escapeHtml(b.caption)}</figcaption>` : ""
    }</figure>`;
};

const TERM_ICON =
    '<svg class="term-icon" viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 3h11v14H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm-2 12a2 2 0 0 1 2-2h11M7 10l2-5 2 5M8 8h2"/></svg>';

/** Shared dictionary entries for definitions and the Resources list. */
export const termsHtml = (
    terms: readonly TermEntry[],
    language?: LanguageAdapter,
    sortable = false,
): string => {
    const entries = terms
        .map((entry, sourceOrder) => ({ ...entry, sourceOrder }))
        .sort(termComparator(language));
    return `<section class="terms" aria-label="Terms">${sortable ? `<div class="dict-toolbar"><span>${entries.length} terms</span><label class="titled-field"><span class="field-title">Sort</span><select data-dict-sort><option value="asc">Name A → Z</option><option value="desc">Name Z → A</option><option value="source">Source order</option></select></label></div>` : ""}<div class="dict">${entries
        .map(
            (e, i) =>
                `<fieldset class="dict-card" data-source-order="${e.sourceOrder}" data-sort-order="${i}" data-term="${escapeHtml(e.id)}"><legend id="${termAnchor(e.id)}">${TERM_ICON}<a class="term-name" href="/_files/terms#${encodeURIComponent(termAnchor(e.id))}"${e.description ? ` aria-describedby="term-description-${encodeURIComponent(e.id)}"` : ""}>${escapeHtml(e.name)}${e.description ? `<span class="term-description" role="tooltip" id="term-description-${encodeURIComponent(e.id)}">${escapeHtml(e.description)}</span>` : ""}</a></legend><p class="term-definition">${escapeHtml(e.definition)}</p></fieldset>`,
        )
        .join("")}</div></section>`;
};

const DOWNLOAD_ICON =
    '<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 2v10m-4-4 4 4 4-4M3 13v4h14v-4"/></svg>';
export const resourceDownloadHtml = (file: string, href: string): string =>
    `<a class="resource-download" href="${escapeHtml(href)}" download="${escapeHtml(textfileName(file))}" data-resource-download title="${escapeHtml(`Download ${textfileName(file)}`)}" aria-label="${escapeHtml(`Download ${textfileName(file)}`)}">${DOWNLOAD_ICON}</a>`;

export const pageHtmlFilename = (file: string): string =>
    `${textfileName(file).replace(/\.(?:md|markdown)$/i, "")}.html`;

export const pageDownloadButton = (id: string): string =>
    `<div class="page-download"><button class="pbtn" type="button" data-download-page="${escapeHtml(id)}" title="Download page" aria-label="Download page" aria-haspopup="dialog" aria-expanded="false" data-i18n-title="Download page" data-i18n-aria-label="Download page">${DOWNLOAD_ICON}</button></div>`;

export const subformatTableHtml = (collection: SubformatCollection, label: string): string =>
    `<div class="subformat-table" tabindex="0" role="region" aria-label="${escapeHtml(label)}"><table><thead><tr><th scope="col" data-i18n="File name">File name</th>${collection.fields.map((field) => `<th scope="col">${escapeHtml(field.title)}</th>`).join("")}</tr></thead><tbody>${collection.records.map((record, index) => `<tr data-record-file="${escapeHtml(record.file)}"><th scope="row"><button type="button" data-subformat-record="${index}" aria-haspopup="dialog" title="${escapeHtml(record.file)}">${escapeHtml(textfileName(record.file))}</button></th>${collection.fields.map((field) => `<td><span>${Object.hasOwn(record.data, field.name) ? escapeHtml(typeof record.data[field.name] === "object" ? JSON.stringify(record.data[field.name]) : String(record.data[field.name])) : ""}</span></td>`).join("")}</tr>`).join("")}</tbody></table></div>${collection.records.length ? "" : '<p data-i18n="No results">No results</p>'}`;

const resourceExpand = (label = "Expand"): string =>
    `<button class="resource-download resource-expand" type="button" data-resource-expand title="${label}" aria-label="${label}" data-i18n-title="${label}" data-i18n-aria-label="${label}"><svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8V3h5M17 8V3h-5M3 12v5h5M17 12v5h-5"/><path display="none" d="M5 5l10 10M15 5 5 15"/></svg></button>`;

const resourceTabIcon =
    '<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 3h6v6m0-6-8 8M8 5H4a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1v-4"/></svg>';
export const resourceTab = (file: string, external = false): string => {
    const label =
        'title="Open in new tab" aria-label="Open in new tab" data-i18n-title="Open in new tab" data-i18n-aria-label="Open in new tab"';
    return external
        ? `<a class="resource-download resource-open-tab" href="${escapeHtml(file)}" target="_blank" rel="noopener noreferrer" ${label}>${resourceTabIcon}</a>`
        : `<button class="resource-download resource-open-tab" type="button" data-resource-open-tab="${escapeHtml(file)}" ${label}>${resourceTabIcon}</button>`;
};

export const resourcePreviewHtml = (
    html: string,
    {
        file,
        external,
        interactive,
        expand = true,
        download = "",
    }: {
        file?: string;
        external?: boolean;
        interactive?: boolean;
        expand?: boolean;
        download?: string;
    },
): string =>
    `<div class="downloadable-resource"${interactive ? " data-resource-interactive" : ""}><div class="resource-download-tools">${expand ? resourceExpand() : ""}${file ? resourceTab(file, external) : ""}${download}</div>${html}</div>`;

// The live renderer returns a host. A published preview or a cyclic reference can be plain HTML.
const hasFileView = (html: string) =>
    html.startsWith("<dooc-file-view") || html.startsWith("<dooc-published-");
export const filePreviewHtml = (html: string, file: string, expand = false) =>
    expand || hasFileView(html) ? resourcePreviewHtml(html, { file, expand }) : html;

const blockHtml = (b: Block, ctx: RenderCtx, seg: Segmenter): string => {
    if (
        ctx.minimumViewers &&
        ctx.fileView &&
        b.type === "code" &&
        b.subformat &&
        b.filename &&
        b.filename !== b.subformat.schema &&
        !b.subformat.resource
    ) {
        const record = b.subformat.records.find((record) => record.file === b.filename);
        const preview = ctx.fileView(
            { file: b.filename, label: b.alt, source: record?.content, record: true },
            "",
        );
        return filePreviewHtml(preview, b.filename);
    }
    const figure = b.type === "figureRef" ? ctx.figures.get(b.name) : undefined;
    let html = blockContentHtml(b, ctx, seg);
    const file =
        b.inlineFile?.name ?? b.sourceFile ?? (b.type === "code" ? b.filename : figure?.file);
    if (
        ctx.fileView &&
        file &&
        !/^https?:/i.test(file) &&
        !(b.type === "code" && (b.range || b.subformat))
    ) {
        html = ctx.fileView(
            {
                file: file.replace(/^(\.\/)+/, ""),
                label: "alt" in b ? b.alt : undefined,
                inline: !!b.inlineFile,
                source: b.inlineFile?.source ?? b.viewerDraft,
                header: "tableMode" in b && b.tableMode === "header",
            },
            b.type === "code" && b.filename && /\.(?:md|markdown)$/i.test(b.filename) ? "" : html,
        );
    }
    const fileViewer =
        file && !ctx.minimumViewers && hasFileView(html)
            ? defaultViewerMap.get(fileExtension(file))
            : undefined;
    const interactive =
        (fileViewer && fileOnlyViewers.has(fileViewer)) ||
        figure?.kind === "html" ||
        figure?.kind === "pdf" ||
        b.type === "schemaGraph" ||
        (b.type === "table" && b.dataSource);
    const remote = b.type === "external" ? new URL(b.url) : undefined;
    const web = remote && /^https?:$/.test(remote.protocol) && !remote.username && !remote.password;
    const viewerFile = hasFileView(html) ? file : undefined;
    const previewable = !!figure || interactive || web;
    if (
        !viewerFile &&
        ((!ctx.downloads && !previewable) || (b.type === "code" && (b.unavailable || b.subformat)))
    )
        return html;
    const downloadFile =
        b.sourceFile ??
        (b.type === "code" ? b.filename : b.type === "external" ? b.url : figure?.file);
    const href =
        (downloadFile && ctx.downloads?.get(downloadFile.replace(/^(\.\/)+/, ""))) ??
        (ctx.downloads && web ? downloadFile : undefined);
    if (!href && !previewable && !viewerFile) return html;
    const link = href && downloadFile ? resourceDownloadHtml(downloadFile, href) : "";
    // Code blocks carry the download beside their copy button; other blocks get a corner overlay.
    const copy = '<button class="codecopy"';
    if (b.type === "code" && html.includes(copy)) {
        const code = html.replace(copy, () => link + copy);
        return viewerFile ? filePreviewHtml(code, viewerFile) : code;
    }
    return resourcePreviewHtml(html, {
        file: web ? remote.href : (viewerFile ?? (!ctx.minimumViewers ? figure?.file : undefined)),
        expand: !!previewable || (!!href && b.type !== "code"),
        external: web,
        interactive: !!interactive,
        download: link,
    });
};

/** Code files and fenced code share markup without pulling in the page renderer. */
export const codeHtml = (
    b: Extract<Block, { type: "code" }>,
    publishedViewers?: Set<PreviewerId>,
): string => {
    const filename = b.filename ? textfileName(b.filename) : "";
    const lang = b.filename ? /^.+(\.[^.]+)$/.exec(filename)?.[1] : (b.lang ?? "text");
    const langLabel = lang
        ? `<span class="codeblk-lang">${formatIcon(lang)}${escapeHtml(lang)}</span>`
        : "";
    const filenameLabel = filename
        ? `<span class="codeblk-filename">${escapeHtml(filename)}</span>`
        : "";
    const title = b.filename
        ? ` title="${escapeHtml(`${b.filename}${b.range ?? ""}`)}"${b.alt ? ` role="region" aria-label="${escapeHtml(b.alt)}"` : ""}`
        : "";
    if (b.filename && b.unavailable) {
        const message = b.unavailable === "missing" ? "File not found" : "File could not be loaded";
        return `<div class="codeblk textfile unavailable"${title}><span class="codeblk-head">${langLabel}${filenameLabel}</span><p class="textfile-unavailable" role="status">${b.alt ? `${escapeHtml(b.alt)} — ` : ""}<span data-i18n="${message}">${message}</span></p></div>`;
    }
    const source = b.lines.join("\n");
    const api = isOpenApiSource(source, b.lang);
    let viewer = api
        ? `<button class="inline-rule inline-rule-label" data-inline-rule="openapi" type="button" aria-pressed="false" aria-label="OpenAPI viewer" title="OpenAPI viewer" data-i18n-title="OpenAPI viewer" data-i18n-aria-label="OpenAPI viewer">${viewerIcon("openapi")}<span>OpenAPI</span></button>`
        : "";
    const view =
        !viewer && !b.range && b.lang?.toLowerCase() === "json" ? jsonView(source) : undefined;
    if (view && publishedViewers) {
        publishedViewers.add(view.name);
        viewer = `<button type="button" class="inline-rule inline-rule-label" data-inline-rule="${view.name}" aria-pressed="false">${viewerIcon(view.name)}<span>${view.label}</span></button>`;
    }
    if (viewer) viewer = sourceButton(b.lang || "text", api ? source : undefined) + viewer;
    const alternate = view && !publishedViewers ? ` data-json-viewer="${view.name}"` : "";
    // Copy/fold behavior and border-label styling are shared by the page shell.
    return `<div class="codeblk${b.filename ? " textfile" : ""}" data-lang="${escapeHtml(b.lang ?? "text")}"${title}${alternate}><span class="codeblk-head">${langLabel}${filenameLabel}${viewer}${resourceExpand("Expand code block")}<button class="codecopy" type="button" title="copy" aria-label="copy code"><svg class="ic-copy" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M16 1H4c-1.1 0-2 .9-2 2v14h2V3h12V1zm3 4H8c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h11c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2zm0 16H8V7h11v14z"/></svg>${CHECK_ICON}</button><button class="codefold" type="button" aria-expanded="true" aria-label="Collapse code" title="Collapse code" data-i18n-aria-label="Collapse code" data-i18n-title="Collapse code"><svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 7.5 5 5 5-5"/></svg></button></span><pre><code>${escapeHtml(source)}</code></pre></div>`;
};

const blockContentHtml = (b: Block, ctx: RenderCtx, seg: Segmenter): string => {
    switch (b.type) {
        case "themeVariants":
            return `<div data-theme-variants><div data-theme-variant="">${blockHtml(b.default, ctx, seg)}</div>${Object.entries(
                b.variants,
            )
                .map(
                    ([theme, block]) =>
                        `<div data-theme-variant="${escapeHtml(theme)}" hidden>${blockHtml(block, ctx, seg)}</div>`,
                )
                .join("")}</div>`;
        case "external": {
            const url = new URL(b.url);
            if (!/^https?:$/.test(url.protocol) || url.username || url.password)
                return `<p>${escapeHtml(b.url)}</p>`;
            return `<div class="external-embed" data-embed-url="${escapeHtml(b.url)}"><a href="${escapeHtml(b.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(b.alt || b.url)}</a></div>`;
        }
        case "h":
            // id = slug (a single-doc page, so no namespace is needed).
            return `<h${b.level} id="${escapeHtml(b.slug)}">${segmentsHtml(b.text, ctx, seg)}${sectionButtons(b.slug, ctx)}</h${b.level}>`;
        case "p":
            return `<p>${segmentsHtml(b.text, ctx, seg)}</p>`;
        case "quote":
            return `<blockquote>${b.blocks.map((block) => blockHtml(block, ctx, seg)).join("\n")}</blockquote>`;
        case "container": {
            const body = b.blocks.map((block) => blockHtml(block, ctx, seg)).join("\n");
            const align = b.align ? ` data-align="${b.align}"` : "";
            return b.summary === undefined
                ? `<div class="md-block"${align}>${body}</div>`
                : `<details class="md-details"${align}${b.open ? " open" : ""}><summary>${segmentsHtml(b.summary, ctx, seg)}</summary>${body}</details>`;
        }
        case "list":
            return listHtml(b.items, ctx, seg, b.ordered === true);
        case "code": {
            if (b.subformat) {
                const label = b.embed?.title ?? b.alt ?? b.subformat.ext;
                const fields =
                    b.embed?.fields?.flatMap(
                        (name) => b.subformat?.fields.filter((field) => field.name === name) ?? [],
                    ) ?? b.subformat.fields;
                const previews = b.subformat.resource
                    ? `<template data-format-previews>${b.subformat.records.map((record) => `<div data-format-preview="${escapeHtml(JSON.stringify(record.data))}">${blocksHtml(record.preview ?? [], ctx)}<a class="resource-source" href="/_files/file/${encodeURIComponent(record.file)}">${escapeHtml(record.file)}</a></div>`).join("")}</template>`
                    : "";
                const collection = b.subformat.resource
                    ? {
                          ...b.subformat,
                          records: b.subformat.records.map(({ preview, ...record }) => record),
                      }
                    : b.subformat;
                return `<section class="subformat-embed${b.subformat.resource ? " format-collection" : ""}"${b.subformat.resource ? " data-format-collection" : ""} data-subformat-embed="${escapeHtml(b.subformat.ext)}" data-subformat-embed-view="${escapeHtml(b.embed?.view ?? "card")}" data-subformat-embed-options="${escapeHtml(JSON.stringify(b.embed ?? {}))}" aria-label="${escapeHtml(label)}">${b.embed?.title ? `<h2 class="subformat-embed-title">${escapeHtml(b.embed.title)}</h2>` : ""}<div class="subformat-embed-toolbar"><button type="button" class="pbtn subformat-search-toggle" data-subformat-search aria-expanded="false" aria-label="Search records" title="Search records" data-i18n-aria-label="Search records" data-i18n-title="Search records"><svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="${SEARCH_ICON_PATH}"/></svg></button><label class="resource-search" hidden><input type="search" data-resource-search placeholder="Search records" aria-label="Search records" data-i18n-placeholder="Search records" data-i18n-aria-label="Search records"></label><span class="resource-count" data-resource-count role="status" aria-live="polite">${b.subformat.records.length}</span></div><template data-subformats>${escapeHtml(JSON.stringify([collection]))}</template>${previews}<div data-subformat-board tabindex="0" role="region" aria-label="${escapeHtml(label)}">${subformatTableHtml({ ...b.subformat, fields }, label)}</div></section>`;
            }
            if (b.lang === "mermaid" && !b.unavailable)
                return `<pre data-mermaid="pending" aria-label="${escapeHtml(b.alt || "Mermaid diagram")}" style="overflow:auto;background:var(--doc-bg);color:var(--doc-fg);padding:1rem">${escapeHtml(b.lines.join("\n"))}</pre>`;
            return codeHtml(b, ctx.publishedViewers);
        }
        case "table":
            return tableHtml(b, ctx, seg);
        case "callout": {
            const title = b.title ? `<div class="callout-title">${escapeHtml(b.title)}</div>` : "";
            const body = b.body
                .map((it) =>
                    it.type === "p"
                        ? `<p>${segmentsHtml(it.text, ctx, seg)}</p>`
                        : listHtml(it.items, ctx, seg, it.ordered === true),
                )
                .join("");
            return `<aside class="callout"${b.alt ? ` aria-label="${escapeHtml(b.alt)}"` : ""}>${title}<div class="callout-body">${body}</div></aside>`;
        }
        case "figureRef": {
            const fig = ctx.figures.get(b.name);
            if (fig) {
                if (b.alt !== undefined)
                    return `<figure class="fig">${(ctx.figurePreview ?? figureFrameHtml)(fig, "fig-frame", b.alt)}</figure>`;
                return figureHtml(fig, ctx, true, b.caption);
            }
            return `<div class="ph">${escapeHtml(b.alt || `Fig. ${b.name}`)}<span> — not found in figures/</span></div>`;
        }
        case "term":
            return termsHtml([b.entry], ctx.language);
        case "pageContents":
            return (
                ctx.pageContents?.(b.file, b.recursive, b.title) ??
                `<p>${escapeHtml(b.title ?? b.file)}</p>`
            );
        case "linkGraph":
            return ctx.linkGraph?.(b.file, b.title) ?? `<p>${escapeHtml(b.title ?? b.file)}</p>`;
        case "figures":
            // Figure list. The h2 doubles as the label, so captions omit it. h2 id = fig name
            // (anchor).
            return [...ctx.figures.values()]
                .map((f) => {
                    const html = figureHtml(f, ctx, false);
                    const preview = ctx.fileView?.({ file: f.file }, html) ?? html;
                    return `<h2 id="${escapeHtml(f.name)}">${escapeHtml(f.title ?? f.name)}</h2>${filePreviewHtml(preview, f.file)}`;
                })
                .join("\n");
        case "schemaGraph":
            // table DSL → ER diagram. The parsed model is turned into SVG with a
            // deterministic layout, so every consumer gets the same picture (no references outside
            // the data).
            return schemaGraphHtml(b);
        case "graph":
            // node / edge DSL → relationship graph. Like schemaGraph: model → deterministic layout
            // → SVG.
            return graphHtml(b);
        default:
            // Unknown block — degrade to a placeholder
            // instead of emitting "undefined".
            return `<div class="ph">${escapeHtml(`Unknown block (${(b as { type: string }).type})`)}<span> — docs reader needs an update</span></div>`;
    }
};

export const blocksHtml = (blocks: Block[], ctx: RenderCtx = emptyCtx): string => {
    const { segment, resolve } = inlineParser(ctx);
    const rendered = ctx.inlineText ? undefined : renderStatic(blocks);
    return blocks
        .map((b) => {
            const pieces = rendered?.get(b);
            if (!pieces) return blockHtml(b, ctx, segment);
            return pieces
                .map((piece) => {
                    if (typeof piece === "string") return piece;
                    if ("section" in piece) return sectionButtons(piece.section, ctx);
                    return inlineHtml([resolve(piece)], ctx);
                })
                .join("");
        })
        .filter((h) => h !== "")
        .join("\n");
};

// Keep the document outline above its content in every reader.
const inPageTocHtml = (toc: TocEntry[], title = "Contents"): string => {
    if (toc.length === 0) {
        return "";
    }
    const items = toc
        .map(
            (t) =>
                `<li class="lvl${t.depth}"><a href="#${escapeHtml(t.slug)}" data-toc-target="${escapeHtml(t.slug)}" title="${escapeHtml(t.text)}">${escapeHtml(t.text)}</a></li>`,
        )
        .join("");
    return `<nav class="in-toc" aria-label="${escapeHtml(title)}"><button class="toc-current" type="button" aria-expanded="false">${escapeHtml(toc[0]?.text ?? "")}</button><ul class="toc-options" popover>${items}</ul></nav>`;
};

export const docHtml = (
    _fm: Frontmatter,
    blocks: Block[],
    errors: string[],
    ctx: RenderCtx = emptyCtx,
    toc: TocEntry[] = [],
): string => {
    const errBox =
        errors.length > 0
            ? `<div class="errors">${errors.map((e) => `<div>${escapeHtml(e)}</div>`).join("")}</div>`
            : "";
    const lang = ctx.lang ? ` lang="${escapeHtml(ctx.lang)}"` : "";
    const controls = `${inPageTocHtml(toc, ctx.tocTitle)}${ctx.pageDownload ? pageDownloadButton(ctx.pageDownload) : ""}`;
    return `<article${lang}>${errBox}${controls ? `<header class="doc-title">${controls}</header>` : ""}${blocksHtml(blocks, ctx)}</article>`;
};
