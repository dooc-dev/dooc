import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import { ScriptTarget, transpileModule } from "typescript";
import { expect, it, vi } from "vitest";
import { applicationHref, clientPath, workspacePath } from "../../workspace/src/client-path.js";
import { readNavigationText } from "./nav-loading.js";

const source = readFileSync(new URL("./edit-client.ts", import.meta.url), "utf8");
const extract = (start: string, end: string): string => {
    const from = source.indexOf(start);
    const to = source.indexOf(end, from);
    expect(from).toBeGreaterThanOrEqual(0);
    expect(to).toBeGreaterThan(from);
    return source.slice(from, to);
};
// Exercise the actual controller with delayed responses without booting the entire editor DOM.
const run = (code: string, globals: Record<string, unknown>) => {
    const context = createContext({
        applicationHref,
        clientPath,
        workspacePage: (): URL => new URL(context.location.href),
        workspacePath,
        AbortController,
        URL,
        navigationController: undefined,
        resourceRevision: 0,
        pendingNavigationPath: undefined,
        resourceView: undefined,
        fileEditor: undefined,
        workspaceOptions: new Map(),
        projectFor: () => undefined,
        syncConflictPanels: vi.fn(),
        sidebarIssues: { update: vi.fn(), refresh: vi.fn() },
        hasManifestDraft: () => false,
        paneBusy: false,
        paneIdle: Promise.resolve(),
        boot: { path: "/a", defaultLang: "eng" },
        currentPath: "/a",
        currentUrl: (hash = "") => (context.resourceView?.path ?? context.currentPath) + hash,
        localeUrl: (path: string) => path,
        location: { pathname: "/a", search: "", hash: "", href: "http://localhost/a" },
        isResourcePath: () => false,
        focusNavTree: vi.fn(),
        startNavLoading: () => ({ update: vi.fn(), finish: vi.fn() }),
        readNavigationText,
        document: { getElementById: () => null },
        workspace: { setAttribute: vi.fn(), removeAttribute: vi.fn() },
        updateNavLocation: vi.fn(),
        ...globals,
    });
    runInContext(
        transpileModule(code, { compilerOptions: { target: ScriptTarget.ES2022 } }).outputText,
        context,
    );
    return context;
};
const deferred = <T>() => {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((done) => {
        resolve = done;
    });
    return { promise, resolve };
};

const saveController = (dirty: boolean, embedded = true) => {
    const context = run(
        `${extract("let saveTask:", "\nconst refresh = debounce")}\nglobalThis.save = save;`,
        {
            boot: { defaultLang: "eng", file: "home.md" },
            dirty,
            conflictPending: false,
            view: { state: { doc: {} } },
            autosaveEl: { checked: false },
            readFm: () => ({}),
            textfiles: {
                hasUnsavedChanges: () => embedded,
                previewFiles: () => (embedded ? { "part.md": "Draft" } : {}),
                snapshot: () => ({ dirty: true, error: "" }),
                flush: vi.fn(),
            },
            post: vi.fn().mockResolvedValue({ raw: "Saved page" }),
            render: vi.fn(),
            pageWorkspace: () => ({ request: async () => {} }),
            workspaceId: () => "default",
            $: () => ({ setAttribute() {}, removeAttribute() {} }),
            apply: vi.fn(),
            updateLanguageControls: vi.fn(),
            setSaveState: vi.fn(),
            setStatus: vi.fn(),
            t: (value: string) => value,
        },
    );
    context.setDirty = vi.fn((value: boolean) => {
        context.dirty = value;
    });
    return context;
};

it.each([
    false,
    true,
])("saves embedded edits explicitly and writes a dirty page only (%s)", async (dirty) => {
    const context = saveController(dirty);
    const flushed = deferred<void>();
    context.textfiles.flush.mockReturnValue(flushed.promise);
    const saving = context.save("manual");
    expect(context.textfiles.flush).toHaveBeenCalledWith(true);
    expect(context.post).not.toHaveBeenCalled();
    flushed.resolve();
    await saving;
    expect(context.post).toHaveBeenCalledTimes(dirty ? 1 : 0);
    expect(context.setDirty).toHaveBeenCalledWith(false);
});

it("leaves embedded drafts alone on implicit page saves", async () => {
    const context = saveController(true);
    await context.save();
    expect(context.textfiles.flush).not.toHaveBeenCalled();
    expect(context.post).toHaveBeenCalledOnce();
});

it("honors a manual file save requested while the page is autosaving", async () => {
    const context = saveController(true);
    const response = deferred<unknown>();
    context.post.mockReturnValue(response.promise);
    const automatic = context.save("automatic");
    const manual = context.save("manual");
    expect(context.textfiles.flush).not.toHaveBeenCalled();
    response.resolve({ raw: "Saved page" });
    await Promise.all([automatic, manual]);
    expect(context.textfiles.flush).toHaveBeenCalledWith(true);
    expect(context.post).toHaveBeenCalledOnce();
});

