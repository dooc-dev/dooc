import type { ParsedManifest } from "./content-metadata.js";
import {
    isDependencyDirectory,
    isExecutableConfig,
    localFile,
    manifestDirectory,
} from "./files.js";
import { PREVIEWERS } from "./previewers.js";

export type InlineViewer = string | { name: string; svg?: string; path: string };

export interface FormatViewer {
    ext: string;
    source: string;
    origin?: string;
    inline: boolean;
    name?: string;
    svg?: string;
}

const modulePath = (file: string) => /\.m?js$/.test(file);
const relativePath = (file: string) => file.replace(/^\.\//, "");
const projectPath = (file: string) =>
    localFile(file) &&
    !isExecutableConfig(file) &&
    !file.split("/").some(isDependencyDirectory) &&
    !file.includes("*");

/** Resolve a manifest entry to a shipped ID, a project file or a public GitHub raw URL. */
export const formatViewerSource = (input: unknown): string | undefined => {
    if (typeof input !== "string" || input !== input.trim() || input.length > 4096) return;
    if (input.startsWith("dooc:"))
        return PREVIEWERS.some(({ id }) => input === `dooc:${id}`) ? input : undefined;
    if (input.startsWith("https://")) {
        const match =
            /^https:\/\/(github\.com|raw\.githubusercontent\.com)\/([\w.-]+)\/([\w.-]+)\/(.+)$/.exec(
                input,
            );
        if (!match) return;
        const [, host, owner, repo, target] = match;
        const tree = host === "github.com" && target?.startsWith("tree/");
        if (!target || (host === "github.com" && !tree && !target.startsWith("blob/"))) return;
        const path = host === "github.com" ? target.slice(5) : target;
        const entry = tree ? `${path.replace(/\/$/, "")}/viewer.js` : path;
        if (!entry.includes("/") || !modulePath(entry)) return;
        const raw = `${owner}/${repo}/${entry}`;
        try {
            if (!localFile(decodeURIComponent(raw)) || /[\\?#\s]|%2f/i.test(raw)) return;
        } catch {
            return;
        }
        return `https://raw.githubusercontent.com/${raw}`;
    }
    const path = relativePath(input);
    const file = path.endsWith("/") ? `${path}viewer.js` : path;
    if (projectPath(file) && modulePath(file)) return file;
};

export const parseInlineViewers = (value: unknown, field: string): InlineViewer[] => {
    if (!Array.isArray(value)) throw new Error(`${field} must be a list`);
    const seen = new Set<string>();
    return value.map((entry: unknown, index) => {
        const key = `${field}[${index}]`;
        const item = typeof entry === "string" ? { path: entry } : entry;
        if (!item || typeof item !== "object" || !("path" in item))
            throw new Error(`${key} must be a path or an object with name, optional svg and path`);
        const { path } = item;
        const source = formatViewerSource(path);
        if (!source || typeof path !== "string")
            throw new Error(`${key} has an invalid viewer path`);
        if (seen.has(source)) throw new Error(`${field} must list unique viewer sources`);
        seen.add(source);
        if (typeof entry === "string") return entry;
        if (Object.keys(item).some((key) => !["name", "svg", "path"].includes(key)))
            throw new Error(`Unknown ${key} field`);
        const { name, svg } = item as Record<string, unknown>;
        if (typeof name !== "string" || !name.trim() || name.length > 80 || /[\r\n]/.test(name))
            throw new Error(`${key}.name must be a non-empty label up to 80 characters`);
        if (svg === undefined) return { name, path };
        if (typeof svg !== "string" || !svg.endsWith(".svg") || !projectPath(relativePath(svg)))
            throw new Error(`${key}.svg must be a local SVG path`);
        return { name, svg, path };
    });
};

/** Keep collected files and executable viewer requests separate. */
export const formatViewers = (manifest: ParsedManifest): FormatViewer[] => {
    const result: FormatViewer[] = [];
    const collect = (formats: ParsedManifest["formats"], origin?: string) => {
        for (const [ext, format] of Object.entries(formats ?? {})) {
            const add = (value: InlineViewer, inline: boolean) => {
                const item = typeof value === "string" ? { path: value } : value;
                const source = formatViewerSource(item.path);
                if (!source) return;
                const base = manifestDirectory(origin);
                result.push({
                    ext,
                    inline,
                    source: localFile(source) ? base + source : source,
                    ...("name" in item ? { name: item.name } : {}),
                    ...("svg" in item && item.svg ? { svg: base + relativePath(item.svg) } : {}),
                    ...(origin ? { origin } : {}),
                });
            };
            if (format.viewer) add(format.viewer, false);
            for (const source of format.inline_viewers ?? []) add(source, true);
        }
    };
    collect(manifest.formats);
    for (const [origin, formats] of Object.entries(manifest.includedFormats ?? {}))
        collect(formats, origin);
    return result;
};

export const formatViewerFiles = (manifest: ParsedManifest) =>
    formatViewers(manifest).flatMap(({ source, svg }) => [source, svg].filter(localFile));
