import type { ParsedManifest } from "../core/content-metadata.js";
import { type SchemaContext, schemaResolver } from "../core/schema-refs.js";
import type { ErrorKind } from "./check-types.js";
import { projectFiles } from "./files.js";
import { posix } from "./host.js";
import { readRecords } from "./record-batch.js";
import { subformatText } from "./subformat-schema.js";
import {
    loadSubformat,
    recordFiles,
    referencedExtension,
    validateSubformatRecord,
} from "./subformats.js";

export interface RecordError {
    file: string;
    message: string;
    kind: ErrorKind;
}

/** Paths to other records in one value, with the place they appear. */
const recordPaths = (
    schema: Record<string, unknown>,
    context: SchemaContext,
    types: ReadonlySet<string>,
) => {
    const resolve = schemaResolver(schema, context);
    const paths = (
        definition: unknown,
        value: unknown,
        at: string,
        open: unknown[],
    ): string[][] => {
        // A combinator may name itself for the same value. Descending into data always ends.
        if (open.includes(definition)) return [];
        const node = resolve(definition);
        const next = [...open, definition];
        const same = ["allOf", "anyOf", "oneOf"].flatMap((key) =>
            Array.isArray(node[key])
                ? (node[key] as unknown[]).flatMap((option) => paths(option, value, at, next))
                : [],
        );
        if (typeof value === "string") {
            const ext = referencedExtension(node.pattern);
            return ext && types.has(ext) && new RegExp(String(node.pattern), "u").test(value)
                ? [...same, [at, value]]
                : same;
        }
        if (!value || typeof value !== "object") return same;
        const properties = (node.properties ?? {}) as Record<string, unknown>;
        const prefix = Array.isArray(node.prefixItems) ? node.prefixItems : [];
        return [
            ...same,
            ...Object.entries(value).flatMap(([key, child]) => {
                const inner = Array.isArray(value)
                    ? (prefix[Number(key)] ?? node.items)
                    : Object.hasOwn(properties, key)
                      ? properties[key]
                      : node.additionalProperties;
                return inner && typeof inner === "object"
                    ? paths(inner, child, `${at}/${key}`, [])
                    : [];
            }),
        ];
    };
    return (data: unknown) => paths(schema, data, "", []);
};

/** Validate every registered record, shown on a page or not, and the records it points to. */
export const recordErrors = (
    root: string,
    manifest: ParsedManifest,
    domains: readonly string[] = [],
): RecordError[] => {
    const formats = manifest.subformats ?? [];
    if (!formats.length) return [];
    const types = new Set(formats.map(({ ext }) => ext));
    const existing = new Set(projectFiles(root).map(({ path }) => path));
    return formats.flatMap((config) => {
        const files = recordFiles(root, manifest, config.ext, domains);
        const found: RecordError[] = [];
        try {
            if (!existing.has(config.schema))
                throw new Error("Subformat schema is not available in the workspace");
            const loaded = loadSubformat(root, config, domains, manifest);
            const pathsIn = recordPaths(loaded.source.schema, loaded.source.context, types);
            // Records of a mounted project keep paths relative to that project.
            const owner = manifest.includedRecordSources?.[config.ext]?.directory;
            const messages: string[] = [];
            const records = readRecords(
                files,
                config.format,
                (path) => subformatText(root, path),
                (data) => validateSubformatRecord(loaded, data),
                messages,
            );
            for (const message of messages)
                found.push({
                    file: files.find((file) => message.startsWith(`${file}: `)) ?? config.schema,
                    message,
                    kind: "schema",
                });
            for (const { file, data } of records)
                for (const [at, target] of new Map(
                    pathsIn(data).map((path) => [path.join("\0"), path] as const),
                ).values())
                    if (
                        target &&
                        !existing.has(target) &&
                        !(owner && existing.has(posix.join(owner, target)))
                    )
                        found.push({
                            file,
                            message: `${file}: ${at} points to a missing record: ${target}`,
                            kind: "reference",
                        });
        } catch (error) {
            found.push({
                file: config.schema,
                message: `${config.schema}: ${error instanceof Error ? error.message : error}`,
                kind: "schema",
            });
        }
        return found;
    });
};
