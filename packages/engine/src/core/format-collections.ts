import { localFile } from "./files.js";
import { fenceFormat, isFormat } from "./formats.js";
import {
    parseSubformatQuery,
    SUBFORMAT_SCHEMA_VERSION,
    type SubformatEmbedOptions,
    type SubformatField,
} from "./subformats.js";
import { CODE_LANGS } from "./taxonomy.js";

const images = ["svg", "png", "jpg", "jpeg", "gif", "webp", "avif", "bmp", "ico", "tif", "tiff"];
const video = ["mp4", "webm", "mov", "m4v", "ogv"];
const audio = ["mp3", "wav", "ogg", "oga", "m4a", "flac", "aac"];
export const FORMAT_TRAITS: Readonly<Record<string, readonly string[]>> = {
    media: [...images, ...video, ...audio, "pdf", "dxf"],
    images,
    video,
    audio,
    codes: [
        ...CODE_LANGS,
        ...CODE_LANGS.map(fenceFormat),
        "svg",
        "yml",
        "htm",
        "sh",
        "h",
        "hpp",
        "rs",
        "rb",
        "kt",
        "tf",
    ],
    diagrams: ["svg", "dxf", "mermaid", "graphth", "schemath"],
    tables: ["csv", "tsv"],
    documents: ["md", "markdown", "txt", "pdf", "html", "htm", "termth"],
};

export const formatTraits = (format: string): string[] =>
    Object.entries(FORMAT_TRAITS).flatMap(([name, formats]) =>
        formats.includes(format) ? [name] : [],
    );

/** Slash-separated selectors intersect traits; the final segment can be an extension. */
export const formatSelector = (value: string): string => {
    const parts = value.split("/");
    if (
        parts.some(
            (part, index) =>
                !isFormat(part) ||
                (index < parts.length - 1 && !Object.hasOwn(FORMAT_TRAITS, part)),
        )
    )
        throw new Error(`Invalid format collection: ${value}`);
    return value;
};

export const isFormatSelector = (value: unknown): value is string => {
    if (typeof value !== "string") return false;
    try {
        formatSelector(value);
        return true;
    } catch {
        return false;
    }
};

export const matchesFormat = (
    format: string,
    selector: string,
    traits = formatTraits(format),
): boolean =>
    !selector ||
    selector === "all" ||
    selector.split("/").every((part) => traits.includes(part) || format === part);

export const formatReference = (file: string): string | undefined =>
    file.startsWith("format/") && !file.split("/").at(-1)?.includes(".")
        ? formatSelector(file.slice(7))
        : undefined;

export const parseFormatQuery = (query: string): SubformatEmbedOptions => {
    const params = new URLSearchParams(query);
    const extra: SubformatEmbedOptions = {};
    for (const key of ["view", "columns", "rows", "folder"]) {
        if (params.getAll(key).length > 1) throw new Error(`Duplicate embed parameter: ${key}`);
        const value = params.get(key);
        if (value === null) continue;
        if (key === "view") {
            if (value === "grid" || value === "expand") {
                extra.view = value;
                params.delete(key);
            }
        } else if (key === "folder") {
            if (value !== "." && !localFile(value))
                throw new Error("Folder must be a project-relative directory");
            extra.folder = value;
            params.delete(key);
        } else {
            const count = Number(value);
            if (!/^[1-9]\d*$/.test(value) || count > 12)
                throw new Error(`${key} must be between 1 and 12`);
            extra[key as "columns" | "rows"] = count;
            params.delete(key);
        }
    }
    return { ...parseSubformatQuery(params.toString()), ...extra };
};

export const inFormatFolder = (file: string, folder: string): boolean =>
    folder === "." || file.startsWith(`${folder}/`);

export const FORMAT_META_FIELDS: SubformatField[] = [
    { name: "file", title: "File", type: "string" },
    { name: "folder", title: "Folder", type: "string" },
    { name: "format", title: "Format", type: "string" },
    { name: "traits", title: "Traits" },
    { name: "kind", title: "Kind", type: "string", enum: ["file", "codeblock"] },
    { name: "line", title: "Line", type: "integer" },
];

export const formatMetadataSchema = (selector: string) => ({
    $schema: SUBFORMAT_SCHEMA_VERSION,
    $id: `format/${selector || "all"}.schema.json`,
    title: selector || "Formats",
    type: "object",
    properties: {
        file: { type: "string" },
        folder: { type: "string" },
        format: { type: "string" },
        traits: { type: "array", items: { type: "string" }, uniqueItems: true },
        kind: { type: "string", enum: ["file", "codeblock"] },
        line: { type: "integer", minimum: 1 },
    },
    required: FORMAT_META_FIELDS.map((field) => field.name),
    additionalProperties: false,
});
