import { type DefaultTreeAdapterTypes as Html, parseFragment } from "parse5";
import type { FigureEntry } from "./content-types.js";

type ParsedFigure = Omit<FigureEntry, "name" | "file"> & { styles?: string };

const LIGHT_VARS =
    "--doc-bg:#ffffff;--doc-bg-2:#f6f8fb;--doc-bg-3:#eef2f7;--doc-panel:#ffffff;--doc-panel-2:#f1f5fa;--doc-rail:#f3f6fa;--doc-border:#dde3eb;--doc-border-2:#c4ccd8;--doc-fg:#000000;--doc-fg-2:#2a3140;--doc-fg-3:#5b6271;--doc-fg-4:#9099a8;--doc-accent:#1b4994;--doc-accent-2:#0277bd;--doc-accent-fg:#ffffff;--doc-ok:#1f7a32;--doc-ok-2:#2ea043;--doc-warn:#b97600;--doc-warn-2:#f59f00;--doc-danger:#b53030;--doc-danger-2:#f04848;--doc-info:#0277bd;--doc-info-2:#4a8bff;";
const DARK_VARS =
    "--doc-bg:#000000;--doc-bg-2:#0a0d12;--doc-bg-3:#11161c;--doc-panel:#161b22;--doc-panel-2:#1e2530;--doc-rail:#0d1117;--doc-border:#222831;--doc-border-2:#323a47;--doc-fg:#ffffff;--doc-fg-2:#c9d1d9;--doc-fg-3:#8b939e;--doc-fg-4:#525a66;--doc-accent:#4a8bff;--doc-accent-2:#1b4994;--doc-accent-fg:#ffffff;--doc-ok:#2ea043;--doc-ok-2:#56d364;--doc-warn:#f59f00;--doc-warn-2:#ffc14d;--doc-danger:#f04848;--doc-danger-2:#ff7a7a;--doc-info:#4a8bff;--doc-info-2:#79b0ff;";
const FIGURE_THEME_STYLE = `<style data-doc-figure-theme>[data-doc-figure]{color-scheme:light;${LIGHT_VARS}}@media (prefers-color-scheme: dark){[data-doc-figure]{color-scheme:dark;${DARK_VARS}}}:root[data-theme="light"] [data-doc-figure],[data-doc-theme="light"] [data-doc-figure],[data-doc-figure][data-doc-theme="light"]{color-scheme:light;${LIGHT_VARS}}:root[data-theme="dark"] [data-doc-figure],[data-doc-theme="dark"] [data-doc-figure],[data-doc-figure][data-doc-theme="dark"]{color-scheme:dark;${DARK_VARS}}</style>`;

const firstTag = (svg: string, tag: "title" | "desc"): string | undefined => {
    const m = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`).exec(svg);
    return m ? m[1]?.replace(/&lt;/g, "<").replace(/&gt;/g, ">").trim() : undefined;
};

const HTML_META_RE = /^<!--fig\n([\s\S]*?)-->\n?/;

const normalizeHardcodedSurfaces = (markup: string): string =>
    markup
        .replace(
            /background-color:\s*#fff(?:fff)?(?=[;}])/gi,
            "background-color:var(--doc-panel, #ffffff)",
        )
        .replace(/background:\s*#fff(?:fff)?(?=[;}])/gi, "background:var(--doc-panel, #ffffff)");

export const withSvgTheme = (markup: string): string => {
    const headEnd = markup.indexOf(">");
    if (headEnd < 0) {
        return markup;
    }
    const head = markup.slice(0, headEnd);
    const taggedHead = head.includes("data-doc-figure") ? head : `${head} data-doc-figure=""`;
    return `${taggedHead}>${FIGURE_THEME_STYLE}${markup.slice(headEnd + 1)}`;
};

const withHtmlTheme = (markup: string): { markup: string; styles: string } => {
    const scripts: { startOffset: number; endOffset: number }[] = [];
    let themed = false;
    const walk = (parent: Html.ParentNode): void => {
        for (const node of parent.childNodes) {
            if (!("tagName" in node)) continue;
            if (node.attrs.some((attr) => attr.name === "data-doc-figure")) themed = true;
            const location = node.sourceCodeLocation;
            if (node.tagName === "script" && location) {
                scripts.push(location);
                continue;
            }
            for (const [name, range] of Object.entries(location?.attrs ?? {}))
                if (name.startsWith("on") || name === "srcdoc") scripts.push(range);
            walk("content" in node ? (node as Html.Template).content : node);
        }
    };
    walk(parseFragment(markup, { sourceCodeLocationInfo: true }));
    const styles: string[] = [];
    const parts: string[] = [];
    let offset = 0;
    for (const { startOffset, endOffset } of scripts.sort(
        (a, b) => a.startOffset - b.startOffset,
    )) {
        const content = normalizeHardcodedSurfaces(markup.slice(offset, startOffset));
        styles.push(content);
        parts.push(content, markup.slice(startOffset, endOffset));
        offset = endOffset;
    }
    const tail = normalizeHardcodedSurfaces(markup.slice(offset));
    styles.push(tail);
    markup = parts.join("") + tail;
    if (!themed && markup.startsWith("<"))
        markup = `<div data-doc-figure="">${FIGURE_THEME_STYLE}${markup}</div>`;
    return { markup, styles: styles.join("\n") };
};

export const parseSvg = (file: string, raw: string, errors: string[]): ParsedFigure => {
    const markup = withSvgTheme(normalizeHardcodedSurfaces(raw.trim()));
    if (!markup.startsWith("<svg") || !markup.endsWith("</svg>")) {
        errors.push(`${file}: a single root <svg>…</svg> is required`);
    }
    const head = markup.slice(0, markup.indexOf(">"));
    if (!head.includes("xmlns=")) {
        errors.push(`${file}: root <svg> requires xmlns (for standalone publishing)`);
    }
    if (!head.includes("viewBox=")) {
        errors.push(`${file}: root <svg> requires viewBox (to scale with the width)`);
    }
    return {
        kind: "svg",
        markup,
        title: firstTag(markup, "title"),
        desc: firstTag(markup, "desc"),
    };
};

export const parseHtml = (file: string, raw: string, errors: string[]): ParsedFigure => {
    const m = HTML_META_RE.exec(raw);
    if (!m) {
        errors.push(`${file}: a <!--fig\\ntitle: ...\\n--> meta comment is required at the top`);
        return { kind: "html", markup: raw.trim() };
    }
    const meta = new Map(
        (m[1] ?? "")
            .split("\n")
            .filter((l) => l.includes(":"))
            .map((l) => [l.slice(0, l.indexOf(":")).trim(), l.slice(l.indexOf(":") + 1).trim()]),
    );
    const { markup, styles } = withHtmlTheme(raw.slice(m[0].length).trim());
    if (!meta.get("title")) {
        errors.push(`${file}: the meta comment requires title:`);
    }
    if (!markup.startsWith("<")) {
        errors.push(`${file}: the meta comment must be followed by an HTML fragment`);
    }
    return { kind: "html", markup, styles, title: meta.get("title"), desc: meta.get("desc") };
};
