import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { GitState } from "../../workspace/src/git-types.js";

const workspaces = vi.hoisted(() => ({
    active: "a",
    clients: new Map<string, { request: ReturnType<typeof vi.fn>; on: () => () => void }>(),
    updateLocation: vi.fn(),
    openBranch: vi.fn(),
    connection: vi.fn(),
}));
vi.mock("../../workspace/src/client.js", () => ({
    pageWorkspace: (id: string) => workspaces.clients.get(id),
}));
vi.mock("../../workspace/src/connection.js", () => ({
    workspaceId: () => workspaces.active,
    workspaceConnection: workspaces.connection,
}));
vi.mock("./git-branches.js", () => ({
    openWorkspaceBranch: workspaces.openBranch,
    updateWorkspaceLocation: workspaces.updateLocation,
}));
vi.mock("./edit-dialog.js", () => ({ confirmDialog: async () => true }));
vi.mock("./i18n.js", () => ({ t: (value: string) => value }));

class Node extends EventTarget {
    dataset: Record<string, string> = {};
    attributes = new Map<string, string>();
    children: Node[] = [];
    parent?: Node;
    className = "";
    id = "";
    textContent = "";
    value = "";
    hidden = false;
    disabled = false;
    open = false;
    onclick?: (event: Event) => void;
    oninput?: (event: Event) => void;
    onchange?: (event: Event) => void;
    onsubmit?: (event: Event) => void;
    focus = vi.fn();
    get childElementCount() {
        return this.children.length;
    }
    get isConnected() {
        return this === host || !!this.parent;
    }
    constructor(readonly tag: string) {
        super();
    }
    setAttribute(key: string, value: string) {
        this.attributes.set(key, value);
    }
    removeAttribute(key: string) {
        this.attributes.delete(key);
    }
    append(...nodes: Node[]) {
        for (const node of nodes) {
            node.parent = this;
            this.children.push(node);
        }
    }
    replaceChildren(...nodes: Node[]) {
        this.children = [];
        this.append(...nodes);
    }
    all(): Node[] {
        return this.children.flatMap((node) => [node, ...node.all()]);
    }
    contains(node: Node): boolean {
        return node === this || this.all().includes(node);
    }
    matches(selector: string): boolean {
        if (selector.startsWith("#")) return this.id === selector.slice(1);
        if (selector.startsWith(".")) return this.className.split(" ").includes(selector.slice(1));
        const focus = selector.match(/^\[data-git-focus="([^"]+)"\]$/);
        if (focus) return this.dataset.gitFocus === focus[1];
        return this.tag === selector;
    }
    querySelectorAll(selector: string): Node[] {
        const [ancestor, descendant] = selector.split(" ");
        if (descendant)
            return this.all()
                .filter((node) => node.matches(ancestor ?? ""))
                .flatMap((node) => node.querySelectorAll(descendant));
        return this.all().filter((node) => node.matches(selector));
    }
    querySelector(selector: string): Node | undefined {
        return this.querySelectorAll(selector)[0];
    }
    closest(): undefined {
        return undefined;
    }
}
class Textarea extends Node {}

