import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { parse } from "yaml";
import { fileDocumentId } from "../core/files.js";
import { checkSite } from "./check.js";
import { compileDraft, compileSite } from "./compile.js";
import {
    previewSidebarRemoval,
    removeSidebarEntry,
    reviewSidebarRemoval,
} from "./sidebar-removal.js";

const roots: string[] = [];
afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
const setup = () => {
    const root = mkdtempSync(join(tmpdir(), "dooc-remove-"));
    roots.push(root);
    for (const name of ["home", "parent", "child", "deep", "last"])
        writeFileSync(join(root, `${name}.md`), `${name}\n`);
    mkdirSync(join(root, "icons"));
    writeFileSync(join(root, "icons", "shared.svg"), '<svg viewBox="0 0 4 4"/>');
    writeFileSync(
        join(root, "dooc.yaml"),
        "# Keep this comment\nsystem: {accent_color: '#128868'}\ndocument:\n  title: Home\n  url: home.md\n  children:\n    - document: {url: parent.md, icon: icons/shared.svg, children: [{document: {url: child.md, children: [{document: {url: deep.md}}]}}]}\n    - document: {url: last.md, icon: icons/shared.svg}\n",
    );
    return root;
};
it("promotes surviving pages and deletes only the chosen sources in a mixed tree", () => {
    const root = setup();
    const id = fileDocumentId("parent.md");
    const preview = previewSidebarRemoval(root, id);
    if ("error" in preview) throw Error(preview.error);
    expect(preview.pages.map((page) => page.parent)).toEqual([
        undefined,
        id,
        fileDocumentId("child.md"),
    ]);
    for (const selected of [[], [fileDocumentId("last.md")]])
        expect(removeSidebarEntry(root, id, { selected, files: "keep" })).toMatchObject({
            status: 400,
        });
    const result = removeSidebarEntry(root, id, {
        selected: [id, fileDocumentId("deep.md")],
        files: ["deep.md"],
        revision: preview.revision,
    });
    expect(result).toMatchObject({
        removed: { files: ["deep.md"] },
        moved: { "/parent/child": "/child" },
    });
    expect(existsSync(join(root, "parent.md"))).toBe(true);
    expect(existsSync(join(root, "deep.md"))).toBe(false);
    expect(
        parse(readFileSync(join(root, "dooc.yaml"), "utf8")).document.children[0].document.url,
    ).toBe("child.md");
});
it("keeps links to a retained Markdown file and validates its headings and availability", () => {
    const root = setup();
    writeFileSync(join(root, "parent.md"), "# Introduction\n");
    writeFileSync(join(root, "last.md"), "[Read](parent.md#introduction)\n");
    const id = fileDocumentId("parent.md");
    expect(removeSidebarEntry(root, id, { children: "promote", files: "keep" })).toMatchObject({
        removed: { files: [] },
    });
    const site = compileSite(root);
    expect(site.errors).toEqual([]);
    expect(checkSite(root, { only: ["render"] }).summary.errors).toBe(0);
    const draft = (url: string) =>
        compileDraft({ root, docs: site.docs, figures: new Map() }, "last.md", `[Read](${url})`)
            .source.errors;
    expect(draft("parent.md#introduction")).toEqual([]);
    expect(draft("parent.md#absent")).toContain(
        'Document link "parent.md#absent" refers to a missing heading',
    );
    writeFileSync(join(root, ".gitignore"), "parent.md\n");
    expect(draft("parent.md")).toContain(
        'Document link "parent.md" is unresolved (check the file path)',
    );
    rmSync(join(root, "parent.md"));
    expect(compileSite(root).errors.join()).toContain(
        'Document link "parent.md#introduction" is unresolved',
    );
});

it.each([
    "promote",
    "remove",
] as const)("removes a sidebar parent with child mode %s and independent file handling", (children) => {
    for (const files of ["keep", "delete"] as const) {
        const root = setup();
        const id = fileDocumentId("parent.md");
        const preview = previewSidebarRemoval(root, id);
        if ("error" in preview) throw Error(preview.error);
        expect(preview.hasChildren).toBe(true);
        expect(preview.branch.files).toEqual(["parent.md", "child.md", "deep.md"]);
        const result = removeSidebarEntry(root, id, {
            children,
            files,
            revision: preview.revision,
        });
        expect(result).not.toHaveProperty("error");
        const raw = readFileSync(join(root, "dooc.yaml"), "utf8");
        expect(raw).toContain("# Keep this comment");
        expect(parse(raw).system.accent_color).toBe("#128868");
        expect(
            parse(raw).document.children.map(
                (entry: { document: { url: string } }) => entry.document.url,
            ),
        ).toEqual(children === "promote" ? ["child.md", "last.md"] : ["last.md"]);
        expect(existsSync(join(root, "parent.md"))).toBe(files === "keep");
        expect(existsSync(join(root, "deep.md"))).toBe(children === "promote" || files === "keep");
        expect(existsSync(join(root, "icons/shared.svg"))).toBe(true);
    }
});
it("checks the reviewed revision and surviving references before deleting anything", () => {
    const root = setup();
    const id = fileDocumentId("parent.md");
    const plan = previewSidebarRemoval(root, id);
    if ("error" in plan) throw Error(plan.error);
    writeFileSync(join(root, "parent.md"), "Changed externally\n");
    expect(
        removeSidebarEntry(root, id, {
            children: "remove",
            files: "delete",
            revision: plan.revision,
        }),
    ).toMatchObject({ status: 409 });
    writeFileSync(join(root, "last.md"), "[Child](child.md)\n");
    expect(removeSidebarEntry(root, id, { children: "remove", files: "delete" })).toMatchObject({
        referencedBy: ["last.md"],
    });
    expect(existsSync(join(root, "child.md"))).toBe(true);
    expect(previewSidebarRemoval(root, fileDocumentId("home.md"))).toMatchObject({ status: 409 });
});

