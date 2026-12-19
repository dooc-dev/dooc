import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { exportEntries } from "../../engine/src/compiler/export.js";
import { manifestFile, projectRoot, readManifest } from "../../engine/src/compiler/manifest.js";
import { storedVersionRoot } from "../../engine/src/compiler/stored-versions.js";
import { textfilePath } from "../../engine/src/compiler/textfile.js";
import {
    createVersionHistory,
    historicalVersionInput,
    localVersions,
    type VersionCatalog,
} from "../../engine/src/compiler/version-history.js";
import { workingVersionList } from "../../engine/src/core/document-version.js";
import { git, nativeDefaultBranch } from "./git.js";
import { gitDocumentSnapshot } from "./git-document-snapshot.js";
import { prepareDocumentSources } from "./remote-manifests.js";
import { gitHeadFile } from "./workspace.js";

/** Historical sources live in disposable folders; viewing never changes a checkout. */
export const createDocumentVersions = (
    root: string,
    name = manifestFile(root),
    prepareSources: typeof prepareDocumentSources | null = prepareDocumentSources,
) => {
    let temporary: string | undefined;
    const snapshots = new Map<string, Promise<string>>();
    const folder = () => (temporary ??= mkdtempSync(join(tmpdir(), "dooc-versions-")));
    const openCommit = (revision: string): Promise<string> => {
        let snapshot = snapshots.get(revision);
        if (!snapshot) {
            const destination = mkdtempSync(join(folder(), "commit-"));
            snapshot = gitDocumentSnapshot(root, name, revision, destination).catch((error) => {
                snapshots.delete(revision);
                rmSync(destination, { recursive: true, force: true });
                throw error;
            });
            snapshots.set(revision, snapshot);
        }
        return snapshot;
    };
    const revisionsFor = async (head: string) => {
        if ((await git(root, ["rev-parse", "--is-shallow-repository"])).trim() === "true")
            throw new Error("Fetch complete Git history to resolve document versions");
        return (await git(root, ["rev-list", "--first-parent", "--reverse", head, "--", "."]))
            .trim()
            .split("\n")
            .filter(Boolean);
    };
    const history = createVersionHistory(revisionsFor, async (revision) => {
        // An empty listing resets numbering. A Git failure must remain retryable.
        if (!(await git(root, ["ls-tree", "-z", revision, "--", name]))) return;
        const scratch = join(folder(), `scan-${revision}`);
        try {
            const snapshot = await gitDocumentSnapshot(root, name, revision, scratch);
            await prepareSources?.(snapshot);
            return historicalVersionInput(snapshot, name);
        } catch (error) {
            throw new Error(
                `Cannot version ${revision.slice(0, 12)}: ${error instanceof Error ? error.message : error}`,
            );
        } finally {
            rmSync(scratch, { recursive: true, force: true });
        }
    });
    const catalog = async (): Promise<VersionCatalog> => {
        const local = localVersions(root, name, !!gitHeadFile(root));
        if (local) return local;
        const head = (await git(root, ["rev-parse", "--verify", "HEAD"]).catch(() => "")).trim();
        return history(head);
    };
    const list = async () => (await catalog()).rows;
    return {
        enabled: () => !!gitHeadFile(root) || !!readManifest(root, name).version,
        list,
        async workingVersion() {
            if (!gitHeadFile(root)) return;
            const branch = (
                await git(root, ["symbolic-ref", "-q", "--short", "HEAD"]).catch(() => "")
            ).trim();
            if (!branch) return;
            const branches = (
                await git(root, ["for-each-ref", "--format=%(refname:strip=2)", "refs/heads/"])
            )
                .trim()
                .split("\n");
            const primary = await nativeDefaultBranch(root, branches);
            if (!primary || branch === primary) return;
            const ref = branches.includes(primary)
                ? `refs/heads/${primary}`
                : `refs/remotes/origin/${primary}`;
            const base = (
                await git(root, ["merge-base", "--all", "HEAD", ref]).catch(() => "")
            ).trim();
            if (!base || base.includes("\n")) return workingVersionList([]);
            return workingVersionList((await history(base)).rows);
        },
        openCommit,
        async versionAt(revision: string): Promise<string | undefined> {
            const { rows, byRevision } = await catalog();
            const exact =
                byRevision?.get(revision) ?? rows.find((row) => row.revision === revision)?.version;
            if (exact || !byRevision || !/^[a-f\d]{40}(?:[a-f\d]{24})?$/.test(revision))
                return exact;
            const changed = (
                await git(root, ["rev-list", "--first-parent", "-1", revision, "--", "."]).catch(
                    () => "",
                )
            ).trim();
            return byRevision.get(changed);
        },
        async open(revision: string): Promise<string> {
            if (!(await list()).some((row) => row.revision === revision))
                throw new Error("Document version is not available");
            if (revision === "current") {
                const destination = join(folder(), "current");
                mkdirSync(destination, { recursive: true });
                for (const entry of exportEntries(root, name)) {
                    const target = textfilePath(destination, entry.name);
                    mkdirSync(dirname(target), { recursive: true });
                    writeFileSync(target, entry.data);
                }
                return projectRoot(join(destination, name));
            }
            if (revision.startsWith("hash-")) return storedVersionRoot(root, revision, name);
            return openCommit(revision);
        },
        close() {
            if (temporary && existsSync(temporary))
                rmSync(temporary, { recursive: true, force: true });
        },
    };
};
