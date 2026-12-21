import { francAll } from "franc";
import { data } from "franc/data.js";
import { expressions } from "franc/expressions.js";
import { type Adapter, compute, engineEnabled, loadedEngine } from "../core/compute.js";

export interface Sample {
    text: string;
    minimum: number;
}

const scripts = Object.entries(expressions);
let trained: Adapter | undefined;

// Keep script detection and Unicode casing on the same JS version as franc.
// Its trigram window, punctuation removal and length use UTF-16 code units.
function prepare({ text, minimum }: Sample) {
    const value = text.slice(0, 2048);
    let top = 0;
    let script = "und";
    if (value.length >= minimum) {
        for (const [name, pattern] of scripts) {
            const count = value.match(pattern)?.length ?? 0;
            if (count > top) {
                top = count;
                script = name;
            }
        }
    }
    return {
        script,
        length: value.length,
        text: value
            .replace(/[!-@\s]+/g, " ")
            .trim()
            .toLowerCase()
            .replace(/[\uD800-\uDFFF]/gu, "�"),
    };
}

/** Without a filter, return the full ranking for differential checks. */
export function rankProse(samples: Sample[], keep?: string[]): [string, number][][] {
    if (engineEnabled("language") && samples.length) {
        const ranked: [string, number][][] = [];
        for (let start = 0; start < samples.length; start += 256) {
            const models =
                trained && trained === loadedEngine()
                    ? undefined
                    : Object.fromEntries(
                          Object.entries(data).map(([script, languages]) => [
                              script,
                              Object.entries(languages),
                          ]),
                      );
            const result = compute<[string, number][][]>("language", {
                models,
                keep,
                samples: samples.slice(start, start + 256).map(prepare),
            });
            if (!result) break;
            trained = loadedEngine();
            ranked.push(...result);
        }
        if (ranked.length === samples.length) return ranked;
    }
    return samples.map(({ text, minimum }) => francAll(text, { minLength: minimum }));
}
