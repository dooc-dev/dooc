import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { exportEntries } from "../../engine/src/compiler/export.js";
import { manifestFile, projectRoot, readManifest } from "../../engine/src/compiler/manifest.js";
import {
    storedDocumentVersions,
    storedVersionRoot,
} from "../../engine/src/compiler/stored-versions.js";
import { textfilePath } from "../../engine/src/compiler/textfile.js";
import { versionInput } from "../../engine/src/compiler/version-input.js";
import {
    advanceVersion,
    type DocumentRevision,
    parseVersionConfig,
    parseVersionSelection,
    selectVersions,
    type VersionState,
    workingVersionList,
} from "../../engine/src/core/document-version.js";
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
    let cachedHead = "";
    let pending: Promise<DocumentRevision[]> | undefined;
    const snapshots = new Map<string, Promise<string>>();
    const revisionVersions = new Map<string, string>();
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
    const load = async (head: string): Promise<DocumentRevision[]> => {
        revisionVersions.clear();
        if ((await git(root, ["rev-parse", "--is-shallow-repository"])).trim() === "true")
            throw new Error("Fetch complete Git history to resolve document versions");
        const revisions = (
            await git(root, ["rev-list", "--first-parent", "--reverse", head, "--", "."])
        )
            .trim()
            .split("\n")
            .filter(Boolean);
        const rows = new Map<string, DocumentRevision>();
        let state: VersionState | undefined;
        for (const revision of revisions) {
            const scratch = join(folder(), `scan-${revision}`);
            const present = await git(root, ["cat-file", "-e", `${revision}:./${name}`]).then(
                () => true,
                () => false,
            );
            if (!present) {
                state = undefined;
                continue;
            }
            try {
                const snapshot = await gitDocumentSnapshot(root, name, revision, scratch);
                await prepareSources?.(snapshot);
                const manifest = readManifest(snapshot);
                if (manifest.errors.length) throw new Error(manifest.errors.join("\n"));
                const config = manifest.version ?? parseVersionConfig({});
                if (config.minor === "hash" || config.patch === "hash") {
                    state = undefined;
                    continue;
                }
                state = advanceVersion(
                    versionInput(snapshot, config, exportEntries(snapshot, name), name),
                    state,
                );
                revisionVersions.set(revision, state.version);
                rows.set(state.version, { version: state.version, revision, current: false });
            } catch (error) {
                throw new Error(
                    `Cannot version ${revision.slice(0, 12)}: ${error instanceof Error ? error.message : error}`,
                );
            } finally {
                rmSync(scratch, { recursive: true, force: true });
            }
        }
        if (state)
            rows.set(state.version, { version: state.version, revision: head, current: true });
        return selectVersions([...rows.values()], parseVersionSelection("*"));
    };
    const list = async (): Promise<DocumentRevision[]> => {
        const manifest = readManifest(root, name);
        if (manifest.errors.length && !gitHeadFile(root))
            throw new Error(manifest.errors.join("\n"));
        if (manifest.version && [manifest.version.minor, manifest.version.patch].includes("hash"))
            return selectVersions(storedDocumentVersions(root, name), parseVersionSelection("*"));
        if (!gitHeadFile(root)) {
            if (
                manifest.version &&
                [manifest.version.minor, manifest.version.patch].includes("git")
            )
                throw new Error("Git versioning requires a Git workspace");
            if (
                manifest.version &&
                typeof manifest.version.minor === "number" &&
                typeof manifest.version.patch === "number"
            )
                return storedDocumentVersions(root, name).length
                    ? selectVersions(storedDocumentVersions(root, name), parseVersionSelection("*"))
                    : [
                          {
                              version: [
                                  manifest.version.major,
                                  manifest.version.minor,
                                  manifest.version.patch,
                              ].join("."),
                              revision: "current",
                              current: true,
                          },
                      ];
            return [];
        }
        const head = (await git(root, ["rev-parse", "--verify", "HEAD"]).catch(() => "")).trim();
        return history(head);
    };
    const history = (head: string): Promise<DocumentRevision[]> => {
        if (!head) return Promise.resolve([]);
        if (cachedHead !== head || !pending) {
            cachedHead = head;
            pending = load(head).catch((error) => {
                pending = undefined;
                throw error;
            });
        }
        return pending;
    };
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
            return workingVersionList(await history(base));
        },
        openCommit,
        async versionAt(revision: string): Promise<string | undefined> {
            const rows = await list();
            const exact =
                revisionVersions.get(revision) ??
                rows.find((row) => row.revision === revision)?.version;
            if (exact || !/^[a-f\d]{40}(?:[a-f\d]{24})?$/.test(revision)) return exact;
            const changed = (
                await git(root, ["rev-list", "--first-parent", "-1", revision, "--", "."]).catch(
                    () => "",
                )
            ).trim();
            return revisionVersions.get(changed);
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
