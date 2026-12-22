import type { Code } from "mdast";
import type { Block } from "../core/blocks.js";
import { EngineError } from "../core/compute.js";
import { parseTable } from "../core/delimited.js";
import { parseGraphSource } from "../core/graph.js";
import { parseSchemaSource } from "../core/schema-graph.js";
import { CODE_TEMPLATES } from "../core/taxonomy.js";
import { parseCallout } from "./callouts.js";
import { withinRead } from "./read-scope.js";
import { parseTermSource } from "./terms.js";

export function dataTable(source: string, language: "csv" | "tsv", id: string, caption?: string) {
    const result = parseTable(source, language === "csv" ? "," : "\t");
    if (typeof result === "string") throw new Error(result);
    const [headers, ...rows] = result;
    return {
        type: "table" as const,
        dataSource: id,
        headers: headers ?? [],
        rows,
        ...(caption ? { caption } : {}),
    };
}

export function schemaContent(source: string, caption?: string) {
    const lines = source.split("\n");
    const indent = Math.min(
        ...lines.filter((line) => line.trim()).map((line) => /^\s*/.exec(line)?.[0].length ?? 0),
    );
    const parsed = parseSchemaSource(lines.map((line) => line.slice(indent)).join("\n"));
    if (!source.trim()) parsed.errors.push({ line: 0, message: "schema is empty" });
    return {
        blocks: [
            {
                type: "schemaGraph",
                source,
                graph: parsed.model,
                ...(caption ? { caption } : {}),
            },
        ] as Extract<Block, { type: "schemaGraph" }>[],
        errors: parsed.errors,
    };
}

export function graphContent(source: string, caption?: string) {
    const parsed = parseGraphSource(source);
    if (!source.trim()) parsed.errors.push({ line: 0, message: "graph is empty" });
    return {
        blocks: [
            { type: "graph", source, graph: parsed.model, ...(caption ? { caption } : {}) },
        ] as Extract<Block, { type: "graph" }>[],
        errors: parsed.errors,
    };
}

export const parseContentSource = (
    language: string,
    source: string,
    id: string,
    caption?: string,
) => {
    if (language === "csv" || language === "tsv") {
        try {
            return { blocks: [dataTable(source, language, id, caption)] as Block[], errors: [] };
        } catch (error) {
            if (error instanceof EngineError) throw error;
            return {
                blocks: [] as Block[],
                errors: [
                    { line: 0, message: error instanceof Error ? error.message : String(error) },
                ],
            };
        }
    }
    if (language === "mermaid" || language === "mmd")
        return {
            blocks: [{ type: "code", lang: "mermaid", lines: source.split("\n") }] as Block[],
            errors: [],
        };
    if (language === "callouth") {
        const { body, errors } = parseCallout(source);
        return {
            blocks: [{ type: "callout", body, ...(caption ? { title: caption } : {}) }] as Block[],
            errors,
        };
    }
    if (language === "schemath") return schemaContent(source, caption);
    if (language === "graphth") return graphContent(source, caption);
    if (language === "termth") {
        const parsed = parseTermSource(id, source);
        return {
            blocks: parsed.entries.map((entry): Block => ({ type: "term", entry })),
            errors: parsed.errors,
        };
    }
    return undefined;
};

/** Fenced and file-backed definitions share their parsers and rendered blocks. */
export const parseContentCode = (node: Code, raw: string, file = "inline") => {
    if (!node.lang || !Object.hasOwn(CODE_TEMPLATES, node.lang)) return undefined;
    const errors: { line: number; message: string }[] = [];
    const slice = raw.slice(node.position?.start.offset, node.position?.end.offset);
    const opening = /^(`{3,}|~{3,})/.exec(slice)?.[1];
    const closing = /\n {0,3}(`{3,}|~{3,})[ \t]*$/.exec(slice)?.[1];
    if (!opening || !closing || closing[0] !== opening[0] || closing.length < opening.length)
        errors.push({ line: -1, message: "close the code fence" });
    if (node.lang === "termth" && node.meta)
        errors.push({ line: -1, message: "termth takes no ID; write name and definition as YAML" });
    const lang = node.lang;
    const id = `${file}#L${node.position?.start.line ?? 1}`;
    const caption = node.meta?.trim();
    // Validation and block conversion read the same immutable semantic fence.
    // Keep closing-marker diagnostics specific to the current raw source.
    const parsed = withinRead(`fence\0${JSON.stringify([id, lang, caption, node.value])}`, () =>
        parseContentSource(lang, node.value, id, caption),
    );
    return { blocks: parsed?.blocks ?? [], errors: [...errors, ...(parsed?.errors ?? [])] };
};