let host: Node;
const state = (): GitState => ({
    repo: "docs",
    branch: "main",
    head: "a".repeat(40),
    version: "revision",
    branches: ["main", "feature"],
    changes: [{ path: "guide.md", index: "M", worktree: " " }],
    upstream: "origin/main",
    ahead: 1,
    behind: 0,
    origin: {
        name: "GitHub",
        url: "https://github.com/example/docs",
        defaultBranch: "main",
        capabilities: ["fetch", "pull", "push", "createPr", "updatePr", "mergePr"],
        pullRequests: [
            {
                number: 7,
                title: "Existing PR",
                body: "Original body",
                url: "https://github.com/example/docs/pull/7",
                head: "feature",
                base: "main",
                headCommit: "b".repeat(40),
                draft: true,
                status: "REVIEW_REQUIRED",
            },
        ],
    },
});
const provider = (id: string, value = state()) => {
    const request = vi.fn(async (_op: string, input: Record<string, unknown>) => {
        if (input.action !== "read") return { ok: true };
        if (input.includePullRequests === false && value.origin)
            return {
                ...value,
                pullRequestsLoaded: false,
                origin: { ...value.origin, pullRequests: [] },
            };
        return value;
    });
    workspaces.clients.set(id, { request, on: () => () => {} });
    return { request, state: value };
};
const button = (label: string): Node => {
    const node = host.all().find((node) => node.attributes.get("aria-label") === label);
    expect(node).toBeDefined();
    return node as Node;
};
const field = (label: string, index = 0): Node => {
    if (label === "Commit message") return button(label);
    const wrapper = host.all().filter((node) => node.tag === "label" && node.textContent === label)[
        index
    ];
    expect(wrapper).toBeDefined();
    return wrapper?.children[0] as Node;
};
const type = (node: Node, value: string) => {
    node.value = value;
    node.oninput?.(new Event("input"));
};
const openPullRequests = async () => {
    host.all()
        .find((node) => node.dataset.gitView === "pull-requests")
        ?.onclick?.(new Event("click"));
    await vi.waitFor(() =>
        expect(host.all().some((node) => node.dataset.gitFocus === "Pull request state")).toBe(
            true,
        ),
    );
};
const expand = (key: string) => {
    const row = host.all().find((node) => node.dataset.gitKey === key);
    if (!row) throw new Error(`Missing ${key}`);
    if (row.tag === "details") {
        row.open = true;
        row.dispatchEvent(new Event("toggle"));
    } else {
        const toggle = row.querySelector(".git-pr-open");
        if (toggle?.attributes.get("aria-expanded") === "false")
            toggle.onclick?.(new Event("click"));
    }
};
const editTitle = async () => {
    await openPullRequests();
    expand("pr:7");
    expand("edit-pr:7");
    return field("Title");
};
const mount = async () => {
    host = new Node("div");
    const { mountGit } = await import("./git-ui.js");
    const dispose = mountGit();
    await vi.waitFor(() => expect(host.querySelector(".git-commit")).toBeDefined());
    return dispose;
};

beforeEach(() => {
    vi.resetModules();
    workspaces.active = "a";
    workspaces.clients.clear();
    workspaces.updateLocation.mockClear();
    workspaces.openBranch.mockReset();
    vi.stubGlobal("window", new EventTarget());
    vi.stubGlobal("HTMLTextAreaElement", Textarea);
    vi.stubGlobal("HTMLInputElement", Node);
    vi.stubGlobal(
        "document",
        Object.assign(new EventTarget(), {
            getElementById: () => host,
            createElement: (tag: string) =>
                tag === "textarea" ? new Textarea(tag) : new Node(tag),
            createTextNode: (text: string) =>
                Object.assign(new Node("text"), { textContent: text }),
        }),
    );
});
afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

it("anchors deleted lines on the old side and context on the new side across hunks", async () => {
    const { showPatch } = await import("./git-patch.js");
    const marks: string[] = [];
    showPatch(
        document.createElement("div"),
        "--- a/file\n+++ b/file\n@@ -3,2 +4,3 @@\n-old\n+new\n+\n kept\n@@ -80 +90 @@\n-before\n\\ No newline at end of file\n+after",
        false,
        true,
        (_row, number, side) => marks.push(side + number),
    );
    expect(marks).toEqual(["LEFT3", "RIGHT4", "RIGHT5", "RIGHT6", "LEFT80", "RIGHT90"]);
});

it("keeps a local-only list short and distinguishes duplicate filenames even after filtering", async () => {
    const value = state();
    delete value.origin;
    value.upstream = "";
    value.changes = ["contents/guide.md", "other/guide.md", "contents/notes.md"].map((path) => ({
        path,
        index: " ",
        worktree: "M",
    }));
    provider("a", value);
    const dispose = await mount();
    expect(host.querySelector(".git-sync")).toBeUndefined();
    expect(host.querySelector(".git-commit-options")).toBeUndefined();
    expect(
        host
            .all()
            .filter((node) => node.dataset.group)
            .map((node) => node.dataset.group),
    ).toEqual(["unstaged"]);
    const directory = (path: string) =>
        host
            .all()
            .find((node) => node.dataset.gitKey === `unstaged:${path}`)
            ?.querySelector(".git-directory");
    expect(directory("contents/notes.md")?.hidden).toBe(true);
    expect(directory("other/guide.md")?.hidden).toBe(false);
    type(button("Filter by path"), "contents");
    expect(directory("contents/guide.md")?.hidden).toBe(false);
    expect(host.querySelectorAll(".git-file-status").every((node) => node.hidden)).toBe(true);
    dispose?.();
});