it.each([
    "manual",
    "implicit",
])("flushes later file edits when Save follows a pending %s page write", async (mode) => {
    const context = saveController(true);
    const response = deferred<unknown>();
    let edited = false;
    context.textfiles.hasUnsavedChanges = () => edited;
    context.textfiles.previewFiles = () => (edited ? { "part.md": "New edit" } : {});
    context.post.mockReturnValueOnce(response.promise);
    const first = context.save(mode);
    edited = true;
    const second = context.save("manual");
    expect(context.textfiles.flush).not.toHaveBeenCalled();
    response.resolve({ raw: "Saved page" });
    await Promise.all([first, second]);
    expect(context.textfiles.flush).toHaveBeenCalledWith(true);
    expect(context.post).toHaveBeenCalledOnce();
});

it.each([
    false,
    true,
])("respects a second file-only save while flushing a later file (canceled: %s)", async (canceled) => {
    const context = saveController(false);
    const lastFile = deferred<void>();
    const drafts: Record<string, string> = { "a.md": "A", "b.md": "B" };
    context.textfiles.previewFiles = () => drafts;
    context.textfiles.snapshot = (file: string) => ({
        dirty: file in drafts,
        error: canceled ? "Conflict unresolved" : "",
    });
    context.textfiles.flush.mockImplementationOnce(async () => {
        delete drafts["a.md"];
        await lastFile.promise;
        if (!canceled) delete drafts["b.md"];
    });
    const first = context.save("manual");
    if (!canceled) drafts["a.md"] = "Edited while saving B";
    const second = context.save("manual");
    lastFile.resolve();
    await Promise.all([first, second]);
    expect(context.textfiles.flush).toHaveBeenCalledTimes(canceled ? 1 : 2);
    expect(context.post).not.toHaveBeenCalled();
});

it("drops an already queued file save when the workspace changes", async () => {
    const context = saveController(false);
    const flushed = deferred<void>();
    const files = context.textfiles;
    files.flush.mockReturnValueOnce(flushed.promise);
    const first = context.save("manual");
    const second = context.save("manual");
    context.textfiles = { ...files, flush: vi.fn() };
    flushed.resolve();
    await Promise.all([first, second]);
    expect(files.flush).toHaveBeenCalledOnce();
    expect(context.textfiles.flush).not.toHaveBeenCalled();
});

it("keeps navigation waiting for a later manual page save and coalesces repeated clicks", async () => {
    const context = saveController(true, false);
    const first = deferred<unknown>();
    const second = deferred<unknown>();
    context.post.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const completed = vi.fn();
    const saving = context.save("manual").then(completed);
    context.view.state.doc = { version: 2 };
    void context.save("manual");
    void context.save("manual");
    // Drafts started after the second request remain unsaved in manual mode.
    context.textfiles.hasUnsavedChanges = () => true;
    context.textfiles.previewFiles = () => ({ "part.md": "Later inline edit" });
    first.resolve({ raw: "First" });
    await vi.waitFor(() => expect(context.post).toHaveBeenCalledTimes(2));
    expect(completed).not.toHaveBeenCalled();
    expect(context.baseRaw).toBe("First");
    second.resolve({ raw: "Second" });
    await saving;
    expect(context.post).toHaveBeenCalledTimes(2);
    expect(context.textfiles.flush).not.toHaveBeenCalled();
    expect(context.baseRaw).toBe("Second");
    expect(context.dirty).toBe(false);
});

it("does not treat duplicate clicks as consent to save future edits", async () => {
    const context = saveController(true, false);
    const response = deferred<unknown>();
    context.post.mockReturnValueOnce(response.promise);
    const first = context.save("manual");
    const duplicate = context.save("manual");
    context.view.state.doc = { version: 2 };
    response.resolve({ raw: "First" });
    await Promise.all([first, duplicate]);
    expect(context.post).toHaveBeenCalledOnce();
    expect(context.dirty).toBe(true);
});

it("does not reopen a canceled conflict for a queued manual save", async () => {
    const context = saveController(true, false);
    context.handleConflict = vi.fn();
    const response = deferred<unknown>();
    context.post.mockReturnValueOnce(response.promise);
    const first = context.save("manual");
    context.view.state.doc = { version: 2 };
    const second = context.save("manual");
    response.resolve({ conflict: true });
    await Promise.all([first, second]);
    expect(context.handleConflict).toHaveBeenCalledOnce();
    expect(context.post).toHaveBeenCalledOnce();
    expect(context.dirty).toBe(true);
});

it.each([
    "boot",
    "textfiles",
    "fileEditor",
])("stops a pending manual save after switching %s", async (owner) => {
    const context = saveController(true);
    const flushed = deferred<void>();
    context.textfiles.flush.mockReturnValue(flushed.promise);
    const saving = context.save("manual");
    context[owner] = { ...context[owner] };
    flushed.resolve();
    await saving;
    expect(context.post).not.toHaveBeenCalled();
    expect(context.setDirty).not.toHaveBeenCalled();
});