it("deletes only checked paths in the reviewed scope and keeps the other sources", () => {
    const root = setup();
    const id = fileDocumentId("parent.md");
    const preview = previewSidebarRemoval(root, id);
    if ("error" in preview) throw Error(preview.error);
    const raw = readFileSync(join(root, "dooc.yaml"), "utf8");
    for (const [children, path] of [
        ["promote", "child.md"],
        ["remove", "last.md"],
        ["remove", "icons/shared.svg"],
        ["remove", "../parent.md"],
    ] as const) {
        expect(
            removeSidebarEntry(root, id, {
                children,
                files: ["parent.md", path],
                revision: preview.revision,
                force: true,
            }),
        ).toMatchObject({ status: 400 });
        expect(existsSync(join(root, "parent.md"))).toBe(true);
        expect(readFileSync(join(root, "dooc.yaml"), "utf8")).toBe(raw);
    }
    writeFileSync(join(root, "last.md"), "[Parent](parent.md)");
    expect(
        removeSidebarEntry(root, id, {
            children: "remove",
            files: ["deep.md", "deep.md"],
            revision: preview.revision,
        }),
    ).not.toHaveProperty("error");
    expect(existsSync(join(root, "deep.md"))).toBe(false);
    for (const file of ["parent.md", "child.md", "last.md", "icons/shared.svg"])
        expect(existsSync(join(root, file))).toBe(true);
});

it("accepts a structural revision only when every file stays on disk", () => {
    const root = setup();
    const id = fileDocumentId("parent.md");
    const preview = previewSidebarRemoval(root, id);
    if ("error" in preview) throw Error(preview.error);
    writeFileSync(join(root, "parent.md"), "New draft\n");
    for (const revision of [preview.structure, preview.revision])
        expect(
            removeSidebarEntry(root, id, { children: "promote", files: ["parent.md"], revision }),
        ).toMatchObject({ status: 409 });
    expect(
        removeSidebarEntry(root, id, {
            children: "promote",
            files: [],
            revision: preview.structure,
        }),
    ).not.toHaveProperty("error");
    expect(readFileSync(join(root, "parent.md"), "utf8")).toBe("New draft\n");
});

it("reviews counted operations without writes and rejects a changed confirmation", () => {
    const root = setup();
    const parent = fileDocumentId("parent.md");
    const deep = fileDocumentId("deep.md");
    const tree = previewSidebarRemoval(root, parent);
    if ("error" in tree) throw Error(tree.error);
    const input = {
        selected: [parent, deep],
        files: ["deep.md", "deep.md"],
        revision: tree.structure,
    };
    writeFileSync(join(root, "deep.md"), "Saved before the review\n");
    writeFileSync(join(root, "last.md"), "[Deep](deep.md)\n");
    const changes = new Set(["deep.md", "last.md"]);
    const review = reviewSidebarRemoval(root, parent, input, changes);
    if ("error" in review) throw Error(review.error);
    expect(review.summary).toEqual({
        files: {
            count: 1,
            paths: ["deep.md"],
            uncommittedChanges: { count: 1, paths: ["deep.md"] },
        },
        references: { count: 1, entries: [{ id: parent, title: "parent", path: "/parent" }] },
        referencedBy: { count: 1, paths: ["last.md"] },
    });
    const confirmation = { ...input, revision: review.revision, confirmation: review.confirmation };
    expect(removeSidebarEntry(root, parent, confirmation, new Set())).toMatchObject({
        status: 409,
    });
    writeFileSync(join(root, "child.md"), "[Deep](deep.md)\n");
    expect(removeSidebarEntry(root, parent, confirmation, changes)).toMatchObject({ status: 409 });
    writeFileSync(join(root, "child.md"), "child\n");
    writeFileSync(join(root, "deep.md"), "Changed after review\n");
    expect(removeSidebarEntry(root, parent, confirmation, changes)).toMatchObject({ status: 409 });
    expect(existsSync(join(root, "deep.md"))).toBe(true);
    writeFileSync(join(root, "deep.md"), "Saved before the review\n");
    expect(removeSidebarEntry(root, parent, confirmation, changes)).toMatchObject({
        summary: review.summary,
        removed: { files: ["deep.md"] },
        danglingRefs: 1,
    });
    expect(existsSync(join(root, "deep.md"))).toBe(false);
    expect(existsSync(join(root, "parent.md"))).toBe(true);
});