it("coalesces foreground updates, limits fetches, preserves unchanged controls and stops while hidden or disposed", async () => {
    vi.useFakeTimers();
    const a = provider("a");
    const dispose = await mount();
    const message = field("Commit message");
    const actions = () => a.request.mock.calls.map(([, args]) => args.action);
    await vi.advanceTimersByTimeAsync(1500);
    expect(actions()).toEqual(["read", "fetch", "read"]);
    expect(field("Commit message")).toBe(message);
    window.dispatchEvent(new Event("focus"));
    window.dispatchEvent(new Event("online"));
    await vi.advanceTimersByTimeAsync(200);
    expect(actions()).toEqual(["read", "fetch", "read", "read"]);
    Object.assign(document, { hidden: true });
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(125_000);
    expect(actions()).toHaveLength(4);
    Object.assign(document, { hidden: false });
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(200);
    expect(actions().slice(4)).toEqual(["fetch", "read"]);
    dispose?.();
    window.dispatchEvent(new Event("focus"));
    await vi.advanceTimersByTimeAsync(125_000);
    expect(actions()).toHaveLength(6);
});

it.each([
    true,
    false,
])("only pushes when the current branch still points at the new commit (%s)", async (matchingHead) => {
    const a = provider("a");
    const dispose = await mount();
    const head = "b".repeat(40);
    a.request.mockImplementation(async (_op, input) => {
        if (input.action === "commit") {
            a.state.head = matchingHead ? head : "c".repeat(40);
            a.state.version = "after-commit";
            return { ok: true, head };
        }
        return input.action === "read" ? a.state : { ok: true };
    });
    type(field("Commit message"), "Update guide");
    host.querySelector(".git-commit")?.onsubmit?.(new Event("submit"));
    await vi.waitFor(() => expect(field("Commit message").value).toBe(""));
    const pushed = a.request.mock.calls.filter(([, args]) => args.action === "push");
    expect(pushed).toHaveLength(matchingHead ? 1 : 0);
    if (matchingHead) {
        expect(pushed[0]?.[1].version).toBe("after-commit");
        const existing = a.state.origin?.pullRequests[0];
        if (existing) {
            existing.head = a.state.branch;
            existing.headCommit = "d".repeat(40);
        }
        button("Pull requests").onclick?.(new Event("click"));
        await vi.waitFor(() =>
            expect(host.querySelector(".git-pr-open")?.attributes.get("aria-expanded")).toBe(
                "true",
            ),
        );
        expect(host.querySelector(".git-pr-open")?.focus).toHaveBeenCalled();
        expect(host.querySelector(".git-pr-create")).toBeUndefined();
    } else {
        expect(host.querySelector(".git-notice")?.textContent).toBe(
            "Committed locally. Check the current branch before pushing.",
        );
        expect(host.querySelector(".git-feedback")?.querySelector("button")).toBeUndefined();
    }
    dispose?.();
});

it("shows the matching open requests when several share the pushed branch", async () => {
    const value = state();
    value.branch = "feature";
    const prs = value.origin?.pullRequests;
    if (!prs?.[0]) throw new Error("Missing test pull request");
    prs.push(
        { ...prs[0], number: 8, base: "stable" },
        { ...prs[0], number: 9, head: "other" },
        { ...prs[0], number: 10, state: "merged" },
        { ...prs[0], number: 11, forkHead: "contributor:feature" },
    );
    provider("a", value);
    const dispose = await mount();
    button("Push").onclick?.(new Event("click"));
    await vi.waitFor(() =>
        expect(host.querySelector(".git-notice")?.textContent).toBe("Push complete"),
    );
    button("Pull requests").onclick?.(new Event("click"));
    const rows = () => host.querySelectorAll(".git-pr-open").map((node) => node.dataset.gitFocus);
    await vi.waitFor(() => expect(rows()).toEqual(["pr:7", "pr:8"]));
    expect(host.querySelector(".git-pr-open")?.focus).toHaveBeenCalled();
    expect(host.querySelector(".git-pr-create")).toBeUndefined();
    button("Clear filter · feature").onclick?.(new Event("click"));
    expect(rows()).toEqual(["pr:7", "pr:8", "pr:9", "pr:11"]);
    dispose?.();
});

