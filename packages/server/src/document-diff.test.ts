import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import {
    type DiffSnapshot,
    readDocumentComparison,
} from "../../engine/src/compiler/document-diff.js";
import { parseManifestText, projectRoot } from "../../engine/src/compiler/manifest.js";
import { prepareStoredVersion } from "../../engine/src/compiler/stored-versions.js";
import { parseVersionConfig } from "../../engine/src/core/document-version.js";
import { diffHtml, diffText } from "../../frontend/src/document-diff-report.js";
import { compareSidebar, type ReviewRow } from "../../workspace/src/document-diff-tree.js";
import { diffCommand } from "./document-diff-cli.js";
import { documentComparison } from "./document-diff-sources.js";
import { createGitHandler } from "./git.js";

const roots: string[] = [];
const setup = () => {
    const directory = mkdtempSync(join(tmpdir(), "dooc-diff-"));
    roots.push(directory);
    const root = join(directory, "book");
    mkdirSync(root);
    writeFileSync(
        join(root, "book.dooc.yaml"),
        "document: {url: intro.md, children: [{document: {url: notes.md}}]}",
    );
    writeFileSync(join(root, "notes.md"), "Notes\n");
    writeFileSync(join(root, "intro.md"), "First\n");
    return projectRoot(join(root, "book.dooc.yaml"));
};
afterEach(() => {
    for (const path of roots.splice(0)) rmSync(path, { recursive: true, force: true });
});

it("compares a named manifest below the Git root using exact committed blobs and saved files", async () => {
    const root = setup();
    const git = (...args: string[]) =>
        execFileSync("git", ["-C", root, ...args], { stdio: "pipe" });
    git("init", "..");
    writeFileSync(join(root, ".gitattributes"), "intro.md export-ignore\n");
    git("add", ".");
    git("-c", "user.name=Test", "-c", "user.email=test@example.org", "commit", "-m", "Before");
    writeFileSync(join(root, "intro.md"), "Second\n");
    renameSync(join(root, "notes.md"), join(root, "todo.md"));
    const manifest = join(root, "book.dooc.yaml");
    writeFileSync(manifest, readFileSync(manifest, "utf8").replace("notes.md", "todo.md"));
    writeFileSync(join(root, "unrelated.md"), "Outside the document graph\n");
    const { report, before, after } = await documentComparison(root, []);
    expect(report.changes.map((change) => [change.kind, change.fromPath, change.toPath])).toEqual([
        ["modified", "book.dooc.yaml", "book.dooc.yaml"],
        ["modified", "intro.md", "intro.md"],
        ["renamed", "notes.md", "todo.md"],
    ]);
    expect(diffText(report, false)).toContain("-First\n+Second");
    expect(diffHtml(report, before, after)).toContain("Content-Security-Policy");
    const handle = createGitHandler(root, () => undefined);
    const { version } = (await handle({ action: "read" })) as { version: string };
    expect(await handle({ action: "diffReport", version })).toBe(diffHtml(report, before, after));
    const destination = join(root, "full.html");
    expect(
        await diffCommand([
            "--project",
            manifest,
            "--format",
            "html",
            "--view",
            "all",
            "--out",
            destination,
        ]),
    ).toBe(0);
    expect(readFileSync(destination, "utf8")).toBe(
        await handle({
            action: "diffReport",
            version: ((await handle({ action: "read" })) as { version: string }).version,
            view: "all",
        }),
    );
    expect(
        await diffCommand([
            "git:HEAD",
            "git:HEAD",
            "--project",
            manifest,
            "--out",
            join(root, "report.json"),
            "--format",
            "json",
            "--exit-code",
        ]),
    ).toBe(0);
    expect(JSON.parse(readFileSync(join(root, "report.json"), "utf8")).changes).toEqual([]);
    await expect(
        diffCommand(["--project", manifest, "--out", join(root, "intro.md")]),
    ).rejects.toThrow("Cannot overwrite");
    expect(
        await diffCommand([
            "--project",
            manifest,
            "--out",
            join(root, "review.txt"),
            "--exit-code",
        ]),
    ).toBe(1);
    await expect(documentComparison(root, ["git:HEAD"])).rejects.toThrow("first parent");
});

it("uses retained baselines outside Git and resolves the predecessor of latest", async () => {
    const root = setup();
    await expect(documentComparison(root, [])).rejects.toThrow("baseline");
    const config = parseVersionConfig({ minor: "hash", patch: "hash" });
    prepareStoredVersion(root, config).commit();
    writeFileSync(join(root, "intro.md"), "Retained second\n");
    prepareStoredVersion(root, config).commit();
    writeFileSync(join(root, "intro.md"), "Unpublished\n");
    const { report } = await documentComparison(root, ["latest"]);
    expect(report.from.revision).toMatch(/^hash-/);
    expect(report.from.revision).not.toBe(report.to.revision);
    expect(report.changes[0]?.hunks[0]?.lines).toContain("+Retained second");
    expect((await documentComparison(root, [])).report.changes[0]?.hunks[0]?.lines).toContain(
        "+Unpublished",
    );
});