it("keeps a native file save from acting on a newer editor selection", async () => {
    const flushed = deferred<void>();
    const post = vi.fn();
    const setDirty = vi.fn();
    const context = run(
        `${extract("const saveCurrent =", "\nconst refresh = debounce")}\nglobalThis.run = saveCurrent;`,
        {
            fileEditor: { file: "dooc.yaml" },
            textfiles: { flush: () => flushed.promise },
            post,
            setDirty,
        },
    );
    const saving = context.run();
    context.fileEditor = { file: "another.yaml" };
    flushed.resolve();
    await saving;
    expect(post).not.toHaveBeenCalled();
    expect(setDirty).not.toHaveBeenCalled();
});

it.each([
    false,
    true,
])("keeps a local body or explicit title edit after a conflict (rename: %s)", async (rename) => {
    const boot = {
        title: rename ? "Local title" : "Old title",
        ...(rename ? { baseTitle: "Old title" } : {}),
    };
    const context = run(
        `${extract("const handleConflict =", "\nconst render = async")}\nglobalThis.run = handleConflict;`,
        {
            boot,
            baseRaw: "Old body",
            conflictPending: false,
            view: { state: { doc: "Local body" } },
            readFm: () => ({ title: boot.title }),
            chooseConflict: vi.fn(async () => "local"),
            applyFm: (fm: { title: string }) => {
                boot.title = fm.title;
            },
        },
    );
    await context.run({ raw: "External body", frontmatter: { title: "External title" } });
    expect(boot.title).toBe(rename ? "Local title" : "External title");
    expect(boot.baseTitle).toBe(rename ? "External title" : undefined);
    expect(context.baseRaw).toBe("External body");
    expect(context.conflictPending).toBe(false);
    expect(context.chooseConflict.mock.calls[0][2]).toContain("External title");
});

it("keeps the active version in document, resource and anchor navigation URLs", () => {
    let revision: { version: string } | undefined = { version: "1.0.0" };
    const context = run(
        [
            extract("const localeUrl =", "\nconst localeFetch ="),
            extract("let currentPath =", "\n// Handling of leaving"),
            "globalThis.pageUrl = localeUrl; globalThis.currentUrl = currentUrl;",
        ].join("\n"),
        {
            URL,
            location: new URL("http://localhost:3000/"),
            boot: { path: "/guide/start", docId: "start", contentLanguage: "eng" },
            workspaceConnection: () => ({ revision }),
            clientPath: (path: string) => `/client${path}`,
            resourceView: undefined,
        },
    );
    expect(context.pageUrl("/guide/start#details")).toBe(
        "/client/guide/start?lang=eng&version=1.0.0#details",
    );
    context.resourceView = { path: "/_files" };
    expect(context.currentUrl()).toBe("/client/_files?lang=eng&version=1.0.0&editor=start");
    revision = undefined;
    expect(context.pageUrl("/guide/start")).toBe("/client/guide/start?lang=eng");
});

const optionController = (
    panes: { id: number; workspace: string }[],
    readWorkspaceOptions: (id: string) => Promise<unknown[]>,
) =>
    run(
        [
            extract("const workspaceOptions =", "const syncWorkspaceSelectors ="),
            extract("const refreshWorkspaceOptions =", "\nconst commitQueues ="),
            "globalThis.refresh = refreshWorkspaceOptions; globalThis.invalidate = invalidateWorkspaceOptions; globalThis.options = workspaceOptions;",
        ].join("\n"),
        {
            panes,
            activePane: panes[0],
            localWorkspaceLabel: undefined,
            readWorkspaceOptions,
            syncWorkspaceSelectors: vi.fn(),
            refreshGitHead: vi.fn(),
        },
    );

it("coalesces matching workspaces without making either pane wait for the other", async () => {
    const first = deferred<unknown[]>();
    const second = deferred<unknown[]>();
    const panes = [
        { id: 0, workspace: "main" },
        { id: 1, workspace: "feature" },
    ];
    const read = vi.fn((id: string) => (id === "main" ? first.promise : second.promise));
    const context = optionController(panes, read);
    const main = context.refresh(panes[0]);
    expect(context.refresh(panes[0])).toBe(main);
    const feature = context.refresh(panes[1]);
    context.activePane = panes[1];
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2));
    second.resolve([{ id: "feature", label: "feature/docs" }]);
    await feature;
    expect(context.options.has("main")).toBe(false);
    first.resolve([{ id: "main", label: "main/docs" }]);
    await main;
    expect(context.options.get("main")).toEqual([{ id: "main", label: "main/docs" }]);
    expect(context.options.get("feature")).toEqual([{ id: "feature", label: "feature/docs" }]);
    expect(context.syncWorkspaceSelectors).toHaveBeenCalledTimes(2);
});

