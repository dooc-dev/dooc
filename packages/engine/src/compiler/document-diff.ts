import { type StructuredPatchHunk, structuredPatch } from "diff";
import { fileExtension } from "../core/files.js";
import { FORMAT_TRAITS } from "../core/format-collections.js";
import { createHash } from "./host.js";

export const diffHash = (value: string | Buffer): string =>
    createHash("sha256").update(value).digest("hex");

export interface DiffFile {
    data: Buffer;
    hash: string;
    mode: string;
    link?: string;
}

export interface DiffSnapshot {
    files: Map<string, DiffFile>;
    contentHash: string;
}

export interface DiffEndpoint {
    selector: string;
    revision: string;
    version?: string;
}

const text = (file: DiffFile | undefined, path: string): string | null => {
    if (!file) return "";
    const ext = fileExtension(path);
    if (
        file.data.includes(0) ||
        (FORMAT_TRAITS.media?.includes(ext) && ext !== "svg" && ext !== "dxf") ||
        ["bin", "zip", "woff", "woff2", "ttf", "otf"].includes(ext)
    )
        return null;
    try {
        return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(file.data);
    } catch {
        return null;
    }
};

/** Only a unique identical-content pair can be reported as a rename. */
const unmatched = (one: DiffSnapshot, other: DiffSnapshot) => {
    const paths = new Map<string, string | null>();
    for (const [path, file] of one.files)
        if (!other.files.has(path)) paths.set(file.hash, paths.has(file.hash) ? null : path);
    return paths;
};

export const compareDocuments = (
    manifest: string,
    from: DiffEndpoint,
    before: DiffSnapshot,
    to: DiffEndpoint,
    after: DiffSnapshot,
) => {
    const removed = unmatched(before, after);
    const added = unmatched(after, before);
    const paths = [...new Set([...before.files.keys(), ...after.files.keys()])].sort();
    const changes = [];
    for (const path of paths) {
        const old = before.files.get(path);
        const current = after.files.get(path);
        if (
            old &&
            current &&
            old.hash === current.hash &&
            old.mode === current.mode &&
            old.link === current.link
        )
            continue;
        if (!old && current && added.get(current.hash) === path && removed.get(current.hash))
            continue;
        const rename =
            old && !current && removed.get(old.hash) === path ? added.get(old.hash) : undefined;
        const next = rename ? after.files.get(rename) : current;
        const fromPath = old ? path : null;
        const toPath = rename || (next ? path : null);
        const kind = rename ? "renamed" : !old ? "added" : !next ? "deleted" : "modified";
        const left = text(old, path);
        const right = text(next, toPath ?? path);
        const binary = left === null || right === null;
        let hunks: StructuredPatchHunk[] = [];
        if (!binary && old?.hash !== next?.hash) {
            const patch = structuredPatch(
                fromPath ?? "/dev/null",
                toPath ?? "/dev/null",
                left,
                right,
                undefined,
                undefined,
                { context: 3, timeout: 3000 },
            );
            if (!patch) throw new Error(`Text comparison timed out: ${path}`);
            hunks = patch.hunks;
        }
        changes.push({
            kind,
            fromPath,
            toPath,
            binary,
            hunks,
            beforeHash: old?.hash ?? null,
            afterHash: next?.hash ?? null,
            beforeBytes: old?.data.length ?? 0,
            afterBytes: next?.data.length ?? 0,
            beforeMode: old?.mode ?? null,
            afterMode: next?.mode ?? null,
            beforeLink: old?.link,
            afterLink: next?.link,
        });
    }
    return {
        schemaVersion: 1,
        comparisonId: diffHash(
            JSON.stringify([
                1,
                manifest,
                from.revision,
                before.contentHash,
                to.revision,
                after.contentHash,
            ]),
        ),
        coverage: "changes",
        scope: { manifest },
        from: { ...from, contentHash: before.contentHash },
        to: { ...to, contentHash: after.contentHash },
        changes,
    };
};

export type DocumentDiff = ReturnType<typeof compareDocuments>;