it("updates a stale operation without repeating the write or asking for a manual refresh", async () => {
    vi.useFakeTimers();
    const a = provider("a");
    const dispose = await mount();
    a.request.mockRejectedValueOnce(new Error("Repository changed. Reload before continuing."));
    button("Push").onclick?.(new Event("click"));
    await vi.waitFor(() =>
        expect(host.querySelector(".git-notice")?.textContent).toBe(
            "Check the updated changes and try again.",
        ),
    );
    await vi.advanceTimersByTimeAsync(250);
    const actions = a.request.mock.calls.map(([, input]) => input.action);
    expect(actions.filter((action) => action === "push")).toHaveLength(1);
    expect(actions.at(-1)).toBe("read");
    dispose?.();
});

it("keeps commit, branch and PR drafts separate by workspace and branch", async () => {
    const a = provider("a");
    provider("b");
    let dispose = await mount();
    type(field("Commit message"), "Commit A");
    type(button("New branch"), "branch-a");
    type(await editTitle(), "PR draft A");
    dispose?.();

    workspaces.active = "b";
    dispose = await mount();
    expect(field("Commit message").value).toBe("");
    expect(button("New branch").value).toBe("");
    expect((await editTitle()).value).toBe("Existing PR");
    type(field("Commit message"), "Commit B");
    dispose?.();

    workspaces.active = "a";
    a.state.branch = "feature";
    dispose = await mount();
    expect(field("Commit message").value).toBe("");
    expect(button("New branch").value).toBe("");
    expect((await editTitle()).value).toBe("Existing PR");
    dispose?.();

    a.state.branch = "main";
    dispose = await mount();
    expect(field("Commit message").value).toBe("Commit A");
    expect(button("New branch").value).toBe("branch-a");
    expect((await editTitle()).value).toBe("PR draft A");
    dispose?.();
});

it("keeps an in-flight action and its refresh on the mounted workspace", async () => {
    const a = provider("a");
    const b = provider("b");
    const dispose = await mount();
    let complete!: () => void;
    const pending = new Promise<void>((resolve) => {
        complete = resolve;
    });
    a.request.mockImplementation(async (_op, input) => {
        if (input.action === "commit") await pending;
        return input.action === "read" ? a.state : { ok: true };
    });
    type(field("Commit message"), "Commit to A");
    host.querySelector(".git-commit")?.onsubmit?.(new Event("submit"));
    await vi.waitFor(() =>
        expect(a.request).toHaveBeenLastCalledWith("git", {
            action: "commit",
            message: "Commit to A",
            version: "revision",
        }),
    );
    expect(host.querySelector(".git-controls")?.disabled).toBe(false);
    expect(host.querySelector(".git-primary")?.attributes.get("aria-busy")).toBe("true");
    expect(host.querySelector(".git-primary .git-icon")).toBeDefined();
    type(field("Commit message"), "Next commit to A");
    workspaces.active = "b";
    complete();
    await vi.waitFor(() => expect(a.request).toHaveBeenCalledTimes(3));
    expect(field("Commit message").value).toBe("Next commit to A");
    expect(b.request).not.toHaveBeenCalled();
    expect(workspaces.updateLocation).toHaveBeenCalledTimes(1);
    dispose?.();
});

it("honors the local-only choice on a push-capable branch", async () => {
    const a = provider("a");
    const dispose = await mount();
    a.request.mockImplementation(async (_op, input) => {
        if (input.action === "commit") return { ok: true, head: a.state.head };
        return a.state;
    });
    type(field("Commit message"), "Keep the work local");
    button("Commit only").onclick?.(new Event("click"));
    await vi.waitFor(() => expect(field("Commit message").value).toBe(""));
    expect(a.request.mock.calls.map(([, input]) => input.action)).toEqual([
        "read",
        "commit",
        "read",
    ]);
    dispose?.();
});

it("finds paths beyond the first page and keeps unresolved files out of a commit", async () => {
    const value = state();
    value.changes.push(
        ...Array.from({ length: 60 }, (_, i) => ({
            path: `notes/${i}.md`,
            index: "?",
            worktree: "?",
        })),
        ...["AA", "DD", "UU"].map((status) => ({
            path: `conflict-${status}.md`,
            index: status.charAt(0),
            worktree: status.charAt(1),
        })),
    );
    provider("a", value);
    const dispose = await mount();
    const group = (name: string) => host.all().find((node) => node.dataset.group === name);
    expect(group("conflicts")?.querySelectorAll(".git-file")).toHaveLength(3);
    expect(group("unstaged")?.querySelectorAll(".git-file")).toHaveLength(50);
    type(button("Filter by path"), "59.md");
    expect(group("unstaged")?.querySelector(".git-filename")?.textContent).toBe("59.md");
    expect(group("staged")).toBeUndefined();
    type(field("Commit message"), "Finish notes");
    expect(button("Commit and push").disabled).toBe(true);
    dispose?.();
});

