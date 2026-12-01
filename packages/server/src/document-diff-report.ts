import { FILE_HEADERS_ONLY, formatPatch } from "diff";
import type { DiffSnapshot, DocumentDiff } from "../../engine/src/compiler/document-diff.js";
import { toBlocks } from "../../engine/src/compiler/from-mdast.js";
import { blocksHtml, escapeHtml as esc } from "../../engine/src/core/html.js";
import { parseMdast } from "../../engine/src/core/markdown.js";
import { DARK_C, LIGHT_C } from "../../frontend/src/theme-picker.js";

type Change = DocumentDiff["changes"][number];
const endpointLabel = (end: DocumentDiff["from"]) =>
    `${end.selector} (${end.version && end.version !== end.selector ? `${end.version}, ` : ""}${end.revision === "current" ? `saved ${end.contentHash.slice(0, 12)}` : end.revision.slice(0, 12)})`;
const pathLabel = (change: Change) =>
    change.kind === "renamed"
        ? `${change.fromPath} → ${change.toPath}`
        : (change.toPath ?? change.fromPath ?? "");

const metadata = (change: Change): string[] => {
    const lines = [];
    if (change.binary)
        lines.push(`Binary content omitted (${change.beforeBytes} → ${change.afterBytes} bytes).`);
    if (change.beforeMode && change.afterMode && change.beforeMode !== change.afterMode)
        lines.push(`Mode ${change.beforeMode} → ${change.afterMode}`);
    if (change.beforeLink !== change.afterLink)
        lines.push(`Symlink ${change.beforeLink ?? "(none)"} → ${change.afterLink ?? "(none)"}`);
    return lines;
};

export const diffText = (report: DocumentDiff, color: boolean): string => {
    const sections = report.changes.map((change) => {
        const lines = [`${change.kind} ${pathLabel(change)}`, ...metadata(change)];
        if (change.hunks.length) {
            const patch = formatPatch(
                {
                    oldFileName: change.fromPath ?? "/dev/null",
                    newFileName: change.toPath ?? "/dev/null",
                    oldHeader: undefined,
                    newHeader: undefined,
                    // formatPatch adjusts line numbers in place for empty sides.
                    hunks: change.hunks.map((hunk) => ({ ...hunk })),
                },
                FILE_HEADERS_ONLY,
            );
            lines.push(patch.slice(0, -1));
        }
        return lines.join("\n");
    });
    const text = `${report.scope.manifest}: ${endpointLabel(report.from)} → ${endpointLabel(report.to)}\n\n${sections.join("\n\n") || "No changes."}\n`;
    if (!color) return text;
    return text.replace(
        /^[+-].*$/gm,
        (line) => `\x1b[${line.startsWith("+") ? 32 : 31}m${line}\x1b[0m`,
    );
};

const excerpt = (change: Change, snapshot: DiffSnapshot, before: boolean): string => {
    const path = before ? change.fromPath : change.toPath;
    if (!path) return `<p>File ${before ? "added" : "removed"}.</p>`;
    const sign = before ? "-" : "+";
    const pieces = change.hunks.map((hunk) =>
        hunk.lines
            .filter((line) => line.startsWith(sign) || line.startsWith(" "))
            .map((line) => line.slice(1))
            .join("\n"),
    );
    const literal = () => pieces.map((piece) => `<pre>${esc(piece)}</pre>`).join("");
    if (!/\.md$/i.test(path)) return literal();
    const source = snapshot.files.get(path)?.data.toString("utf8") ?? "";
    const changed = new Set<number>();
    for (const hunk of change.hunks) {
        let line = before ? hunk.oldStart : hunk.newStart;
        for (const entry of hunk.lines) {
            if (entry.startsWith(sign)) changed.add(line++);
            else if (entry.startsWith(" ")) line++;
        }
    }
    const parts = [];
    for (const block of parseMdast(source).children) {
        const pos = block.position;
        if (!pos) continue;
        let line = pos.start.line;
        while (line <= pos.end.line && !changed.has(line)) line++;
        if (line > pos.end.line) continue;
        const raw = source.slice(pos.start.offset, pos.end.offset);
        if (["paragraph", "heading", "list", "blockquote", "table"].includes(block.type)) {
            const { blocks } = toBlocks({ type: "root", children: [block] }, source);
            if (blocks.length) {
                parts.push(blocksHtml(blocks));
                continue;
            }
        }
        parts.push(`<pre>${esc(raw)}</pre>`);
    }
    return parts.join("") || literal();
};