it("updates editor comparisons only when the active HEAD changes", async () => {
    let head = "first";
    let change = "modified";
    const context = optionController([{ id: 0, workspace: "main" }], async () => [
        { id: "main", head, change },
    ]);
    await context.refresh();
    change = "added";
    await context.refresh();
    expect(context.refreshGitHead).not.toHaveBeenCalled();
    head = "next";
    await context.refresh();
    await context.refresh();
    expect(context.refreshGitHead).toHaveBeenCalledOnce();
    expect(context.refreshGitHead).toHaveBeenCalledWith("main");
});

it.each([
    "removed",
    "switched",
])("ignores branch results after their last pane is %s", async (change) => {
    const result = deferred<unknown[]>();
    const pane = { id: 0, workspace: "main" };
    const panes = [pane, { id: 1, workspace: "feature" }];
    const read = vi.fn(() => result.promise);
    const context = optionController(panes, read);
    const pending = context.refresh(pane);
    await vi.waitFor(() => expect(read).toHaveBeenCalledOnce());
    if (change === "removed") panes.splice(0, 1);
    else pane.workspace = "other";
    result.resolve([{ id: "main", label: "main/docs" }]);
    await pending;
    expect(context.options.has("main")).toBe(false);
    expect(context.syncWorkspaceSelectors).not.toHaveBeenCalled();
    if (change === "removed") {
        await context.refresh(pane);
        expect(read).toHaveBeenCalledOnce();
    }
});

it("refreshes Git status again when files change during an existing branch scan", async () => {
    const beforeSave = deferred<unknown[]>();
    const afterSave = deferred<unknown[]>();
    const read = vi
        .fn()
        .mockReturnValueOnce(beforeSave.promise)
        .mockReturnValueOnce(afterSave.promise);
    const context = optionController([{ id: 0, workspace: "main" }], read);
    const pending = context.refresh();
    await vi.waitFor(() => expect(read).toHaveBeenCalledOnce());
    context.invalidate();
    context.invalidate();
    expect(read).toHaveBeenCalledOnce();
    beforeSave.resolve([{ id: "main", label: "main/docs" }]);
    await pending;
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2));
    expect(context.syncWorkspaceSelectors).not.toHaveBeenCalled();
    afterSave.resolve([{ id: "main", label: "main/docs", change: "added" }]);
    await vi.waitFor(() => expect(context.options.get("main")[0].change).toBe("added"));
    expect(read).toHaveBeenCalledTimes(2);
});

it.each([
    false,
    true,
])("activates the chosen picker owner before switching its workspace (unopened branch: %s)", async (branch) => {
    const dirtyDraft = { dirty: true, text: "Unsaved work" };
    const first = { id: 0, workspace: "main", draft: dirtyDraft };
    const second = { id: 1, workspace: "other", pendingWorkspace: "older-choice" };
    const context = run(
        [
            "let openingWorkspaceBranch = false; const chosenOptions = new Map();",
            extract(
                "const selectPaneWorkspace =",
                '\ndocument.addEventListener("dooc:workspace-changed"',
            ),
            "globalThis.choose = selectPaneWorkspace;",
        ].join("\n"),
        {
            panes: [first, second],
            activePane: first,
            paneBusy: false,
            syncWorkspaceSelectors: vi.fn(),
            changeWorkspace: vi.fn(),
            openWorkspaceBranch: vi.fn(),
            refreshWorkspaceOptions: vi.fn(),
            setStatus: vi.fn(),
            t: (value: string) => value,
        },
    );
    context.activatePane = vi.fn(
        async (pane: { id: number; workspace: string; pendingWorkspace?: string }) => {
            expect(pane.pendingWorkspace).toBeUndefined();
            context.activePane = pane;
        },
    );
    await context.choose(second, {
        disabled: false,
        value: branch ? "branch-option" : "other",
        options: [
            {
                value: branch ? "branch-option" : "other",
                dataset: branch ? { branch: "topic", workspace: "provider" } : {},
            },
        ],
    });
    expect(context.activatePane).toHaveBeenCalledWith(second);
    expect(context.activePane).toBe(second);
    if (branch) {
        expect(context.openWorkspaceBranch).toHaveBeenCalledWith(
            "topic",
            false,
            "other",
            "1",
            "provider",
        );
        expect(context.changeWorkspace).not.toHaveBeenCalled();
    } else {
        expect(context.changeWorkspace).toHaveBeenCalledWith("other", second);
        expect(context.openWorkspaceBranch).not.toHaveBeenCalled();
    }
    expect(first.draft).toBe(dirtyDraft);
    expect(first.workspace).toBe("main");
});

