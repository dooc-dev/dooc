import { compute, EngineError, engineEnabled } from "../core/compute.js";
import { parseSubformatRecord } from "../core/subformat-record.js";
import type { Subformat, SubformatRecord } from "../core/subformats.js";
import { prepareSources, withinRead } from "./read-scope.js";

type Fields = Record<string, unknown>;

const eligible = (text: string) => text.length <= 256 << 10 && !/[\uD800-\uDFFF]/u.test(text);

function project(sources: string[]) {
    return compute<(Fields | null)[]>("records", sources, undefined, (items) => {
        if (
            items.some((item) => item !== null && (typeof item !== "object" || Array.isArray(item)))
        )
            throw new EngineError("response", "Invalid YAML projection");
    });
}

const key = (source: string) => `yaml\0${source}`;
export function simpleYamlRecord(source: string) {
    if (engineEnabled("records") && eligible(source))
        return withinRead(key(source), () => project([source])?.[0]);
}

export function prepareRecords(sources: string[]) {
    if (engineEnabled("records")) prepareSources(sources, key, eligible, project);
}

/** Read in source order and keep validation with the current schema. A null
 * projection requires the full YAML parser, including its original errors. */
export function readRecords(
    files: readonly string[],
    format: Subformat["format"],
    read: (file: string) => string,
    validate: (data: Fields) => void,
    errors?: string[],
) {
    const records: SubformatRecord[] = [];
    const batch = format === "yaml" && engineEnabled("records");
    const pending: { file: string; content: string }[] = [];
    let units = 0;
    function report(file: string, error: unknown) {
        if (!errors || error instanceof EngineError) throw error;
        errors.push(`${file}: ${error instanceof Error ? error.message : error}`);
    }
    function accept(file: string, content: string, projection?: Fields | null) {
        try {
            const data = projection ?? parseSubformatRecord(content, format);
            validate(data);
            records.push({ file, content, data });
        } catch (error) {
            report(file, error);
        }
    }
    function flush() {
        if (!pending.length) return;
        const rows = project(pending.map(({ content }) => content));
        for (const [i, { file, content }] of pending.entries()) accept(file, content, rows?.[i]);
        pending.length = units = 0;
    }
    for (const file of files) {
        let content: string;
        try {
            content = read(file);
        } catch (error) {
            flush();
            report(file, error);
            continue;
        }
        if (!batch || !eligible(content)) {
            flush();
            accept(file, content);
            continue;
        }
        if (pending.length === 128 || units + content.length > 1 << 20) flush();
        pending.push({ file, content });
        units += content.length;
    }
    flush();
    return records;
}
