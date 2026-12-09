import { escapeHtml } from "./escape-html.js";
import { fileExtension, localFile } from "./files.js";
import { defaultViewerMap } from "./previewers.js";
import { textfileName } from "./textfile.js";

export interface FileViewReference {
    file: string;
    label?: string;
    source?: string;
    inline?: boolean;
    header?: boolean;
    record?: boolean;
    origin?: string;
    page?: boolean;
    link?: boolean;
}

export const fileViewFallback = (ref: FileViewReference, links = true): string => {
    if (ref.inline) return `<pre><code>${escapeHtml(ref.source ?? "")}</code></pre>`;
    const label = escapeHtml(ref.label || textfileName(ref.file));
    return links && localFile(ref.file)
        ? `<a href="/_files/file/${encodeURIComponent(ref.file)}">${label}</a>`
        : label;
};

export const fileViewHtml = (
    ref: FileViewReference,
    rendered = "",
    minimum = false,
    links = true,
): string => {
    const standard = ref.record ? "record" : defaultViewerMap.get(fileExtension(ref.file));
    const available = standard && (!minimum || standard === "markdown");
    const attr = (name: string, value?: string) =>
        value === undefined ? "" : ` data-${name}="${escapeHtml(value)}"`;
    return `<dooc-file-view${attr("file", ref.file)}${attr("standard", available && rendered ? standard : undefined)}${attr("label", ref.label)}${attr("source", ref.source === undefined ? undefined : JSON.stringify(ref.source))}${attr("origin", ref.origin)}${ref.inline ? " data-inline" : ""}${ref.header ? " data-header" : ""}${ref.record ? " data-record" : ""}${ref.page ? " data-page-view" : ""}${minimum ? " data-minimum" : ""}${links ? "" : " data-no-link"}>${available && rendered ? rendered : fileViewFallback(ref, links)}</dooc-file-view>`;
};