it("keeps a pending push on its original workspace and ignores duplicate clicks", async () => {
    const pushed = deferred<boolean>();
    const pane = { id: 1, workspace: "main" };
    const context = run(
        `${extract("const runBranchAction =", "const selectPaneWorkspace =")}
        globalThis.start = runBranchAction;`,
        {
            activePane: pane,
            branchActions: new Map(),
            commitQueues: new Map(),
            syncBranchShortcuts: vi.fn(),
            activatePane: vi.fn(),
            projectFor: () => ({ push: true }),
            pushBranch: vi.fn(() => pushed.promise),
            invalidateWorkspaceOptions: vi.fn(),
            setStatus: vi.fn(),
        },
    );
    const pending = context.start(pane, "push");
    await vi.waitFor(() => expect(context.pushBranch).toHaveBeenCalledOnce());
    expect(context.branchActions.get("main")).toBe("push");
    await context.start(pane, "push");
    expect(context.pushBranch).toHaveBeenCalledOnce();
    pane.workspace = "topic";
    pushed.resolve(true);
    await pending;
    expect(context.branchActions.size).toBe(0);
    expect(context.invalidateWorkspaceOptions).toHaveBeenCalledOnce();
    expect(context.setStatus).not.toHaveBeenCalled();
});

it("does not switch a removed pane after an asynchronous activation", async () => {
    const activated = deferred<void>();
    const pane = { id: 1, workspace: "main" };
    const context = run(
        [
            "let openingWorkspaceBranch = false; const chosenOptions = new Map();",
            extract(
                "const selectPaneWorkspace =",
                '\ndocument.addEventListener("dooc:workspace-changed"',
            ),
            "globalThis.choose = selectPaneWorkspace;",
        ].join("\n"),
        {
            panes: [pane],
            activePane: pane,
            paneBusy: false,
            activatePane: () => activated.promise,
            syncWorkspaceSelectors: vi.fn(),
            changeWorkspace: vi.fn(),
            openWorkspaceBranch: vi.fn(),
            refreshWorkspaceOptions: vi.fn(),
        },
    );
    const pending = context.choose(pane, {
        disabled: false,
        value: "topic",
        options: [{ value: "topic", dataset: { branch: "topic", workspace: "provider" } }],
    });
    context.panes.splice(0, 1);
    activated.resolve();
    await pending;
    expect(context.openWorkspaceBranch).not.toHaveBeenCalled();
    expect(context.changeWorkspace).not.toHaveBeenCalled();
    expect(context.refreshWorkspaceOptions).not.toHaveBeenCalled();
});

it.each([
    "create",
    "",
])("creates a branch from its picker owner only after confirmation: %s", async (answer) => {
    class Field extends EventTarget {
        value = "";
        disabled = false;
        append = vi.fn();
        focus = vi.fn();
        setAttribute = vi.fn();
        closest = () => dialog;
    }
    const submit = new Field();
    const dialog = {
        dataset: { theme: "" },
        classList: { add: vi.fn() },
        querySelector: () => submit,
    };
    const name = new Field();
    const owner = { id: 1, workspace: "source", element: { dataset: { theme: "dark" } } };
    const other = { id: 0, workspace: "other" };
    const context = run(
        [
            "let openingWorkspaceBranch = false; const chosenOptions = new Map();",
            extract(
                "const selectPaneWorkspace =",
                '\ndocument.addEventListener("dooc:workspace-changed"',
            ),
            "globalThis.choose = selectPaneWorkspace;",
        ].join("\n"),
        {
            panes: [other, owner],
            activePane: other,
            paneBusy: false,
            document: { createElement: (tag: string) => (tag === "input" ? name : new Field()) },
            titledField: () => new Field(),
            showDialog: vi.fn(async () => {
                name.value = "topic/new";
                return answer;
            }),
            syncWorkspaceSelectors: vi.fn(),
            changeWorkspace: vi.fn(),
            openWorkspaceBranch: vi.fn(),
            refreshWorkspaceOptions: vi.fn(),
            setStatus: vi.fn(),
            t: (value: string) => value,
        },
    );
    context.activatePane = vi.fn(async () => {
        context.activePane = owner;
    });
    await context.choose(owner, {
        disabled: false,
        value: "create-option",
        options: [{ value: "create-option", dataset: { create: "true", workspace: "source" } }],
    });
    expect(context.setStatus).not.toHaveBeenCalled();
    expect(context.showDialog).toHaveBeenCalledOnce();
    expect(dialog.dataset.theme).toBe("dark");
    expect(name.setAttribute).toHaveBeenCalledWith("aria-describedby", "branch-creation-hint");
    expect(context.changeWorkspace).not.toHaveBeenCalled();
    if (answer) {
        expect(context.openWorkspaceBranch).toHaveBeenCalledWith(
            "topic/new",
            true,
            "source",
            "1",
            "source",
        );
        expect(context.activatePane).toHaveBeenCalledOnce();
    } else {
        expect(context.openWorkspaceBranch).not.toHaveBeenCalled();
        expect(context.activatePane).not.toHaveBeenCalled();
    }
});

