import { basename } from "node:path";
import { parseDocument, stringify } from "yaml";
import type { Engine, Measurement, Report } from "./report.js";

export interface Benchmark {
    feature: string;
    status: "Active" | "Retired";
    engine?: Engine;
    measured_at?: string;
}

export interface ClassRecord {
    file: string;
    source: string;
    data: Benchmark;
}

export function selectClasses(classes: Map<string, ClassRecord>, requested?: string[]) {
    const active = new Set<string>();
    const retired: string[] = [];
    for (const [id, record] of classes) {
        if (record.data.status === "Retired") retired.push(id);
        else active.add(id);
    }
    for (const id of requested ?? []) {
        if (!classes.has(id)) throw new Error(`Unknown benchmark class: ${id}`);
        if (!active.has(id)) throw new Error(`Retired benchmark class: ${id}`);
    }
    return { selected: requested ? new Set(requested) : active, retired };
}

function edit(record: ClassRecord) {
    if (record.data.status !== "Active") throw new Error(`Retired class: ${record.file}`);
    const document = parseDocument(record.source);
    const error = document.errors[0] ?? document.warnings[0];
    if (error) throw error;
    return document;
}

export function retire(
    classes: Map<string, ClassRecord>,
    target: { feature: string } | { id: string },
    reason: string,
    date: string,
) {
    if (!reason.trim()) throw new Error("Retirement requires --reason");
    const changes = new Map<string, string>();
    for (const [id, record] of classes) {
        if ("id" in target ? target.id !== id : target.feature !== record.data.feature) continue;
        if (record.data.status === "Retired") continue;
        const document = edit(record);
        document.set("status", "Retired");
        document.set("retired_at", date);
        document.set("retirement_reason", reason.trim());
        changes.set(record.file, document.toString());
    }
    if (!changes.size) throw new Error("No active classes match this retirement");
    return changes;
}

export function speedData(file: string, report: Report, result: Measurement) {
    return {
        class_id: basename(file, ".performance"),
        class: file,
        label: report.label,
        engine: result.engine,
        implementation: result.implementation,
        median_ms: result.median_ms,
        max_ms: result.max_ms,
        bytes: result.bytes,
        measured_at: report.measured_at,
        run: report.run,
    };
}

export const measuredFields = ["engine", "median_ms", "max_ms", "bytes", "measured_at"] as const;

/** A class links to its most recent speed and mirrors the columns used to rank active classes. */
export function measure(
    record: ClassRecord,
    speedFolder: string,
    report: Report,
    result: Measurement,
) {
    const document = edit(record);
    if (
        record.data.measured_at &&
        Date.parse(report.measured_at) <= Date.parse(record.data.measured_at)
    )
        throw new Error(`Expected a newer observation for ${record.file}`);
    const speed = speedData(record.file, report, result);
    const stamp = report.measured_at.replace(/\D/g, "");
    const file = `${speedFolder}/${speed.class_id}-${stamp.slice(0, 8)}-${stamp.slice(8)}.speed`;
    for (const key of measuredFields) {
        const value = speed[key];
        if (value === undefined) document.delete(key);
        else document.set(key, value);
    }
    document.set("latest_speed", file);
    return { file, speed: stringify(speed), source: document.toString() };
}
