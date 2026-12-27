import { escapeHtml } from "./escape-html.js";
import { OPENAPI_ICON } from "./icons.js";
import { defaultViewerMap, type PreviewerId } from "./previewers.js";

// Only bundled artwork can become inline markup. Project SVGs are loaded as images.
const symbols = {
    map: '<path d="m2 6 6-3 8 3 6-3v15l-6 3-8-3-6 3ZM8 3v15m8-12v15"/>',
    lottie: '<circle cx="12" cy="12" r="9"/><path d="M6.5 16c6.5 0 4.5-8 11-8"/>',
    json: '<path d="M9 3Q6 3 6 6v3q0 3-3 3 3 0 3 3v3q0 3 3 3M15 3q3 0 3 3v3q0 3 3 3-3 0-3 3v3q0 3-3 3"/>',
    yaml: '<path d="M4 4v14a2 2 0 0 0 2 2h4M4 8h6m4 0h6m-10 6h10m-6 6h6"/>',
    markdown:
        '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 15V9l2.5 3L12 9v6m5-6v6m0 0-2-2m2 2 2-2"/>',
    code: '<path d="m7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16"/>',
    table: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M3 14h18M10 9v11"/>',
    record: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 9h2m4 0h4M7 15h2m4 0h4"/>',
    calendar:
        '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18M8 15h2m4 0h2"/>',
    html: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M2 9h20m-12 3-3 2.5 3 2.5m4-5 3 2.5-3 2.5"/>',
    image: '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="9" r="2"/><path d="m4 18 5-5 3 3 5-6 4 4"/>',
    video: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="m10 9 5 3-5 3z"/>',
    audio: '<path d="M3 10v4m4-8v12m5-15v18m5-14v10m4-7v4"/>',
    font: '<path d="m3 19 6-15 6 15M5 14h8m3-3c5-3 5 2 5 4v4m0-5c-7 0-7 7 0 4"/>',
    pdf: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zm0 0v6h6M8 12h8m-8 5h5"/>',
    psd: '<path d="m2 8 10-5 10 5-10 5zm0 4 10 5 10-5M2 16l10 5 10-5"/>',
    "dooc-model-viewer": '<path d="m12 2 9 5v10l-9 5-9-5V7Zm0 20V12l9-5M3 7l9 5"/>',
    dxf: '<path d="M12 3v4m0 0L4 21M12 7l8 14M4 12q8 8 16 0"/><circle cx="12" cy="7" r="2"/>',
    mermaid:
        '<rect x="8" y="2" width="8" height="6" rx="1"/><rect x="2" y="16" width="7" height="5" rx="1"/><rect x="15" y="16" width="7" height="5" rx="1"/><path d="M12 8v4m-7 4v-4h14v4"/>',
    graphth:
        '<circle cx="6" cy="12" r="3"/><circle cx="18" cy="5" r="3"/><circle cx="18" cy="19" r="3"/><path d="m9 10 6-4m-6 8 6 4m3-10v8"/>',
    schemath:
        '<rect x="2" y="3" width="8" height="12" rx="1"/><rect x="14" y="9" width="8" height="12" rx="1"/><path d="M2 7h8m4 6h8m-12-2h2v6h2"/>',
    callouth: '<path d="M4 4h16v13h-9l-6 4v-4H3V4Zm8 4v2m0 3v.1"/>',
    termth: '<path d="M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5Q17 3 12 6Zm0 0v14M5 9h3m-3 4h3"/>',
} satisfies Record<PreviewerId | "json" | "yaml", string>;

export function viewerIcon(name: string): string {
    if (name === "openapi") return OPENAPI_ICON;
    if (!Object.hasOwn(symbols, name)) return "";
    return `<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${symbols[name as keyof typeof symbols]}</svg>`;
}

export const formatSymbols = Object.fromEntries(
    Object.keys(symbols).map((key) => [key, viewerIcon(key)]),
);
export const formatKinds: Readonly<Record<string, string>> = {
    ...Object.fromEntries(defaultViewerMap),
    json: "json",
    yaml: "yaml",
    yml: "yaml",
    media: "video",
    images: "image",
    codes: "code",
    diagrams: "graphth",
    tables: "table",
    documents: "markdown",
};

export function formatIcon(path: string): string {
    const ext = path.split("/").pop()?.toLowerCase().replace(/^\./, "") ?? "";
    const key = Object.hasOwn(formatKinds, ext) ? formatKinds[ext] : ext;
    return viewerIcon(key ?? "code") || viewerIcon("code");
}

export function sourceButton(format: string, apiSource?: string): string {
    let ext = format.toLowerCase();
    if (apiSource && !/^(json|ya?ml)$/.test(ext))
        ext = apiSource.trimStart().startsWith("{") ? "json" : "yaml";
    if (ext === "yml") ext = "yaml";
    const label = escapeHtml(ext.toUpperCase());
    return `<button type="button" class="inline-source inline-rule-label" aria-pressed="true" title="${label}">${formatIcon(ext)}<span>${label}</span></button>`;
}