const css = `:root{${LIGHT_C}}@media(prefers-color-scheme:dark){:root{${DARK_C}}}
*{box-sizing:border-box}body{max-width:80rem;margin:auto;padding:1.5rem;color:var(--c-fg);background:var(--c-bg0);font:1rem/1.6 system-ui,sans-serif;overflow-wrap:anywhere}
h1,h2,h3,p{margin:.5em 0}h1{font-size:1.7rem}h2{font-size:1.15rem}h3{font-size:1rem}a{color:var(--c-accent)}nav ul{padding-left:1.3rem}article{border-top:1px solid var(--c-line);padding:1rem 0}
.pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:1rem}.pair section{min-width:0;padding:.75rem;background:var(--c-bg1)}.pair h3{color:var(--c-fg-muted)}
pre,code,dd{white-space:pre-wrap;overflow-wrap:anywhere}pre{font:0.88rem/1.55 ui-monospace,monospace}.patch span{display:block;min-height:1em}.added{color:var(--c-ok)}.deleted{color:var(--c-danger)}
summary{cursor:pointer}dt{font-weight:600}dd{margin-left:0}table{border-collapse:collapse}td,th{padding:.2rem .6rem;border:1px solid var(--c-line)}:focus-visible{outline:2px solid var(--c-accent)}
@media(max-width:45rem){body{padding:.8rem}.pair{grid-template-columns:1fr}}
@page{size:A4;margin:14mm}@media print{body{padding:0;font-size:10pt;color:#111;background:white}nav,.review-toggle{display:none}.pair{display:block}.pair section{background:white}h2,h3,summary{break-after:avoid}pre{font-size:8pt}.patch span{break-inside:avoid}a{color:inherit}}`;

export const diffHtml = (
    report: DocumentDiff,
    before: DiffSnapshot,
    after: DiffSnapshot,
): string => {
    const links = [];
    const articles = [];
    for (const [i, change] of report.changes.entries()) {
        const title = `${esc(change.kind)} · ${esc(pathLabel(change))}`;
        links.push(`<li><a href="#change-${i}">${title}</a></li>`);
        const details = metadata(change)
            .map((line) => `<p>${esc(line)}</p>`)
            .join("");
        const patch = change.hunks
            .map((hunk) => {
                const lines = hunk.lines
                    .map(
                        (line) =>
                            `<span class="${line.startsWith("+") ? "added" : line.startsWith("-") ? "deleted" : ""}">${esc(line)}</span>`,
                    )
                    .join("");
                return `<pre class="patch"><span>@@ -${hunk.oldStart},${hunk.oldLines} +${hunk.newStart},${hunk.newLines} @@</span>${lines}</pre>`;
            })
            .join("");
        const pair =
            patch &&
            `<div class="pair"><section><h3>Before</h3>${excerpt(change, before, true)}</section><section><h3>After</h3>${excerpt(change, after, false)}</section></div>
<details open><summary>Source diff</summary>${patch}</details>`;
        articles.push(`<article id="change-${i}"><h2>${title}</h2>${details}${pair}</article>`);
    }
    const title = `${esc(report.scope.manifest)} · Document diff`;
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>${title}</title><style>${css}</style></head><body><header><h1>${title}</h1>
<p>${esc(endpointLabel(report.from))} → ${esc(endpointLabel(report.to))}</p>
<details><summary>Comparison identity</summary><dl><dt>From</dt><dd>${esc(report.from.revision)} · ${report.from.contentHash}</dd><dt>To</dt><dd>${esc(report.to.revision)} · ${report.to.contentHash}</dd><dt>Comparison</dt><dd>${report.comparisonId}</dd></dl></details></header>
${links.length ? `<nav aria-label="Changed files"><h2>Changed files (${links.length})</h2><ul>${links.join("")}</ul></nav>` : ""}
<main>${articles.join("") || "<p>No changes.</p>"}</main></body></html>\n`;
};
