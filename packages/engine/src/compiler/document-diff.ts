import type { StructuredPatchHunk } from "diff";
import { compute, engineEnabled } from "../core/compute.js";
import type { ParsedManifest } from "../core/content-metadata.js";
import { fileExtension } from "../core/files.js";
import { FORMAT_TRAITS } from "../core/format-collections.js";
import { type DocumentEdit, documentEdits } from "./document-diff-edits.js";
import { exportEntries, type FileUse } from "./export.js";
import {
    createHash,
    isAbsolute,
    join,
    lstatSync,
    readlinkSync,
    realpathSync,
    relative,
    sep,
} from "./host.js";
import { linePatches } from "./line-patches.js";
import { manifestFile, readManifest } from "./manifest.js";

export const diffHash = (value: string | Buffer): string =>
    createHash("sha256").update(value).digest("hex");

export interface DiffFile {
    data: Buffer;
    hash: string;
    mode: string;
    link?: string;
}

export interface DiffSnapshot {
    manifest: ParsedManifest;
    files: Map<string, DiffFile>;
    uses?: FileUse[];
    contentHash: string;
}

export interface DiffEndpoint {
    selector: string;
    revision: string;
    version?: string;
}

export const diffFileText = (file: DiffFile | undefined, path: string): string | null => {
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

type ChangePair = [from: string | null, to: string | null];

const changePairs = (before: DiffSnapshot, after: DiffSnapshot): ChangePair[] => {
    if (engineEnabled("changes")) {
        const metadata = (snapshot: DiffSnapshot) =>
            Array.from(snapshot.files, ([path, { hash, mode, link }]) => ({
                path,
                hash,
                mode,
                link,
            }));
        const pairs = compute<ChangePair[]>("changes", {
            before: metadata(before),
            after: metadata(after),
        });
        if (pairs) return pairs;
    }
    const removed = unmatched(before, after);
    const added = unmatched(after, before);
    const paths = [...new Set([...before.files.keys(), ...after.files.keys()])].sort();
    const pairs: ChangePair[] = [];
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
        pairs.push([old ? path : null, rename || (current ? path : null)]);
    }
    return pairs;
};

export const compareDocuments = (
    manifest: string,
    from: DiffEndpoint,
    before: DiffSnapshot,
    to: DiffEndpoint,
    after: DiffSnapshot,
) => {
    const changes = [];
    const patches = linePatches();
    for (const [fromPath, toPath] of changePairs(before, after)) {
        const path = (fromPath ?? toPath) as string;
        const old = fromPath === null ? undefined : before.files.get(fromPath);
        const next = toPath === null ? undefined : after.files.get(toPath);
        const kind = !old
            ? "added"
            : !next
              ? "deleted"
              : fromPath === toPath
                ? "modified"
                : "renamed";
        const left = diffFileText(old, path);
        const right = diffFileText(next, toPath ?? path);
        const binary = left === null || right === null;
        const change = {
            kind,
            fromPath,
            toPath,
            binary,
            hunks: [] as StructuredPatchHunk[],
            edits: [] as DocumentEdit[],
            beforeHash: old?.hash ?? null,
            afterHash: next?.hash ?? null,
            beforeBytes: old?.data.length ?? 0,
            afterBytes: next?.data.length ?? 0,
            beforeMode: old?.mode ?? null,
            afterMode: next?.mode ?? null,
            beforeLink: old?.link,
            afterLink: next?.link,
        };
        changes.push(change);
        if (!binary && old?.hash !== next?.hash) {
            patches.add(fromPath, toPath, left, right, (hunks) => {
                change.hunks = hunks;
                change.edits = documentEdits(left, right, hunks);
            });
        }
    }
    patches.flush();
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

const capture = (root: string): DiffSnapshot => {
    const files = new Map<string, DiffFile>();
    const identity = [];
    let bytes = 0;
    const name = manifestFile(root);
    const manifest = readManifest(root, name);
    const uses: FileUse[] = [];
    const entries = exportEntries(root, name, manifest, undefined, (use) => uses.push(use));
    for (const { name, data } of entries.sort((a, b) =>
        a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
    )) {
        bytes += data.length;
        if (bytes > 256 * 1024 * 1024)
            throw new Error("Document comparison exceeds 256 MiB per snapshot");
        const path = join(root, name);
        const stat = lstatSync(path);
        const mode = stat.isSymbolicLink() ? "120000" : stat.mode & 0o100 ? "100755" : "100644";
        let link = stat.isSymbolicLink() ? readlinkSync(path) : undefined;
        if (link && isAbsolute(link))
            link = `<project>/${relative(realpathSync(root), link).split(sep).join("/")}`;
        const hash = diffHash(data);
        files.set(name, { data, hash, mode, link });
        identity.push([name, hash, mode, link]);
    }
    return { files, uses, manifest, contentHash: diffHash(JSON.stringify(identity)) };
};

export const readDocumentComparison = async (
    root: string,
    from: DiffEndpoint,
    to: DiffEndpoint,
    openRevision: (revision: string) => Promise<string>,
) => {
    const read = async ({ revision }: DiffEndpoint) => {
        if (revision === "current") {
            const snapshot = capture(root);
            if (capture(root).contentHash !== snapshot.contentHash)
                throw new Error("Working files changed during capture. Run dooc diff again.");
            return snapshot;
        }
        return capture(await openRevision(revision));
    };
    const before = await read(from);
    const after = from.revision === to.revision ? before : await read(to);
    return { report: compareDocuments(manifestFile(root), from, before, to, after), before, after };
};
