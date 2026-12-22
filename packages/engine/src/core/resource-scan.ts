import { EngineError, validateIndices } from "./compute.js";

export type ResourceEvent =
    | { type: "code"; line: number; lang?: string | null; meta?: string | null; value: string }
    | { type: "reference"; line: number; url: string; preview: boolean; alt?: string | null };

export interface ResourceScan {
    events: ResourceEvent[];
    direct: number[];
    embeds: number[];
}

export function validateScan(scan: ResourceScan, source: string) {
    if (!scan || !Array.isArray(scan.events))
        throw new EngineError("response", "Invalid resource scan");
    const { events, direct, embeds } = scan;
    validateIndices(direct, events.length);
    validateIndices(embeds, events.length);
    for (const event of events) {
        if (
            !event ||
            !Number.isSafeInteger(event.line) ||
            event.line < 1 ||
            !(event.type === "code"
                ? typeof event.value === "string" && event.value.length < source.length
                : event.type === "reference" &&
                  typeof event.url === "string" &&
                  typeof event.preview === "boolean")
        )
            throw new EngineError("response", "Invalid resource event");
    }
    for (const i of embeds) {
        const event = events[i];
        if (event?.type !== "reference" || !event.preview)
            throw new EngineError("response", "Invalid preview reference");
    }
}
