import {
    advanceVersion,
    type DocumentRevision,
    parseVersionConfig,
    parseVersionSelection,
    selectVersions,
    type VersionConfig,
    type VersionInput,
    type VersionSelection,
    type VersionState,
} from "../core/document-version.js";
import { exportEntries } from "./export.js";
import { readManifest } from "./manifest.js";
import { storedDocumentVersions } from "./stored-versions.js";
import { versionInput } from "./version-input.js";

export interface VersionCatalog {
    rows: DocumentRevision[];
    byRevision?: ReadonlyMap<string, string>;
    /** The complete Git history contains no document version yet. */
    gitDraft?: boolean;
}

export const usesHashVersion = (config?: VersionConfig) =>
    config?.minor === "hash" || config?.patch === "hash";

/** Only the default local preview can read a Git draft. A filter must match a real version. */
export const resolveVersionSelection = async (
    source: { catalog(): Promise<VersionCatalog>; enabled(): boolean },
    selection: VersionSelection,
    publication?: string,
    previewGitDraft = false,
) => {
    const { rows: all, gitDraft } = await source.catalog();
    const rows = selectVersions(all, selection);
    if (publication !== undefined && !rows.length) {
        const preview = previewGitDraft && gitDraft && publication === "latest";
        if (!all.length && !preview && source.enabled())
            throw new Error(
                "No published document versions. Commit Git sources or build a source snapshot first.",
            );
        if (all.length || publication !== "latest")
            throw new Error("No document versions match the publication selection");
    }
    return { rows, gitDraft };
};

/** Return undefined when the catalog must be read from committed Git sources. */
export const localVersions = (
    root: string,
    name: string,
    inGit: boolean,
): VersionCatalog | undefined => {
    const { errors, version } = readManifest(root, name);
    if (errors.length && !inGit) throw new Error(errors.join("\n"));
    if (usesHashVersion(version))
        return {
            rows: selectVersions(storedDocumentVersions(root, name), parseVersionSelection("*")),
        };
    if (inGit) return;
    if (!version) return { rows: [] };
    if ([version.minor, version.patch].includes("git"))
        throw new Error("Git versioning requires a Git workspace");
    const stored = storedDocumentVersions(root, name);
    if (stored.length) return { rows: selectVersions(stored, parseVersionSelection("*")) };
    return {
        rows: [
            {
                version: `${version.major}.${version.minor}.${version.patch}`,
                revision: "current",
                current: true,
            },
        ],
    };
};

export const historicalVersionInput = (
    snapshot: string,
    name: string,
): VersionInput | undefined => {
    const manifest = readManifest(snapshot, name);
    if (manifest.errors.length) throw new Error(manifest.errors.join("\n"));
    const config = manifest.version ?? parseVersionConfig({});
    if (usesHashVersion(config)) return;
    return versionInput(snapshot, config, exportEntries(snapshot, name), name);
};

type Inputs = Map<string, Promise<VersionInput | undefined>>;

export const createVersionHistory = (
    revisions: (head: string) => Promise<string[]>,
    readInput: (revision: string) => Promise<VersionInput | undefined>,
) => {
    // A working branch can request its merge base and HEAD at the same time.
    // Share extraction even while pending. Numbering and lookups belong to each chain.
    const scans = new Map<
        string,
        { inputs: Inputs; result: Promise<VersionCatalog>; complete: boolean }
    >();
    const inputFor = (revision: string) => {
        for (const scan of scans.values()) {
            const input = scan.inputs.get(revision);
            if (input) return input;
        }
        return readInput(revision);
    };
    const load = async (head: string, inputs: Inputs): Promise<VersionCatalog> => {
        const rows = new Map<string, DocumentRevision>();
        const byRevision = new Map<string, string>();
        let state: VersionState | undefined;
        for (const revision of await revisions(head)) {
            const task = inputFor(revision);
            inputs.set(revision, task);
            const input = await task;
            if (!input) {
                state = undefined;
                continue;
            }
            state = advanceVersion(input, state);
            byRevision.set(revision, state.version);
            rows.set(state.version, { version: state.version, revision, current: false });
        }
        if (state)
            rows.set(state.version, { version: state.version, revision: head, current: true });
        return {
            rows: selectVersions([...rows.values()], parseVersionSelection("*")),
            byRevision,
            gitDraft: rows.size === 0,
        };
    };
    return async (head: string): Promise<VersionCatalog> => {
        if (!head) return { rows: [], gitDraft: true };
        const cached = scans.get(head);
        if (cached) return cached.result;
        const inputs: Inputs = new Map();
        const scan = { inputs, result: load(head, inputs), complete: false };
        scans.set(head, scan);
        try {
            const catalog = await scan.result;
            scan.complete = true;
            // Retain two recent histories, without evicting any active readers.
            if (scans.size > 2) {
                for (const [key, previous] of scans) {
                    if (previous.complete && key !== head) {
                        scans.delete(key);
                        break;
                    }
                }
            }
            return catalog;
        } catch (error) {
            scans.delete(head);
            throw error;
        }
    };
};
