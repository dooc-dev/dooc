import type { Block } from "../core/blocks.js";
import {
    FORMAT_META_FIELDS,
    formatMetadataSchema,
    formatTraits,
    inFormatFolder,
    matchesFormat,
} from "../core/format-collections.js";
import { fenceFormat, fileFormat } from "../core/formats.js";
import { isBinaryAsset, isFigureFile } from "../core/previewers.js";
import {
    filterSubformatRecords,
    type SubformatCollection,
    type SubformatEmbedOptions,
    type SubformatRecord,
    sortSubformatRecords,
    validateSubformatOptions,
} from "../core/subformats.js";
import { parseContentSource } from "./code-blocks.js";
import { figureName } from "./figures.js";
import { projectFiles } from "./files.js";
import { resourceIndex } from "./resource-index.js";
import { readTextfile } from "./textfile.js";

/** Virtual metadata records share the Subformat reader without becoming editable record files. */
export const readFormatCollection = (
    root: string,
    selector: string,
    options: SubformatEmbedOptions = {},
    textfiles?: ReadonlyMap<string, string>,
): SubformatCollection => {
    validateSubformatOptions(options, FORMAT_META_FIELDS);
    const paths = projectFiles(root).map((file) => file.path);
    const alias = selector && fenceFormat(selector);
    // Named collections already have their file list. Only "all" and ambiguous fence
    // aliases need a complete workspace index to discover available formats and sources.
    const inlineFolder =
        selector && selector !== "all" && alias === selector ? (options.folder ?? ".") : undefined;
    const index = resourceIndex(root, paths, [], inlineFolder);
    const match =
        alias !== selector &&
        !index.formats?.includes(selector) &&
        !paths.some((file) => fileFormat(file) === selector)
            ? alias
            : selector;
    const candidates: SubformatRecord[] = [];
    const sources = new Map<SubformatRecord, string | undefined>();
    const add = (
        file: string,
        format: string,
        line: number,
        inline: boolean,
        source?: string,
    ): void => {
        const traits = formatTraits(format);
        if (inline && !traits.includes("codes")) traits.push("codes");
        if (
            !matchesFormat(format, match, traits) ||
            (options.folder && !inFormatFolder(file, options.folder))
        )
            return;
        const folder = file.slice(0, file.lastIndexOf("/")) || ".";
        const data = {
            file,
            folder: file.includes("/") ? folder : ".",
            format,
            traits,
            kind: inline ? "codeblock" : "file",
            line,
        };
        const record: SubformatRecord = { file, data, content: JSON.stringify(data) };
        candidates.push(record);
        if (inline) sources.set(record, source);
    };
    const files =
        selector && selector !== "all" ? paths : (index.files ?? []).map((item) => item.file);
    for (const file of files) add(file, fileFormat(file), 1, false);
    for (const block of index.codeblocks)
        if (block.inline !== false)
            add(block.source.file, block.format, block.source.line, true, block.content);
    const records = filterSubformatRecords(candidates, options, FORMAT_META_FIELDS);
    for (const record of records) {
        const { file } = record;
        const format = record.data.format as string;
        const inline = sources.has(record);
        const source = sources.get(record);
        if (!inline && isFigureFile(file)) {
            record.preview = [{ type: "figureRef", name: figureName(file) }];
        } else if (inline || !isBinaryAsset(file)) {
            try {
                const content = source ?? textfiles?.get(file) ?? readTextfile(root, file);
                const parsed = parseContentSource(format, content, file);
                record.preview =
                    parsed && !parsed.errors.length && parsed.blocks.length
                        ? parsed.blocks
                        : [{ type: "code", lang: format, lines: content.split("\n") }];
            } catch {
                // Binary files keep their metadata and source link when no previewer is available.
            }
        }
        if (record.preview && record.preview[0]?.type !== "figureRef") {
            for (const block of record.preview) {
                if (inline) block.inlineFile = { name: `inline.${format}`, source: source ?? "" };
                else {
                    block.sourceFile = file;
                    block.viewerDraft = textfiles?.get(file);
                }
            }
        } else if (!record.preview) record.preview = [{ type: "code", filename: file, lines: [] }];
    }
    return {
        ext: `format/${selector || "all"}`,
        schema: `format/${selector || "all"}.schema.json`,
        format: "json",
        resource: true,
        fields: FORMAT_META_FIELDS,
        records: sortSubformatRecords(
            records,
            FORMAT_META_FIELDS.find((field) => field.name === options.sort_by),
            options.sort_order === "desc",
        ),
    };
};

export const formatCollectionBlock = (
    collection: SubformatCollection,
    options: SubformatEmbedOptions = {},
): Block => ({
    type: "code",
    lang: "json",
    lines: JSON.stringify(formatMetadataSchema(collection.ext.slice(7)), null, 2).split("\n"),
    subformat: collection,
    embed: { view: "grid", columns: 3, rows: 2, fields: ["folder"], ...options },
});
