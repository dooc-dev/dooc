import type { ParsedManifest } from "../core/content-metadata.js";
import { docIconFile, type FileLayout } from "../core/files.js";
import { squareSvg } from "../core/icons.js";
import { projectFilePath } from "./files.js";
import { existsSync, join, readdirSync, readFileSync, relative } from "./host.js";
import { assertNotIgnored, ignoredFiles } from "./ignored-files.js";
import { readTextfile, textfilePath } from "./textfile.js";
import { themeVariants } from "./theme-variants.js";

export { squareSvg };

export const ICONS_DIR = "icons";

/** Only implicit, unshared icon files belong to a page's lifecycle. */
export const ownsDocIcon = (id: string, manifest: ParsedManifest): boolean => {
    const file = docIconFile(id, manifest.files);
    return (
        !Object.hasOwn(manifest.files?.icons ?? {}, id) &&
        ![
            manifest.icon,
            ...Object.values(manifest.themeIcons ?? {}),
            ...Object.values(manifest.files?.icons ?? {}),
        ].includes(file)
    );
};

const ROOT_SVG_RE = /<svg\b[^>]*>/i;
export const projectIcon = (root: string, file: unknown): string => {
    if (typeof file !== "string" || !file.endsWith(".svg")) throw new Error("Choose an SVG file");
    projectFilePath(root, file);
    const svg = squareSvg(readTextfile(root, file));
    if (!svg) throw new Error("SVG requires a viewBox or width and height");
    return svg;
};

export const siteIconAssets = (
    root: string,
    manifest: ParsedManifest,
    themes?: string[],
): { icon?: string; iconVariants?: Record<string, string> } => {
    if (!manifest.icon) return {};
    const svg = (file: string) => {
        const icon = squareSvg(readTextfile(root, file));
        if (!icon) throw new Error(`${file}: expected an SVG with a viewBox or width and height`);
        return icon;
    };
    const icon = svg(manifest.icon);
    const variants = Object.entries(
        manifest.themeIcons ?? themeVariants(root, manifest.icon, themes, manifest),
    );
    return {
        icon,
        ...(variants.length
            ? {
                  iconVariants: Object.fromEntries(
                      variants.map(([theme, file]) => [theme, svg(file)]),
                  ),
              }
            : {}),
    };
};

/** Read icons/ (docId → svg markup). An icon with no doc is an error (missed rename / delete). */
export const loadIcons = (
    root: string,
    docIds: ReadonlySet<string>,
    siteIconFile?: string,
    layout?: FileLayout,
    siteIcons: readonly string[] = [],
): { icons: Map<string, string>; errors: string[] } => {
    const icons = new Map<string, string>();
    const errors: string[] = [];
    let files: string[] = [];
    try {
        const dir = textfilePath(root, ICONS_DIR);
        files = existsSync(dir)
            ? readdirSync(dir, { recursive: true, withFileTypes: true })
                  .filter((entry) => entry.isFile() || entry.isSymbolicLink())
                  .map((entry) =>
                      relative(dir, join(entry.parentPath, entry.name)).replaceAll("\\", "/"),
                  )
            : [];
    } catch (error) {
        errors.push(`${ICONS_DIR}: ${error}`);
    }
    const ignored = ignoredFiles(
        root,
        files.map((file) => `${ICONS_DIR}/${file}`),
    );
    const defaults = new Map(
        [...docIds].map((id) => [docIconFile(id, layout && { ...layout, icons: undefined }), id]),
    );
    for (const f of files) {
        if (ignored.has(`${ICONS_DIR}/${f}`)) continue;
        if (f.split("/").some((part) => part.startsWith("."))) {
            continue;
        }
        const id = defaults.get(`${ICONS_DIR}/${f}`) ?? (f.endsWith(".svg") ? f.slice(0, -4) : "");
        if (!docIds.has(id)) {
            if (siteIconFile?.replace(/^\.\//, "") === `${ICONS_DIR}/${f}`) continue;
            if (
                siteIcons.includes(`${ICONS_DIR}/${f}`) ||
                Object.values(layout?.icons ?? {}).includes(`${ICONS_DIR}/${f}`)
            )
                continue;
            if (
                id &&
                (existsSync(join(root, `content/${id}.md`)) ||
                    (id.endsWith(".md") && existsSync(join(root, id))))
            )
                continue;
            errors.push(`${ICONS_DIR}/${f}: no matching doc (content/${id || f}.md)`);
            continue;
        }
        try {
            const svg = readTextfile(root, `${ICONS_DIR}/${f}`);
            if (!ROOT_SVG_RE.test(svg)) throw new Error("not an svg");
            icons.set(id, svg);
        } catch (error) {
            errors.push(`${ICONS_DIR}/${f}: ${error instanceof Error ? error.message : error}`);
        }
    }
    for (const id of docIds)
        if (layout?.icons?.[id] || !icons.has(id)) {
            try {
                const source = docIconFile(id, layout);
                const file = textfilePath(root, source);
                if (!existsSync(file)) continue;
                if (!layout?.icons?.[id] && ignoredFiles(root, [source]).has(source)) continue;
                assertNotIgnored(root, source);
                const svg = readFileSync(file, "utf8");
                if (!ROOT_SVG_RE.test(svg)) throw new Error("not an svg");
                icons.set(id, svg);
            } catch (error) {
                errors.push(`${docIconFile(id, layout)}: ${error}`);
            }
        }
    return { icons, errors };
};
