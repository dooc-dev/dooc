import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import * as compiler from "../../engine/src/compiler/compile.js";
import * as collections from "../../engine/src/compiler/format-collections.js";
import * as icons from "../../engine/src/compiler/icons.js";
import { fileDocumentId } from "../../engine/src/core/files.js";
import * as versions from "./document-versions.js";
import { git } from "./git.js";
import { nodeWorkspaceOperations } from "./workspace-server.js";

const roots: string[] = [];
afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
const fixture = () => {
    const root = mkdtempSync(join(tmpdir(), "dooc-workspace-ux-"));
    roots.push(root);
    mkdirSync(join(root, "content"));
    writeFileSync(
        join(root, "dooc.yaml"),
        "document:\n  title: Handbook\n  url: content/home.md\n  children:\n    - document: { title: Guide, url: content/guide.md }\n    - document: { title: Website, url: 'https://example.com/' }\n",
    );
    writeFileSync(join(root, "content/home.md"), "Home.\n");
    writeFileSync(join(root, "content/guide.md"), "Guide.\n");
    return root;
};
const get = (url: string) => ({ url, method: "GET", headers: {}, body: "" });

it.each([
    "eng",
    "jpn",
])("previews, saves and reloads a %s draft without resolving other pages' collections", async (language) => {
    const root = fixture();
    writeFileSync(join(root, "content/home.md"), "# Home\n\n![](format/termth)\n");
    writeFileSync(join(root, "note.txt"), "Saved note");
    writeFileSync(
        join(root, "map.svg"),
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><circle r="4"/></svg>',
    );
    const scan = vi.spyOn(collections, "readFormatCollection");
    const manager = await nodeWorkspaceOperations(join(root, "dooc.yaml"));
    const request = async (url: string, input?: object) => {
        const req = { ...get(url), headers: { "x-docs-language": language } };
        const result = (await manager.ops.http?.(
            input ? { ...req, method: "POST", body: JSON.stringify(input) } : req,
            { local: true },
        )) as { status: number; body: string };
        expect(result.status).toBe(200);
        return JSON.parse(result.body);
    };
    try {
        const { boot } = await request("/api/page?route=/guide");
        const { file, baseRaw } = boot;
        const body = "[Home](content/home.md#home)\n\n![Map](map.svg)\n\n![](note.txt)\n";
        const input = { file, body, baseRaw, textfiles: { "note.txt": "Unsaved note" } };
        const preview = await request("/api/render", input);
        expect(preview.errors).toEqual([]);
        expect(preview.html).toContain("Unsaved note");
        expect(preview.html).toContain("<iframe");
        const disk = () => request(`/api/doc?file=${encodeURIComponent(file)}`);
        expect((await disk()).raw).toBe(baseRaw);
        const invalid = await request("/api/render", {
            ...input,
            body: "[Bad](content/home.md#missing)",
        });
        expect(invalid.errors.join()).toContain("missing heading");
        expect(await request("/api/save", input)).toMatchObject({
            saved: true,
            conflict: false,
            errors: [],
            html: expect.stringContaining("Unsaved note"),
        });
        expect((await disk()).html).toContain("Saved note");
        const saved = language === "eng" ? "content/guide.md" : "locales/jpn/content/guide.md";
        expect(readFileSync(join(root, saved), "utf8")).toBe(body);
        if (language !== "eng")
            expect(readFileSync(join(root, "content/guide.md"), "utf8")).toBe(baseRaw);
        expect(await request("/api/save", input)).toMatchObject({
            saved: false,
            conflict: true,
            raw: body,
        });
        expect(scan).not.toHaveBeenCalled();
        await request("/api/editor-issues");
        expect(scan).toHaveBeenCalledOnce();
    } finally {
        manager.close();
    }
});

it("does not queue live previews or saves behind version history", async () => {
    const root = fixture();
    const create = versions.createDocumentVersions;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
        release = resolve;
    });
    const catalog = vi.fn(async () => {
        await gate;
        return { rows: [] };
    });
    vi.spyOn(versions, "createDocumentVersions").mockImplementation((...args) => ({
        ...create(...args),
        catalog,
    }));
    const manager = await nodeWorkspaceOperations(join(root, "dooc.yaml"));
    const session = { local: true };
    const history = manager.ops.versions?.({ action: "list" }, session);
    try {
        await vi.waitFor(() => expect(catalog).toHaveBeenCalledOnce());
        const file = `${fileDocumentId("content/guide.md")}.md`;
        const body = JSON.stringify({ file, baseRaw: "Guide.\n", body: "Updated" });
        const requests = ["/api/render", "/api/save"].map((url) =>
            manager.ops.http?.({ ...get(url), method: "POST", body }, session),
        );
        await vi.waitFor(() =>
            expect(readFileSync(join(root, "content/guide.md"), "utf8")).toBe("Updated\n"),
        );
        expect(await Promise.all(requests)).toMatchObject([{ status: 200 }, { status: 200 }]);
    } finally {
        release();
        await history;
        manager.close();
    }
});