it("keeps two mounted pane views bound to separate workspaces", async () => {
    const a = provider("a");
    const b = provider("b");
    const disposeA = await mount();
    type(field("Commit message"), "Commit from pane A");
    const firstHost = host;
    workspaces.active = "b";
    const disposeB = await mount();
    type(field("Commit message"), "Draft in pane B");

    firstHost.querySelector(".git-commit")?.onsubmit?.(new Event("submit"));
    await vi.waitFor(() => expect(a.request).toHaveBeenCalledTimes(3));
    expect(a.request).toHaveBeenCalledWith("git", {
        action: "commit",
        message: "Commit from pane A",
        version: "revision",
    });
    expect(b.request).toHaveBeenCalledTimes(1);
    expect(field("Commit message").value).toBe("Draft in pane B");
    disposeA?.();
    disposeB?.();
});

it("makes PR creation discoverable and shows PR status without expanding a row", async () => {
    provider("a");
    const dispose = await mount();
    const create = button("Create pull request");
    expect(create.parent?.className).toBe("git-toolbar");
    create.onclick?.(new Event("click"));
    await vi.waitFor(() => expect(host.querySelector(".git-pr-create")).toBeDefined());
    const panels = host.all().filter((node) => node.tag === "section");
    expect(panels.find((node) => node.attributes.get("aria-label") === "Changes")?.hidden).toBe(
        true,
    );
    expect(
        panels.find((node) => node.attributes.get("aria-label") === "Pull requests")?.hidden,
    ).toBe(false);
    expect(
        panels.find((node) => node.attributes.get("aria-label") === "Synchronization")?.hidden,
    ).toBe(false);
    const status = host.all().find((node) => node.textContent === "Review required");
    expect(status?.parent?.className).toBe("git-pr-meta");
    expect(host.querySelector(".git-pr-open")?.attributes.get("aria-expanded")).toBe("false");
    expect(host.querySelector(".git-pr-state")?.textContent).toBe("Draft");
    expect(host.querySelector(".git-review-link")?.tag).toBe("a");
    expect(field("Title").focus).toHaveBeenCalled();
    dispose?.();
});

it("keeps provider actions in the console even when the host supplies a popup viewer", async () => {
    const openReview = vi.fn();
    workspaces.connection.mockReturnValue({ openReview, allowDraftPr: false });
    const { state } = provider("a");
    const origin = state.origin;
    const first = origin?.pullRequests[0];
    if (!origin || !first) throw new Error("Missing test pull request");
    origin.pullRequests.push({ ...first, number: 8, draft: false });
    origin.capabilities = ["createPr", "reviewPr", "mergePr"];
    origin.mergeMethods = ["squash"];
    const dispose = await mount();
    try {
        await openPullRequests();
        expand("pr:8");
        const selected = host.querySelector('[data-git-focus="pr:8"]');
        expect(selected?.attributes.get("aria-expanded")).toBe("true");
        expect(host.querySelector(".git-pr-open")?.attributes.get("aria-expanded")).toBe("false");
        expect(host.querySelector(".git-pr-review")).toBeDefined();
        expect(host.querySelector('[data-git-focus="Merge method"]')).toBeUndefined();
        expect(button("Merge pull request").disabled).toBe(false);
        expect(host.all().some((node) => node.dataset.gitFocus === "Review changes")).toBe(false);
        button("Create pull request").onclick?.(new Event("click"));
        expect(host.querySelector(".git-checkbox")).toBeUndefined();
        expect(openReview).not.toHaveBeenCalled();
    } finally {
        workspaces.connection.mockReset();
        dispose?.();
    }
});

it("opens an isolated branch workspace without switching the mounted repository", async () => {
    const a = provider("a");
    const dispose = await mount();
    const branch = host.querySelector(".git-branches select");
    if (!branch) throw new Error("Missing branch selector");
    branch.value = "feature";
    branch.onchange?.(new Event("change"));
    await vi.waitFor(() =>
        expect(workspaces.openBranch).toHaveBeenCalledWith("feature", false, "a", undefined),
    );
    expect(a.request).toHaveBeenCalledTimes(1);
    dispose?.();
});

