import type { StructuredPatchHunk } from "diff";
import { compute } from "../core/compute.js";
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

const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
const binaryExtensions = new Set([
    ...(FORMAT_TRAITS.media ?? []).filter((ext) => ext !== "svg" && ext !== "dxf"),
    "bin",
    "zip",
    "woff",
    "woff2",
    "ttf",
    "otf",
]);
const binaryPath = (path: string) => binaryExtensions.has(fileExtension(path));

export const diffFileText = (file: DiffFile | undefined, path: string): string | null => {
    if (!file) return "";
    if (file.data.includes(0) || binaryPath(path)) return null;
    try {
        return decoder.decode(file.data);
    } catch {
        return null;
    }
};

type ChangePair = [from: string | null, to: string | null];

const changePairs = (before: DiffSnapshot, after: DiffSnapshot): ChangePair[] => {
    // Only equality matters for hashes, modes and symlink targets. Keep their
    // strings local and send each path at most once.
    const values = new Map<string, number>();
    function intern(value: string) {
        const found = values.get(value);
        if (found !== undefined) return found;
        const id = values.size + 1;
        values.set(value, id);
        return id;
    }
    const fields = (file?: DiffFile) =>
        file
            ? [
                  intern(file.hash),
                  intern(file.mode),
                  file.link === undefined ? 0 : intern(file.link),
              ]
            : null;
    const files = [];
    for (const [path, file] of before.files) {
        const next = after.files.get(path);
        // Immutable snapshots can share file objects. Separate objects always
        // go to Rust, including mode-only changes and equal content hashes.
        if (file !== next) files.push([path, fields(file), fields(next)]);
    }
    for (const [path, file] of after.files)
        if (!before.files.has(path)) files.push([path, null, fields(file)]);
    return compute<ChangePair[]>("changes", { files });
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
        // A rename or mode change reuses the same bytes but the extension may
        // have changed. Never decode identical content twice.
        const right =
            old && next && old.hash === next.hash
                ? binaryPath(toPath ?? path)
                    ? null
                    : left
                : diffFileText(next, toPath ?? path);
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