it("retains picker identity across updates and disposes only the collapsed pane's control", () => {
    class SelectNode extends EventTarget {
        id = "";
        dataset: Record<string, string> = {};
        children: SelectNode[] = [];
        value = "";
        title = "";
        textContent = "";
        disabled = false;
        setAttribute = vi.fn();
        remove = vi.fn();
        get selectedOptions() {
            return this.children.filter((option) => option.value === this.value);
        }
        replaceChildren(...children: SelectNode[]) {
            this.children = children;
        }
    }
    const first = { id: 0, workspace: "main" };
    const second = { id: 3, workspace: "feature" };
    const panes = [first, second];
    const host = { dataset: { split: "" }, append: vi.fn() };
    const firstDispose = vi.fn();
    const secondDispose = vi.fn();
    const mount = vi.fn().mockReturnValueOnce(firstDispose).mockReturnValueOnce(secondDispose);
    const context = run(
        [
            extract("const workspaceOptions =", "const refreshWorkspaceOptions ="),
            "globalThis.sync = syncWorkspaceSelectors; globalThis.pickers = workspacePickers; globalThis.options = workspaceOptions;",
        ].join("\n"),
        {
            panes,
            activePane: second,
            paneBusy: false,
            localWorkspaceLabel: undefined,
            $: () => host,
            document: { createElement: () => new SelectNode() },
            workspaceConnections: () => [
                { id: "main", label: "main/docs" },
                { id: "feature", label: "feature/docs" },
            ],
            mountSelectPickers: mount,
            mountBranchShortcuts: () => vi.fn(),
            syncGitDiff: vi.fn(),
            mountRequestChip: () => vi.fn(),
            requestsInto: () => [],
            selectPaneWorkspace: vi.fn(),
            refreshWorkspaceOptions: vi.fn(),
            t: (value: string) => value,
        },
    );
    context.sync();
    const firstSelect = context.pickers.get(0).selector as SelectNode;
    const secondSelect = context.pickers.get(3).selector as SelectNode;
    expect(firstSelect.id).toBe("workspace-select-0");
    expect(secondSelect.id).toBe("workspace-select-3");
    expect(firstSelect.dataset).toMatchObject({ workspacePane: "0", active: "false" });
    expect(secondSelect.dataset).toMatchObject({ workspacePane: "3", active: "true" });
    expect(host.dataset.split).toBe("true");
    const rows = firstSelect.children;
    context.options.set("main", [
        { id: "main", label: "main/docs" },
        { id: "feature", label: "feature/docs", change: "added" },
    ]);
    context.sync();
    expect(firstSelect.children).toBe(rows);
    expect(rows[1]?.dataset.change).toBe("added");
    context.options.set("main", [
        { id: "main", label: "main/docs" },
        { id: "feature", label: "feature/docs" },
    ]);
    context.sync();
    expect(rows[1]?.dataset.change).toBeUndefined();
    firstSelect.dispatchEvent(new Event("docs:picker-open"));
    expect(context.refreshWorkspaceOptions).toHaveBeenCalledWith(first);
    context.paneBusy = true;
    context.sync();
    expect(firstSelect.disabled).toBe(true);
    context.paneBusy = false;
    panes.splice(0, 1);
    context.sync();
    expect(mount).toHaveBeenCalledTimes(2);
    expect(firstDispose).toHaveBeenCalledOnce();
    expect(firstSelect.remove).toHaveBeenCalledOnce();
    expect(secondDispose).not.toHaveBeenCalled();
    expect(context.pickers.get(3).selector).toBe(secondSelect);
    expect(secondSelect.disabled).toBe(false);
    expect(host.dataset.split).toBe("false");
});

it.each([
    true,
    false,
])("preserves edits made during navigation (successful response: %s)", async (ok) => {
    const response = deferred<unknown>();
    const requested = deferred<void>();
    const confirmDialog = vi.fn(async () => false);
    const swapDoc = vi.fn();
    const context = run(
        [
            extract("const confirmLeave =", "\nconst paneActions ="),
            extract("const openDoc =", "\nconst scrollToAnchor"),
            extract("let navigationTask:", "\n(window as unknown as { __docsNavigate"),
            "globalThis.run = navigateTo;",
        ].join("\n"),
        {
            boot: { path: "/a", defaultLang: "eng" },
            view: { state: { doc: { version: 1 } } },
            dirty: false,
            autosaveEl: { checked: false },
            conflictPending: false,
            saveTask: undefined,
            paneBusy: false,
            activePane: { workspace: "default" },
            leavingPage: false,
            window: { location: { href: "/a" } },
            textfileWorkspaces: new Map([["default", { flush: async () => {} }]]),
            otherUnsaved: () => false,
            save: vi.fn(),
            confirmDialog,
            swapDoc,
            t: (value: string) => value,
            readFm: () => ({}),
            isResourcePath: () => false,
            workspaceFetch: () => {
                requested.resolve();
                return response.promise;
            },
            localeUrl: (value: string) => value,
            closeResource: vi.fn(),
            confirmFileEditorLeave: async () => true,
            history: { pushState: vi.fn() },
            scrollToAnchor: vi.fn(),
        },
    );
    const pending = context.run("/b");
    await Promise.race([
        requested.promise,
        pending.then(() => {
            throw new Error("Navigation finished without requesting the page");
        }),
    ]);
    context.view.state.doc = { version: 2 };
    context.dirty = true;
    response.resolve(Response.json({ html: "B" }, { status: ok ? 200 : 500 }));
    await pending;
    expect(context.window.location.href).toBe("/a");
    expect(context.leavingPage).toBe(false);
    expect(context.dirty).toBe(true);
    expect(swapDoc).not.toHaveBeenCalled();
    expect(confirmDialog).toHaveBeenCalledTimes(ok ? 0 : 1);
});