it("shows merged PRs without merge actions and hides unsupported stash controls", async () => {
    const value = state();
    value.localCapabilities = ["stage", "unstage", "commit"];
    const pr = value.origin?.pullRequests[0];
    if (pr) pr.state = "merged";
    provider("a", value);
    const dispose = await mount();
    expect(host.querySelector(".git-stash")).toBeUndefined();
    await openPullRequests();
    const filter = button("Pull request state");
    filter.value = "merged";
    filter.onchange?.(new Event("change"));
    expand("pr:7");
    expect(host.querySelector(".git-pr-state")?.textContent).toBe("Merged");
    expect(host.querySelector(".git-pr-edit")).toBeUndefined();
    expect(
        host.all().some((node) => node.attributes.get("aria-label") === "Merge pull request"),
    ).toBe(false);
    dispose?.();
});

it("uses Commit by default on main and retains an explicit combined action", async () => {
    const a = provider("a");
    a.state.branchSync = { project: "docs", defaultBranch: "main", pull: true, push: true };
    const dispose = await mount();
    type(field("Commit message"), "Keep on this device");
    expect(button("Commit and push")).toBeDefined();
    host.querySelector(".git-commit")?.onsubmit?.(new Event("submit"));
    await vi.waitFor(() => expect(field("Commit message").value).toBe(""));
    expect(a.request.mock.calls.some(([, input]) => input.action === "push")).toBe(false);
    dispose?.();
});

it("reuses an expanded patch during filtering and waits for the next version before replacing it", async () => {
    const a = provider("a");
    const dispose = await mount();
    let finish!: (value: { diff: string }) => void;
    const diff = vi
        .fn()
        .mockResolvedValueOnce({ diff: "First" })
        .mockReturnValueOnce(
            new Promise((resolve) => {
                finish = resolve;
            }),
        );
    a.request.mockImplementation(async (_op, input) =>
        input.action === "diff" ? diff() : { ...a.state, version: "next" },
    );
    host.querySelector(".git-file-open")?.onclick?.(new Event("click"));
    const first = () => host.querySelector(".git-diff");
    await vi.waitFor(() => expect(first()).toBeDefined());
    const previous = first();
    type(button("Filter by path"), "g");
    type(button("Filter by path"), "gu");
    type(button("Filter by path"), "");
    expect(first()).toBe(previous);
    expect(diff).toHaveBeenCalledOnce();
    window.dispatchEvent(new Event("focus"));
    await vi.waitFor(() => expect(diff).toHaveBeenCalledTimes(2));
    expect(first()).toBe(previous);
    finish({ diff: "Updated" });
    await vi.waitFor(() => expect(first()?.children[0]?.textContent).toBe("Updated\n"));
    dispose?.();
});

it("lets a stage action overtake a slow PR listing and ignores the older snapshot", async () => {
    const a = provider("a");
    const dispose = await mount();
    let finish!: (value: GitState) => void;
    const listing = new Promise<GitState>((resolve) => {
        finish = resolve;
    });
    let staged!: () => void;
    const write = new Promise<void>((resolve) => {
        staged = resolve;
    });
    a.request.mockImplementation(async (_op, input) => {
        if (input.action === "unstage") {
            await write;
            return { ok: true };
        }
        if (input.includePullRequests) return listing;
        return {
            ...a.state,
            version: "after",
            changes: [{ path: "guide.md", index: " ", worktree: "M" }],
        };
    });
    const tab = (name: string) =>
        host
            .all()
            .find((node) => node.dataset.gitView === name)
            ?.onclick?.(new Event("click"));
    tab("pull-requests");
    tab("changes");
    const message = field("Commit message");
    host.all()
        .find((node) => node.dataset.gitFocus === "stage:guide.md")
        ?.onclick?.(new Event("click"));
    await vi.waitFor(() =>
        expect(a.request).toHaveBeenCalledWith(
            "git",
            expect.objectContaining({ action: "unstage" }),
        ),
    );
    expect(host.querySelector(".git-controls")?.disabled).toBe(false);
    type(message, "Draft while staging");
    staged();
    const group = () => host.querySelector(".git-group")?.dataset.group;
    await vi.waitFor(() => expect(group()).toBe("unstaged"));
    finish(a.state);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(group()).toBe("unstaged");
    expect(field("Commit message")).toBe(message);
    expect(message.value).toBe("Draft while staging");
    dispose?.();
});
