import { lstatSync, readlinkSync, realpathSync } from "node:fs";
import { isAbsolute, join, relative, sep } from "node:path";
import {
    compareDocuments,
    type DiffEndpoint,
    type DiffFile,
    type DiffSnapshot,
    diffHash,
} from "../../engine/src/compiler/document-diff.js";
import { exportEntries } from "../../engine/src/compiler/export.js";
import { withIgnoredFilesCache } from "../../engine/src/compiler/ignored-files.js";
import { manifestFile } from "../../engine/src/compiler/manifest.js";
import {
    storedDocumentVersions,
    storedVersionRoot,
} from "../../engine/src/compiler/stored-versions.js";
import {
    type DocumentRevision,
    parseDocumentVersion,
    parseVersionSelection,
    selectVersions,
} from "../../engine/src/core/document-version.js";
import { createDocumentVersions } from "./document-versions.js";
import { git } from "./git.js";
import { gitHeadFile } from "./workspace.js";

const capture = (root: string): DiffSnapshot => {
    const files = new Map<string, DiffFile>();
    const identity = [];
    let bytes = 0;
    const entries = withIgnoredFilesCache(() => exportEntries(root));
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
    return { files, contentHash: diffHash(JSON.stringify(identity)) };
};

export const documentComparison = async (root: string, operands: string[]) => {
    const manifest = manifestFile(root);
    const inGit = !!gitHeadFile(root);
    // Historical comparisons may use captured remote sources, never a fresh copy of a moving branch.
    const catalog = createDocumentVersions(root, manifest, null);
    let rows: Promise<DocumentRevision[]> | undefined;
    const versions = () =>
        (rows ??= inGit
            ? catalog.list().then((items) => items.filter((item) => item.revision !== "current"))
            : Promise.resolve(
                  selectVersions(
                      storedDocumentVersions(root, manifest),
                      parseVersionSelection("*"),
                  ),
              ));
    const commit = async (ref: string): Promise<string> => {
        if (!inGit) throw new Error("A git: selector requires a Git workspace");
        if (!ref || ref.startsWith("-") || /[\s:{}\\?*[\]]|\.\./.test(ref))
            throw new Error(`Invalid Git revision: ${ref}`);
        try {
            return (
                await git(root, ["rev-parse", "--verify", "--end-of-options", `${ref}^{commit}`])
            ).trim();
        } catch {
            throw new Error(
                `Git commit unavailable: ${ref}. Check the ref and fetch missing history.`,
            );
        }
    };
    const endpoint = async (selector: string, previous = false): Promise<DiffEndpoint> => {
        if (selector === "current") return { selector, revision: "current" };
        if (selector.startsWith("git:"))
            return { selector, revision: await commit(selector.slice(4)) };
        const latest = /^latest(?:~(\d+))?$/.exec(selector);
        if (!latest) {
            try {
                parseDocumentVersion(selector);
            } catch {
                throw new Error(
                    `Unknown selector '${selector}'. Use current, latest, latest~N, X.Y.Z or git:<ref>.`,
                );
            }
        }
        const items = await versions();
        const i = latest
            ? Number(latest[1] ?? 0)
            : items.findIndex((item) => item.version === selector);
        if (!items[i]) throw new Error(`Document version unavailable: ${selector}`);
        const row = items[i + Number(previous)];
        if (!row) throw new Error(`No preceding document version available for ${selector}`);
        return {
            selector: previous ? row.version : selector,
            version: row.version,
            revision: row.revision,
        };
    };
    try {
        const [first, second] = operands;
        let from: DiffEndpoint;
        let to: DiffEndpoint;
        if (first !== undefined && second !== undefined) {
            from = await endpoint(first);
            to = second === first ? from : await endpoint(second);
        } else if (first === undefined || first === "current") {
            if (!inGit && !(await versions()).length)
                throw new Error(
                    "Comparison requires a committed Git HEAD or a retained document baseline",
                );
            from = await endpoint(inGit ? "git:HEAD" : "latest");
            to = await endpoint("current");
        } else {
            to = await endpoint(first);
            if (first.startsWith("git:")) {
                from = {
                    selector: `${first}^1`,
                    revision: await commit(`${to.revision}^1`).catch(() => {
                        throw new Error(
                            `No first parent available for ${first}. Check for an initial commit or shallow history.`,
                        );
                    }),
                };
            } else from = await endpoint(first, true);
        }
        const read = async ({ revision }: DiffEndpoint) => {
            if (revision === "current") {
                const snapshot = capture(root);
                if (capture(root).contentHash !== snapshot.contentHash)
                    throw new Error("Working files changed during capture. Run dooc diff again.");
                return snapshot;
            }
            return capture(
                revision.startsWith("hash-")
                    ? storedVersionRoot(root, revision, manifest)
                    : await catalog.openCommit(revision),
            );
        };
        const before = await read(from);
        const after = from.revision === to.revision ? before : await read(to);
        return { report: compareDocuments(manifest, from, before, to, after), before, after };
    } finally {
        catalog.close();
    }
};