it.each([
    false,
    true,
])("lets a newer navigation overtake a slow page (resource: %s)", async (resource) => {
    const responses = new Map<string, ReturnType<typeof deferred<unknown>>>();
    const shown = vi.fn();
    const context = run(
        [
            extract("const openDoc =", "\nconst scrollToAnchor"),
            extract("const openResource =", "\nconst activatePane"),
            extract("let navigationTask:", "\n(window as unknown as { __docsNavigate"),
            "globalThis.run = navigateTo;",
        ].join("\n"),
        {
            boot: { path: "/a", defaultLang: "eng" },
            view: { state: { doc: {} } },
            paneBusy: false,
            activePane: { workspace: "default" },
            saveTask: undefined,
            readFm: () => ({}),
            isResourcePath: () => resource,
            localeUrl: (value: string) => value,
            resourceUrl: (value: string) => value,
            currentPath: "/a",
            currentUrl: () => "/fast",
            confirmFileEditorLeave: async () => true,
            confirmLeave: async () => true,
            closeResource: vi.fn(),
            showResource: shown,
            swapDoc: shown,
            history: { pushState: vi.fn() },
            scrollToAnchor: vi.fn(),
            workspaceFetch: (path: string) => {
                const response = deferred<unknown>();
                responses.set(path, response);
                return response.promise;
            },
            localeFetch: (path: string) => context.workspaceFetch(path),
        },
    );
    const slow = context.run("/slow");
    await vi.waitFor(() => expect(responses.size).toBe(1));
    const fast = context.run("/fast");
    await vi.waitFor(() => expect(responses.size).toBe(2));
    responses.get("/api/page?route=%2Ffast")?.resolve(Response.json({ resource, html: "Fast" }));
    await fast;
    responses.get("/api/page?route=%2Fslow")?.resolve(Response.json({ resource, html: "Slow" }));
    await slow;
    expect(shown).toHaveBeenCalledOnce();
    expect(shown).toHaveBeenCalledWith({ resource, html: "Fast" });
    expect(context.history.pushState).toHaveBeenCalledOnce();
});

it.each([
    "document",
    "frontmatter",
    "pane",
])("keeps a newer %s edit dirty during a save's preview refresh", async (change) => {
    const saved = deferred<unknown>();
    const rendered = deferred<unknown>();
    const requested = deferred<void>();
    let files = {};
    let fm = {};
    const autosave = vi.fn();
    const context = run(
        [
            extract("const render = async", "\n// ── HMR:"),
            extract("const saveCurrent = async", "\nconst refresh = debounce"),
            "globalThis.run = saveCurrent;",
        ].join("\n"),
        {
            boot: { defaultLang: "eng", file: "home.md" },
            view: { state: { doc: { version: 1 } } },
            dirty: true,
            baseRaw: "old",
            conflictPending: false,
            renderRevision: 0,
            textfiles: { previewFiles: () => files },
            readFm: () => fm,
            autosaveEl: { checked: true },
            autosave,
            post: (url: string) => {
                if (url === "/api/save") return saved.promise;
                requested.resolve();
                return rendered.promise;
            },
            setSaveState: vi.fn(),
            $: () => ({ setAttribute() {}, removeAttribute() {} }),
            pageWorkspace: () => ({ request: async () => {} }),
            workspaceId: () => "default",
            updateLanguageControls: vi.fn(),
            setStatus: vi.fn(),
            apply: vi.fn(),
            t: (value: string) => value,
        },
    );
    context.setDirty = (value: boolean) => {
        context.dirty = value;
    };
    const pending = context.run();
    files = { "embedded.json": "new value" };
    saved.resolve({ raw: "saved version 1", errors: [], conflict: false });
    await Promise.race([
        requested.promise,
        pending.then(() => {
            throw new Error("Save finished without refreshing changed embedded files");
        }),
    ]);
    if (change === "document") context.view.state.doc = { version: 2 };
    if (change === "frontmatter") fm = { title: "New title" };
    if (change === "pane") context.boot = { defaultLang: "jpn" };
    rendered.resolve({ html: "outdated", errors: [] });
    await pending;
    expect(context.dirty).toBe(true);
    expect(context.baseRaw).toBe("saved version 1");
    expect(autosave).toHaveBeenCalledTimes(change === "pane" ? 0 : 1);
});