it.each([
    false,
    true,
])("builds navigation before document bodies (readOnly=%s)", async (readOnly) => {
    const root = fixture();
    const pageIcons = vi.spyOn(icons, "loadIcons");
    const siteIcons = vi.spyOn(icons, "siteIconAssets");
    const create = compiler.createCompiler;
    const compile = vi.fn();
    vi.spyOn(compiler, "createCompiler").mockImplementation((...args) => {
        const actual = create(...args);
        return {
            compile: (ids) => {
                compile(ids);
                return actual.compile(ids);
            },
        };
    });
    const manager = await nodeWorkspaceOperations(
        join(root, "dooc.yaml"),
        undefined,
        undefined,
        readOnly,
    );
    try {
        const startup = async (step: string) => {
            const response = (await manager.ops.http?.(
                get(`/api/nav?route=%2Fguide&startup=${step}`),
                { local: true },
            )) as { status: number; body: string };
            expect(response.status).toBe(200);
            return JSON.parse(response.body);
        };
        const outline = await startup("outline");
        expect(outline).toMatchObject({ siteTitle: "Handbook", resource: false });
        expect(outline).not.toHaveProperty("pageTitle");
        expect(outline).not.toHaveProperty("markdown");
        expect(outline.html).toContain('href="/guide?');
        expect(pageIcons).not.toHaveBeenCalled();
        expect(siteIcons).not.toHaveBeenCalled();
        await startup("icons");
        expect(pageIcons).toHaveBeenCalledOnce();
        expect(siteIcons).toHaveBeenCalledOnce();
        for (const paragraphs of [1, 1000]) {
            writeFileSync(
                join(root, "content/guide.md"),
                "Changed **paragraph**.\n\n".repeat(paragraphs),
            );
            const response = (await manager.ops.http?.(get("/api/nav"), { local: true })) as {
                status: number;
                body: string;
            };
            expect(response.status).toBe(200);
            const data = JSON.parse(response.body);
            expect(data.siteTitle).toBe("Handbook");
            expect(data.html).toContain('href="/guide?');
            expect(data.html).toContain('data-jump-url="https://example.com/"');
            expect(data.html).toContain("Guide");
        }
        writeFileSync(join(root, "content/diagram.html"), "<p>Standalone diagram</p>");
        for (const [url, status] of [
            ["/api/figure-preview?file=content%2Fdiagram.html", 200],
            ["/api/figure-preview?file=content%2Fguide.md", 404],
            ["/api/frame-policy?url=https://unlisted.example/", 404],
        ] as const) {
            const response = await manager.ops.http?.(get(url), { local: true });
            expect(response).toMatchObject({ status });
        }
        expect(compile).not.toHaveBeenCalled();
        await manager.ops.http?.(get("/guide"), { local: true });
        expect(compile).toHaveBeenCalledWith(new Set([fileDocumentId("content/guide.md")]));
    } finally {
        manager.close();
    }
});

it("lets navigation pass a remote Git read, keeps writes ordered and skips canceled queued reads", async () => {
    const root = fixture();
    await git(root, ["init", "-b", "main"]);
    await git(root, ["config", "user.name", "Test"]);
    await git(root, ["config", "user.email", "test@example.com"]);
    await git(root, ["add", "."]);
    await git(root, ["commit", "-m", "Fixture"]);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
        release = resolve;
    });
    const read = vi.fn(async () => {
        await gate;
        return { url: "", defaultBranch: "main", pullRequests: [] };
    });
    vi.stubGlobal("__doocUxOriginRead", read);
    const config = join(root, "reader.mjs");
    writeFileSync(
        config,
        "export default { plugins: [], gitOrigin: { name: 'Test origin', capabilities: [], read: () => globalThis.__doocUxOriginRead(), async execute() {} } };\n",
    );
    const manager = await nodeWorkspaceOperations(join(root, "dooc.yaml"), config);
    const session = { local: true };
    try {
        const remote = manager.ops.git?.({ action: "read" }, session);
        await vi.waitFor(() => expect(read).toHaveBeenCalledOnce());
        let response: { status: number } | undefined;
        const navigation = Promise.resolve(manager.ops.http?.(get("/api/nav"), session)).then(
            (value) => {
                response = value as { status: number };
            },
        );
        await vi.waitFor(() => expect(response?.status).toBe(200));
        await navigation;
        let written = false;
        const write = Promise.resolve(
            manager.ops.files?.({ action: "upload", name: "after.txt", data: "YWZ0ZXI=" }, session),
        ).then((value) => {
            written = true;
            return value as { file: string };
        });
        const controller = new AbortController();
        const canceled = Promise.resolve(
            manager.ops.http?.(get("/api/page?route=/guide"), session, controller.signal),
        );
        const rejection = expect(canceled).rejects.toMatchObject({ name: "AbortError" });
        controller.abort();
        await Promise.resolve();
        expect(written).toBe(false);
        release();
        await remote;
        const uploaded = await write;
        await rejection;
        expect(readFileSync(join(root, uploaded.file), "utf8")).toBe("after");
    } finally {
        release();
        manager.close();
    }
});
