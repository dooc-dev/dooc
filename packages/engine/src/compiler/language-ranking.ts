import { francAll } from "franc";
import { data } from "franc/data.js";
import { expressions } from "franc/expressions.js";
import {
    type Adapter,
    compute,
    EngineError,
    engineEnabled,
    loadedEngine,
} from "../core/compute.js";

export interface Sample {
    text: string;
    minimum: number;
}

const scripts = Object.entries(expressions);
const trained = new WeakSet<Adapter>();

// Keep script detection and Unicode casing on the same JS version as franc.
// Its trigram window, punctuation removal and length use UTF-16 code units.
function prepare({ text, minimum }: Sample) {
    const value = text.slice(0, 2048);
    let top = 0;
    let script = "und";
    if (text.length >= minimum) {
        for (const [name, pattern] of scripts) {
            const count = value.match(pattern)?.length ?? 0;
            if (count > top) {
                top = count;
                script = name;
            }
        }
    }
    const normalized = value
        .replace(/[!-@\s]+/g, " ")
        .trim()
        .toLowerCase();
    // A partial edit or the 2,048-unit cutoff can leave unmatched surrogates.
    // Replacing them would merge distinct trigrams and change near-tie scores.
    return {
        script,
        length: value.length,
        text: /[\uD800-\uDFFF]/u.test(normalized)
            ? Array.from({ length: normalized.length }, (_, i) => normalized.charCodeAt(i))
            : normalized,
    };
}

/** Without a filter, return the full ranking for differential checks. */
export function rankProse(samples: Sample[], keep?: string[]): [string, number][][] {
    if (engineEnabled("language") && samples.length) {
        const ranked: [string, number][][] = [];
        for (let start = 0; start < samples.length; start += 256) {
            const binding = loadedEngine();
            const models =
                binding && trained.has(binding)
                    ? undefined
                    : Object.fromEntries(
                          Object.entries(data).map(([script, languages]) => [
                              script,
                              Object.entries(languages),
                          ]),
                      );
            const batch = samples.slice(start, start + 256).map(prepare);
            const result = compute<[string, number][][]>(
                "language",
                {
                    models,
                    keep,
                    samples: batch,
                },
                undefined,
                (rows) => {
                    if (
                        rows.length !== batch.length ||
                        rows.some(
                            (row) =>
                                !Array.isArray(row) ||
                                !row.length ||
                                row.length > 256 ||
                                row.some(
                                    (item) =>
                                        !Array.isArray(item) ||
                                        item.length !== 2 ||
                                        typeof item[0] !== "string" ||
                                        !/^[a-z]{3}$/.test(item[0]) ||
                                        !Number.isFinite(item[1]),
                                ),
                        )
                    )
                        throw new EngineError("response", "Invalid ranking batch");
                },
            );
            if (!result) break;
            const active = loadedEngine();
            if (active) trained.add(active);
            ranked.push(...result);
        }
        if (ranked.length === samples.length) return ranked;
    }
    return samples.map(({ text, minimum }) => francAll(text, { minLength: minimum }));
}