it("merges declared titles in sidebar order and only marks genuine reference moves", async () => {
    const old = setup();
    const current = setup();
    const page = (title: string, url: string) => ({ document: { title, url } });
    for (const [root, newer] of [
        [old, false],
        [current, true],
    ] as const) {
        const first = [
            ...(newer ? [page("New", "new.md")] : []),
            page(newer ? "Updated title" : "Earlier title", "intro.md"),
            ...(!newer ? [page("Moved", "move.md"), page("Retired", "retired.md")] : []),
            page("Always available", "notes.md"),
        ];
        const second = newer ? [page("Moved", "move.md")] : [];
        writeFileSync(
            join(root, "book.dooc.yaml"),
            JSON.stringify({
                document: {
                    title: "Book",
                    children: [
                        { document: { title: "First group", children: first } },
                        { document: { title: "Second group", children: second } },
                        page("Appendix", "appendix.dooc.yaml"),
                    ],
                },
            }),
        );
        writeFileSync(join(root, "appendix.dooc.yaml"), "document: {url: appendix.md}\n");
        writeFileSync(join(root, "appendix.md"), "# Nested\n");
        writeFileSync(
            join(root, "intro.md"),
            [
                "# Policy",
                "",
                "Unrelated introduction.",
                "",
                "## Details",
                "",
                "### Scope",
                "",
                newer ? "New wording" : "Old wording",
                "",
                "- Unchanged sibling",
                "- Parent",
                newer ? "  - New item" : "  - Old item",
                "",
                "## Appendix",
                "",
                "Unrelated appendix text.",
                "",
                ...(!newer ? ["Retired paragraph.", ""] : []),
                "<script>literal()</script>",
                "",
            ].join("\n"),
        );
        writeFileSync(
            join(root, "notes.md"),
            "Unchanged chapter sentinel. [Reference](example.txt)\n",
        );
        writeFileSync(
            join(root, "example.txt"),
            newer ? "Undeclared dependency edition B" : "Undeclared dependency edition A",
        );
        writeFileSync(join(root, "move.md"), "Traveling text");
        writeFileSync(
            join(root, newer ? "new.md" : "retired.md"),
            newer ? "New content" : "Removed content",
        );
    }
    const { report, before, after } = await readDocumentComparison(
        current,
        { selector: "prior", revision: "prior" },
        { selector: "current", revision: "current" },
        async () => old,
    );
    const tree = compareSidebar(before, after);
    const states = (row?: ReviewRow) =>
        row?.children.map((child) => [child.current?.title ?? child.old?.title, child.status]);
    expect(states(tree)).toEqual([
        ["First group", "unchanged"],
        ["Second group", "unchanged"],
        ["Appendix", "unchanged"],
    ]);
    expect(states(tree.children[0])).toEqual([
        ["New", "added"],
        ["Updated title", "modified"],
        ["Moved", "moved-from"],
        ["Retired", "deleted"],
        ["Always available", "unchanged"],
    ]);
    expect(states(tree.children[1])).toEqual([["Moved", "moved-to"]]);
    expect(report.changes.some((change) => change.toPath === "example.txt")).toBe(true);
    const only = diffHtml(report, before, after);
    const all = diffHtml(report, before, after, "all");
    expect(only).toContain("<mark>Old wording</mark>");
    expect(only).toContain("<mark>New wording</mark>");
    expect(only).toContain("### Scope");
    expect(only).toContain("## Details");
    expect(only).toContain("- Parent");
    expect(only).not.toMatch(/Unrelated introduction|Unchanged sibling|Unrelated appendix text/);
    expect(all).toContain("Unrelated appendix text.");
    expect(all).toContain('<div class="removed-block"><pre>Retired paragraph.');
    expect(all).toContain('name="representation" value="native"');
    expect(only).toContain("Absent after this change.");
    expect(only).not.toMatch(/Unchanged chapter sentinel|Undeclared dependency edition|<script>/);
    expect(all).toContain("Unchanged chapter sentinel");
    expect(all).toContain("Removed content");
    expect(all).toContain(">Nested</h1>");
    expect(all).not.toMatch(/Undeclared dependency edition|<script>/);
});

it("keeps ambiguous references separate and marks only the displaced sibling on reorder", () => {
    const link = (title: string, url: string) => ({ document: { title, url } });
    const snapshot = (newer: boolean): DiffSnapshot => {
        const a = link("A", "a.md"),
            b = link("B", "b.md"),
            c = link("C", "c.md");
        const shared = link("Reference", "https://example.org/shared");
        const manifest = parseManifestText(
            JSON.stringify({
                document: {
                    title: "Book",
                    children: [
                        {
                            document: {
                                title: "Contents",
                                children: newer ? [b, c, a] : [a, b, c],
                            },
                        },
                        { document: { title: "One", children: newer ? [] : [shared] } },
                        { document: { title: "Two", children: [shared] } },
                        { document: { title: "Three", children: newer ? [shared] : [] } },
                    ],
                },
            }),
        );
        expect(manifest.errors).toEqual([]);
        return { manifest, files: new Map(), contentHash: "" };
    };
    const rows = compareSidebar(snapshot(false), snapshot(true)).children;
    expect(rows[0]?.children.map(({ page, status }) => [page.title, status])).toEqual([
        ["A", "moved-from"],
        ["B", "unchanged"],
        ["C", "unchanged"],
        ["A", "moved-to"],
    ]);
    expect(rows.slice(1).map(({ children }) => children[0]?.status)).toEqual([
        "deleted",
        "unchanged",
        "added",
    ]);
});
