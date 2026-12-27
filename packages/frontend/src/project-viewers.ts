import { manifestDirectory } from "../../engine/src/core/files.js";
import { type FormatViewer, formatViewerSource } from "../../engine/src/core/format-viewers.js";
import { PREVIEWERS } from "../../engine/src/core/previewers.js";
import { workspaceId } from "../../workspace/src/connection.js";
import { commitExtension, storedExtensions } from "./extensions-store.js";
import {
    type InlineChoice,
    readViewerModule,
    type ViewerChoice,
    viewerPreferences,
    viewerRegistry,
    viewersChanged,
    viewerTag,
} from "./file-viewer-registry.js";

interface Request extends FormatViewer {
    key: string;
    icon?: string;
    choice?: ViewerChoice;
}
interface Project {
    encoded: string;
    scope: string;
    manifest: string;
    requests: Request[];
}

// Replacing the workspace shell preserves the window's registered file elements.
const browser = globalThis as typeof globalThis & { __doocProjectViewers?: Map<string, Project> };
browser.__doocProjectViewers ??= new Map();
const projects = browser.__doocProjectViewers;
const revisionKey = "dooc:project-viewers";
export const projectViewers = (workspace: string) => projects.get(workspace);

// Only the browser's stored snapshot can supply external code. A document can request it by name.
const restore = async (workspace: string, project: Project) => {
    if (!project.requests.some(({ source }) => !source.startsWith("dooc:"))) return;
    const stored = await storedExtensions(project.scope).catch(() => undefined);
    if (!stored || projects.get(workspace) !== project) return;
    const snapshots = new Map(stored.map((item) => [item.file, item]));
    let changed = false;
    for (const request of project.requests) {
        if (request.source.startsWith("dooc:")) continue;
        const item = snapshots.get(request.key);
        if (request.choice?.release?.hash === item?.hash) continue;
        const main = item?.files[0]?.data;
        request.choice =
            item && main ? { name: request.source, release: { hash: item.hash, main } } : undefined;
        changed = true;
    }
    if (changed) viewersChanged();
};

export const watchProjectViewers = () => {
    const sync = () => {
        const workspace = workspaceId();
        const encoded = document.getElementById("nav-docs")?.dataset.formatViewers;
        const previous = projects.get(workspace);
        if (encoded === previous?.encoded) return;
        if (!encoded) {
            projects.delete(workspace);
            viewersChanged();
            return;
        }
        const data = JSON.parse(encoded) as {
            project: string;
            manifest: string;
            entries: FormatViewer[];
        };
        const scope = JSON.stringify([revisionKey, workspace, data.project, data.manifest]);
        const active = new Map(
            previous?.scope === scope
                ? previous.requests.map(({ key, choice }) => [key, choice])
                : [],
        );
        const project: Project = {
            encoded,
            scope,
            manifest: data.manifest,
            requests: data.entries
                .filter(({ source }) => formatViewerSource(source) === source)
                .map((entry) => {
                    const key = JSON.stringify([
                        entry.origin,
                        entry.ext,
                        entry.inline,
                        entry.source,
                    ]);
                    const choice = entry.source.startsWith("dooc:")
                        ? { name: entry.source.slice(5) }
                        : active.get(key);
                    return { ...entry, key, choice };
                }),
        };
        projects.set(workspace, project);
        viewersChanged();
        void restore(workspace, project);
    };
    const nav = document.getElementById("nav-groups");
    if (nav)
        new MutationObserver(sync).observe(nav, {
            attributes: true,
            attributeFilter: ["data-format-viewers"],
            childList: true,
            subtree: true,
        });
    document.addEventListener("dooc:workspace-changed", sync);
    document.addEventListener("dooc:workspace-closed", (event) => {
        projects.delete((event as CustomEvent<string>).detail);
    });
    window.addEventListener("storage", (event) => {
        if (event.key !== revisionKey) return;
        for (const [workspace, project] of projects) {
            const next = { ...project };
            projects.set(workspace, next);
            void restore(workspace, next);
        }
    });
    sync();
};

export const updateProjectViewer = async (
    workspace: string,
    request: Request,
    review?: (hash: string, code: string) => Promise<boolean>,
) => {
    const project = projects.get(workspace);
    const check = () => {
        if (workspaceId() !== workspace || !projects.get(workspace)?.requests.includes(request))
            throw new Error("Viewer request changed. Review the current declaration.");
    };
    if (!project || request.source.startsWith("dooc:")) return;
    check();
    const base = request.choice?.release?.hash ?? null;
    const release = review ? await readViewerModule(request.source, workspace) : undefined;
    if (release && review) {
        check();
        if (
            !(await review(
                release.hash,
                new TextDecoder("utf-8", { fatal: true }).decode(release.main),
            ))
        )
            return;
        check();
        await viewerTag(viewerRegistry(document), { name: request.source, release }, false);
        check();
    }
    await commitExtension(
        project.scope,
        request.key,
        base,
        release && {
            file: request.key,
            hash: release.hash,
            files: [{ name: "viewer.js", data: release.main }],
        },
    );
    request.choice = release && { name: request.source, release };
    viewersChanged();
    try {
        localStorage.setItem(revisionKey, crypto.randomUUID());
    } catch {}
};

/** The current document owns fences. Standalone file previews use the closest included folder. */
const requested = (host: Element, ext: string, inline: boolean) => {
    if (!projects.size) return [];
    const workspace =
        host.closest<HTMLElement>("[data-workspace]")?.dataset.workspace ?? workspaceId();
    const project = projects.get(workspace);
    if (!project) return [];
    const options = project.requests.filter((item) => item.ext === ext && item.inline === inline);
    const owner = host.closest<HTMLElement>("[data-origin]")?.dataset.origin;
    const file = host.closest<HTMLElement>("dooc-file-view")?.dataset.file ?? "";
    const origin =
        owner ??
        options
            .map((item) => item.origin)
            .filter(
                (origin) => manifestDirectory(origin) && file.startsWith(manifestDirectory(origin)),
            )
            .sort((a, b) => manifestDirectory(b).length - manifestDirectory(a).length)[0];
    const local = options.filter((item) => item.origin === origin);
    return local.length ? local : options.filter((item) => !item.origin);
};

export const projectViewer = (host: Element, ext: string) => requested(host, ext, false)[0]?.choice;

export const projectInlineViews = (host: Element, scope: string, ext: string): InlineChoice[] => {
    const choices = requested(host, ext, true);
    if (!choices.length) return [];
    const { disabled } = viewerPreferences(scope);
    const minimum = !!host.closest("[data-minimum]");
    return choices.flatMap(({ choice, name: label, icon }) => {
        if (!choice) return [];
        const { name, release } = choice;
        if (disabled.includes(name) || (!release && minimum && name !== "markdown")) return [];
        const parts = name.split("/");
        const inferred =
            PREVIEWERS.find((item) => item.id === name)?.label ??
            (parts.at(-1) === "viewer.js" ? parts.at(-2) : parts.at(-1)) ??
            name;
        return [{ ...choice, icon, label: label?.trim() || inferred.replace(/\.m?js$/, "") }];
    });
};
