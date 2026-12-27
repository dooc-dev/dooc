import { fileExtension } from "./files.js";
import { modelFormats } from "./model-formats.js";
import { parseFileReference } from "./textfile.js";

export const PREVIEWERS = [
    { id: "table", label: "Table", extensions: ["csv", "tsv"] },
    { id: "image", label: "Image", extensions: ["png", "jpg", "jpeg", "webp", "gif", "svg"] },
    { id: "html", label: "HTML", extensions: ["html", "htm"] },
    { id: "markdown", label: "Markdown", extensions: ["md", "markdown"] },
    {
        id: "code",
        label: "Code",
        extensions: [
            "txt",
            "text",
            "diff",
            "patch",
            "graphql",
            "tf",
            "log",
            "json",
            "yaml",
            "yml",
            "toml",
            "xml",
            "css",
            "js",
            "jsx",
            "ts",
            "tsx",
            "mjs",
            "cjs",
            "py",
            "rs",
            "go",
            "java",
            "c",
            "h",
            "cpp",
            "hpp",
            "cs",
            "rb",
            "php",
            "swift",
            "kt",
            "sh",
            "bash",
            "ps1",
            "sql",
            "tdl",
        ],
    },
    { id: "video", label: "Video", extensions: ["mp4", "webm"] },
    { id: "audio", label: "Audio", extensions: ["mp3", "wav", "flac", "ogg", "oga", "m4a", "aac"] },
    { id: "font", label: "Font", extensions: ["ttf", "otf", "woff", "woff2"] },
    { id: "lottie", label: "Lottie", extensions: ["lottie"] },
    { id: "map", label: "Map", extensions: ["geojson", "gpx", "kml", "kmz"] },
    { id: "calendar", label: "Calendar", extensions: ["ics"] },
    { id: "psd", label: "Photoshop", extensions: ["psd", "psb"] },
    { id: "pdf", label: "PDF", extensions: ["pdf"] },
    { id: "mermaid", label: "Mermaid", extensions: ["mermaid", "mmd"] },
    { id: "graphth", label: "Graph", extensions: ["graphth"] },
    { id: "schemath", label: "Schema graph", extensions: ["schemath"] },
    { id: "callouth", label: "Callout", extensions: ["callouth"] },
    { id: "termth", label: "Term", extensions: ["termth"] },
    { id: "record", label: "Subformat record", extensions: [] },
    { id: "dooc-model-viewer", label: "3D model", extensions: modelFormats },
    { id: "dxf", label: "DXF", extensions: ["dxf"] },
] as const;

export type PreviewerId = (typeof PREVIEWERS)[number]["id"];

export const defaultViewerMap = new Map<string, PreviewerId>(
    PREVIEWERS.flatMap(({ id, extensions }) => extensions.map((ext) => [ext, id] as const)),
);

/** These viewers construct their own UI from the file, without server-rendered markup. */
export const fileOnlyViewers = new Set<PreviewerId>([
    "audio",
    "font",
    "lottie",
    "map",
    "calendar",
    "psd",
    "dooc-model-viewer",
]);

// Container and binary assets cannot safely round-trip through a text editor.
const binaryExtensions = new Set<string>([
    ...PREVIEWERS.filter(({ id }) => ["audio", "font", "lottie", "psd"].includes(id)).flatMap(
        ({ extensions }) => [...extensions],
    ),
    "kmz",
    "blend",
    "glb",
    "vrm",
    "3mf",
    "3ds",
    "drc",
    "usdc",
    "usdz",
]);
export const isBinaryAsset = (file: string) => binaryExtensions.has(fileExtension(file));

/** Editor grammars describe the source representation independently of the preview. */
export function sourceLanguage(extension: string) {
    switch (extension) {
        case "gltf":
        case "geojson":
            return "json";
        case "gpx":
        case "kml":
        case "dae":
            return "xml";
        default:
            return extension;
    }
}

const figureViewers = new Set<PreviewerId | undefined>(["image", "html", "video", "pdf", "dxf"]);
export const isFigureFile = (file: string): boolean =>
    figureViewers.has(defaultViewerMap.get(fileExtension(file)));

export interface PreviewSettings {
    viewers?: "standard" | "minimum";
    domains: string[];
}

export const defaultPreviewSettings = (): PreviewSettings => ({
    domains: [],
});

/** Exact DNS names only: no schemes, credentials, ports, wildcard or implicit subdomains. */
export const normalizePreviewDomain = (input: string): string => {
    const domain = input.trim().toLowerCase();
    if (
        domain.length > 253 ||
        !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(
            domain,
        ) ||
        /\.(?:localhost|local|internal|invalid|test)$/.test(domain)
    )
        throw new Error(`Invalid public domain: ${input}`);
    return domain;
};

/** Application-owned policy; document sources cannot grant network access. */
export const parsePreviewSettings = (input: unknown): PreviewSettings => {
    if (!input || typeof input !== "object" || Array.isArray(input))
        throw new Error("previews must be an object");
    const value = input as Record<string, unknown>;
    for (const key of Object.keys(value))
        if (key !== "domains" && key !== "viewers")
            throw new Error(`Unknown previews field: ${key}`);
    const settings = defaultPreviewSettings();
    if (value.viewers !== undefined) {
        if (value.viewers !== "standard" && value.viewers !== "minimum")
            throw new Error("viewers must be standard or minimum");
        settings.viewers = value.viewers;
    }
    if (value.domains !== undefined) {
        if (!Array.isArray(value.domains) || value.domains.some((d) => typeof d !== "string"))
            throw new Error("previews.domains must be a list of domains");
        settings.domains = value.domains.map(normalizePreviewDomain);
        if (new Set(settings.domains).size !== settings.domains.length)
            throw new Error("Duplicate allowed domain");
    }
    return settings;
};

export const allowedPreviewUrl = (source: string, domains: readonly string[]): URL => {
    const url = new URL(source);
    if (
        url.protocol !== "https:" ||
        url.username ||
        url.password ||
        url.port ||
        /[\\\s]/.test(source)
    )
        throw new Error(
            "External previews require an HTTPS URL without credentials or a custom port",
        );
    if (!domains.includes(url.hostname)) throw new Error(`Domain is not allowed: ${url.hostname}`);
    return url;
};

/** Selects a registered previewer only; reading files and executing content are separate. */
export const resolvePreviewer = (
    source: string,
    settings: PreviewSettings = defaultPreviewSettings(),
): PreviewerId | undefined => {
    let path: string;
    try {
        path =
            /^[a-z][a-z\d+.-]*:/i.test(source) || source.startsWith("//")
                ? decodeURIComponent(allowedPreviewUrl(source, settings.domains).pathname)
                : parseFileReference(source, true).file;
    } catch {
        return undefined;
    }
    return defaultViewerMap.get(fileExtension(path));
};
