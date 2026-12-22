import { compute, EngineError, engineEnabled } from "../core/compute.js";
import { parseSubformatRecord } from "../core/subformat-record.js";
import type { Subformat, SubformatRecord } from "../core/subformats.js";

type Fields = Record<string, unknown>;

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
        const rows = compute<(Fields | null)[]>(
            "records",
            pending.map(({ content }) => content),
            undefined,
            (items) => {
                if (
                    items.some(
                        (item) =>
                            item !== null && (typeof item !== "object" || Array.isArray(item)),
                    )
                )
                    throw new EngineError("response", "Invalid YAML projection");
            },
        );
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
        if (!batch || content.length > 256 << 10 || /[\uD800-\uDFFF]/u.test(content)) {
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