it.each([
    ["resource", false],
    ["resource", true],
    ["document", false],
    ["document", true],
])("requires consent to discard a form before %s navigation (discard: %s)", async (kind, discard) => {
    const close = vi.fn();
    const openResource = vi.fn(async () => true);
    const openDoc = vi.fn(async () => true);
    const confirmDialog = vi.fn(async () => discard);
    const context = run(
        [
            extract("const confirmFileEditorLeave =", "\nconst openFileEditor ="),
            extract("let navigationTask:", "\n(window as unknown as { __docsNavigate"),
            "globalThis.run = navigateTo;",
        ].join("\n"),
        {
            paneBusy: false,
            saveTask: undefined,
            confirmDialog,
            t: (value: string) => value,
            isResourcePath: () => kind === "resource",
            openResource,
            openDoc,
            closeResource: vi.fn(),
            confirmLeave: async () => true,
            resourceUrl: (value: string) => value,
            localeUrl: (value: string) => value,
            currentPath: "/a",
            currentUrl: () => "/b",
            history: { pushState: vi.fn() },
            scrollToAnchor: vi.fn(),
        },
    );
    context.fileEditor = {
        element: {
            matches: () => true,
            dataset: { dirty: "true" },
            querySelector: () => ({
                click: () => {
                    close();
                    context.fileEditor = undefined;
                },
            }),
        },
    };
    await context.run("/b");
    expect(confirmDialog).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledTimes(discard ? 1 : 0);
    expect(openResource).toHaveBeenCalledTimes(discard && kind === "resource" ? 1 : 0);
    expect(openDoc).toHaveBeenCalledTimes(discard && kind === "document" ? 1 : 0);
    expect(context.history.pushState).toHaveBeenCalledTimes(discard ? 1 : 0);
    expect(Boolean(context.fileEditor)).toBe(!discard);
});

it.each([
    false,
    true,
])("protects a form when history returns to the current document (discard: %s)", async (discard) => {
    let popstate!: () => void;
    const closeResource = vi.fn();
    const replaceState = vi.fn();
    const context = run(
        [
            extract("const confirmFileEditorLeave =", "\nconst openFileEditor ="),
            extract("let navigationTask:", "\n(window as unknown as { __docsNavigate"),
            extract('window.addEventListener("popstate"', "\nconst llmEditor ="),
        ].join("\n"),
        {
            window: {
                addEventListener: (_name: string, handler: () => void) => (popstate = handler),
            },
            location: { pathname: "/a", href: "http://localhost/a?lang=eng", hash: "" },
            URL,
            currentPath: "/a",
            boot: { contentLanguage: "eng", defaultLang: "eng" },
            currentUrl: () => "/_subformats?lang=eng&editor=a",
            confirmDialog: async () => discard,
            t: (value: string) => value,
            closeResource,
            scrollToAnchor: vi.fn(),
            history: { replaceState },
        },
    );
    context.fileEditor = {
        element: {
            matches: () => true,
            dataset: { dirty: "true" },
            querySelector: () => ({ click: () => (context.fileEditor = undefined) }),
        },
    };
    popstate();
    await vi.waitFor(() => expect(discard ? closeResource : replaceState).toHaveBeenCalledOnce());
    expect(closeResource).toHaveBeenCalledTimes(discard ? 1 : 0);
    expect(Boolean(context.fileEditor)).toBe(!discard);
    if (!discard)
        expect(replaceState).toHaveBeenCalledWith(null, "", "/_subformats?lang=eng&editor=a");
});

it.each([
    false,
    true,
])("retains earlier changed files when a newer notification overtakes an update (text draft: %s)", async (draft) => {
    const older = deferred<unknown>();
    const reflected = vi.fn();
    const render = vi.fn();
    const fetch = vi
        .fn()
        .mockReturnValueOnce(older.promise)
        .mockResolvedValue({ ok: true, json: async () => ({ raw: "Newest body" }) });
    const context = run(
        `${extract("let contentRevision =", "\n// mountHmr (below)")}
        globalThis.notify = (files) => { contentRevision++; pendingContentFiles.push(...files); flushContent(); };
        globalThis.pendingFiles = () => pendingContentFiles;`,
        {
            document: {
                querySelector: () => null,
                addEventListener() {},
                body: { classList: { contains: () => false } },
            },
            boot: { file: "home.md" },
            textfiles: {
                reloadChanged: async () => {},
                previewFiles: () => (draft ? { "note.txt": "Draft" } : {}),
            },
            saveTask: undefined,
            dirty: false,
            baseRaw: "Original body",
            localeFetch: fetch,
            isManifestFile: (file: string) => file === "dooc.yaml",
            reflectExternal: reflected,
            render,
            refreshNav: async () => {},
            resourceView: undefined,
            debounce: (_ms: number, callback: () => void) => callback,
        },
    );
    context.notify(["home.md"]);
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
    context.notify(["image.svg"]);
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
    await vi.waitFor(() =>
        expect(reflected).toHaveBeenCalledWith({ raw: "Newest body" }, "Applied external changes"),
    );
    older.resolve({ ok: true, json: async () => ({ raw: "Older body" }) });
    await vi.waitFor(() => expect(context.pendingFiles()).toHaveLength(0));
    expect(reflected).toHaveBeenCalledOnce();
    expect(render).toHaveBeenCalledTimes(draft ? 1 : 0);
});
