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
    const review = diffHtml(report, before, after);
    expect(review).toContain("Content-Security-Policy");
    expect(review).toContain('<span data-state="modified"><b>Updated</b> 2</span>');
    expect(review).toContain('<span data-state="renamed"><b>Renamed</b> 1</span>');
    expect(review).toContain(
        '<span title="Lines added">+1</span><span title="Lines deleted">−1</span>',
    );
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
    expect(only).toContain('<mark data-line="9"><span class="edit">Old</span> wording</mark>');
    expect(only).toContain('<mark data-line="9"><span class="edit">New</span> wording</mark>');
    expect(only).toContain("### Scope");
    expect(only).toContain("## Details");
    expect(only).toContain("- Parent");
    expect(only).toContain('<p data-line="3" data-context>Unrelated introduction.</p>');
    expect(only).toContain('<p data-line="11" data-context>Unchanged sibling</p>');
    expect(only).toContain('<p data-line="17" data-context>Unrelated appendix text.</p>');
    expect(only).toContain('class="expand"');
    expect(all).toContain("Unrelated appendix text.");
    expect(all).toContain(
        '<div class="removed-block" data-line="19"><del class="edit">Retired paragraph.',
    );
    expect(all).toMatch(/name="representation-page-\d+" value="native"/);
    expect(only).toContain('aria-label="Absent after this change."></section>');
    expect(only).toContain('aria-label="Absent before this change."></section>');
    expect(only).toContain('<p data-line="1"><span class="edit">New content</span></p>');
    expect(only).toContain('<p data-line="1"><span class="edit">Removed content</span></p>');
    expect(only).not.toContain('class="source-path"');
    const switches = [...only.matchAll(/name="(representation-page-\d+)" value="native"/g)];
    expect(new Set(switches.map((match) => match[1])).size).toBe(4);
    expect(only).not.toContain('name="representation-report"');
    expect(only).toContain('</small></div><details class="inventory">');
    expect(only).toContain('value="native">Editor</label>');
    expect(only).toContain('value="preview" checked>Reader</label>');
    expect(only).not.toMatch(/>(Preview|Native)<\/label>/);
    expect(only.match(/class="frame-label"/g)).toHaveLength(
        only.match(/class="page-head"/g)?.length ?? 0,
    );
    expect(only).not.toMatch(/Unchanged chapter sentinel|<script>/);
    expect(only).toContain('class="page-group"');
    expect(only).toContain('aria-label="Book / First group / Updated title"');
    expect(only).toContain('<span data-state="added"><b>Created</b> 1</span>');
    expect(only).toContain('<span data-state="deleted"><b>Deleted</b> 1</span>');
    const title = only.match(
        /<h2 class="path" title="Book \/ First group \/ Updated title".*?<\/h2>/,
    )?.[0];
    expect(title).toContain("<span>Book</span>");
    expect(title).toContain('class="path-middle"');
    expect(title).toContain("<span>First group</span>");
    expect(title).toContain("<span>Updated title</span>");
    expect(only).not.toContain('<span class="state">');
    expect(only).toContain('class="inventory"');
    expect(all).toContain("Unchanged chapter sentinel");
    expect(all).toContain("Removed content");
    expect(all).toContain(">Nested</h1>");
    for (const html of [only, all]) {
        const main = html.slice(html.indexOf("<main>"));
        expect(main).toMatch(
            /class="inventory-list"><a [^>]+><b>Updated<\/b><code>book\.dooc\.yaml/,
        );
        expect(main).toMatch(/<\/details><\/header><section class="page file-card initial"/);
        expect(main.match(/book\.dooc\.yaml<\/h2>/g)).toHaveLength(1);
        expect(main.indexOf("book.dooc.yaml</h2>")).toBeLessThan(main.indexOf("Updated title"));
        expect(html).not.toContain("<script>");
        expect(html).not.toContain('class="side-head"');
        expect(html).toContain('Undeclared dependency edition <span class="edit">B</span>');
        expect(html).toContain('class="caption">Reference</span>');
        expect(html).not.toContain("Reference <code>example.txt</code>");
        expect(html).toContain("notes.md · L1");
    }
});

it("groups declared icons from either revision with pages ahead of embedded files", async () => {
    const old = setup();
    const current = setup();
    for (const root of [old, current]) {
        const icon = root === old ? "old.svg" : "new.svg";
        writeFileSync(join(root, "book.dooc.yaml"), `document: {url: intro.md, icon: ${icon}}\n`);
        writeFileSync(join(root, icon), `<svg><title>${icon}</title></svg>`);
        writeFileSync(join(root, "intro.md"), `![Data](data.csv)\n\n![Icon](${icon})\n`);
        writeFileSync(join(root, "data.csv"), root === old ? "1" : "2");
    }
    const { report, before, after } = await readDocumentComparison(
        current,
        { selector: "prior", revision: "prior" },
        { selector: "current", revision: "current" },
        async () => old,
    );
    const only = diffHtml(report, before, after);
    const [config, direct, indirect] = only.split('<h2 class="files-head">');
    expect(config).toContain("book.dooc.yaml</h2>");
    expect(direct).toMatch(/^Directly referenced files<\/h2>/);
    expect(direct).toContain('name="representation-page-1"');
    expect(direct?.match(/name="representation-file-\d+" value="native"/g)).toHaveLength(2);
    for (const icon of ["old.svg", "new.svg"]) {
        expect(direct).toContain(`${icon}</h2>`);
        expect(indirect).not.toContain(icon);
    }
    expect(indirect).toMatch(/^Files without a direct reference<\/h2>/);
    expect(indirect).toContain("data.csv</h2>");
    expect(indirect).not.toContain('value="native"');
    expect(config).toMatch(/<code>old\.svg<\/code>.*<code>data\.csv<\/code>/);
});

it("shows both paths once in the shared heading when a page changes its source", async () => {
    const old = setup();
    const current = setup();
    renameSync(join(current, "intro.md"), join(current, "guide.md"));
    for (const [root, file] of [
        [old, "intro.md"],
        [current, "guide.md"],
    ] as const)
        writeFileSync(join(root, "book.dooc.yaml"), `document: {title: Guide, url: ${file}}\n`);
    const { report, before, after } = await readDocumentComparison(
        current,
        { selector: "prior", revision: "prior" },
        { selector: "current", revision: "current" },
        async () => old,
    );
    const html = diffHtml(report, before, after);
    const group =
        html.split('<div class="page-group">')[1]?.split('<h2 class="files-head">')[0] ?? "";
    expect(group).toContain('<small class="source-path">intro.md → guide.md</small>');
    expect(group.match(/\.md/g)).toHaveLength(2);
});

it("marks the same characters in Markdown and source without changing links or formatting", async () => {
    const old = setup();
    const current = setup();
    for (const [root, time] of [
        [old, "20"],
        [current, "18"],
    ] as const) {
        writeFileSync(
            join(root, "intro.md"),
            [
                `# Route ${time}`,
                "",
                `Leave at **20:00**, return at **${time}:00**.`,
                "",
                `> Line *${time}*`,
                "",
                `- [Trip ${time}](notes.md)`,
                "",
                "| Time | Price |",
                "| --- | --- |",
                `| 20:00 | \`${time}\` |`,
                "",
                "```js",
                `const hour = ${time};`,
                "```",
                "",
                `Check \`<${time}>\`.`,
                "",
                "No changes here.",
                "",
            ].join("\n"),
        );
        writeFileSync(join(root, "notes.md"), `Trip ${time}`);
    }
    const { report, before, after } = await readDocumentComparison(
        current,
        { selector: "old", revision: "prior" },
        { selector: "current", revision: "current" },
        async () => old,
    );
    const only = diffHtml(report, before, after);
    const all = diffHtml(report, before, after, "all");
    for (const [time, side] of [
        ["20", "before"],
        ["18", "after"],
    ]) {
        const mark = `<span class="edit">${time}</span>`;
        expect(only).toContain(`>Route ${mark}</h1>`);
        expect(only).toContain(`<strong>20:00</strong>, return at <strong>${mark}:00</strong>`);
        expect(only).toContain(`Line <em>${mark}</em>`);
        expect(only).toContain(`<a href="#page-2-${side}">Trip ${mark}</a>`);
        expect(only).toContain(`<td>20:00</td><td><code>${mark}</code></td>`);
        expect(only).toContain(`<code><mark data-line="14">const hour = ${mark};</mark></code>`);
        expect(only).toContain(`<code>&lt;${mark}&gt;</code>`);
        expect(only).toContain(
            `<mark data-line="3">Leave at **20:00**, return at **${mark}:00**.</mark>`,
        );
    }
    expect(only).toContain('<p data-line="19" data-context>No changes here.</p>');
    expect(only).toContain('<tr data-line="9"><th>Time</th>');
    expect(only).toContain('<tr data-line="11" data-changed><td>20:00</td>');
    expect(all).toContain('return at <strong><span class="edit">18</span>:00</strong>');
    expect(all).toContain("No changes here.");
});

it("retains deleted words and paragraphs alongside a replacement in the complete document", async () => {
    const old = setup();
    const current = setup();
    writeFileSync(
        join(old, "intro.md"),
        "Start at **20:00**.\n\nCall first.\n\nEnd.\n\nGet the blue bike.",
    );
    writeFileSync(join(current, "intro.md"), "Start at **18:00**.\n\nEnd.\n\nGet the bike.");
    const { report, before, after } = await readDocumentComparison(
        current,
        { selector: "old", revision: "old" },
        { selector: "current", revision: "current" },
        async () => old,
    );
    const all = diffHtml(report, before, after, "all");
    expect(all).toContain('<div class="removed-block" data-line="3"><del class="edit">Call first.');
    expect(all).toContain('<span data-line="3"><del class="edit">Call first.</del></span>');
    expect(all).toContain('Get the <del class="edit">blue </del>bike.');
    const only = diffHtml(report, before, after);
    expect(only).toContain('Get the <span class="edit">blue </span>bike.');
    expect(only).not.toContain('<del class="edit">');
});

it("marks whole lines inline while keeping adjacent text and emphasis intact", async () => {
    const old = setup();
    const current = setup();
    writeFileSync(
        join(old, "intro.md"),
        "Same first line\nCall **before** leaving.\nSame last line\n",
    );
    writeFileSync(join(current, "intro.md"), "Same first line\nSame last line\n");
    writeFileSync(join(current, "notes.md"), "Notes\n\nArrive **early**.\n");
    const { report, before, after } = await readDocumentComparison(
        current,
        { selector: "prior", revision: "prior" },
        { selector: "current", revision: "current" },
        async () => old,
    );
    const html = diffHtml(report, before, after, "only", "jpn");
    expect(html).toContain('value="native">エディター</label>');
    expect(html).toContain('value="preview" checked>リーダー</label>');
    expect(html).toContain('<strong><span class="edit">before</span></strong>');
    expect(html).toContain('<strong><span class="edit">early</span></strong>');
    expect(html).toContain(
        '<mark data-line="2"><span class="edit">Call **before** leaving.</span></mark>',
    );
    expect(html).toContain(
        '<mark data-line="3"><span class="edit">Arrive **early**.</span></mark>',
    );
    expect(html).not.toContain('<span class="edit">Same');
    expect(html).not.toContain("book.dooc.yaml</h2>");
});

it("does not interleave fragments of an old spelling with a rewritten word", async () => {
    const old = setup();
    const current = setup();
    writeFileSync(join(old, "intro.md"), "Original.\n");
    writeFileSync(join(current, "intro.md"), "Unfinished text.\n");
    const { report, before, after } = await readDocumentComparison(
        current,
        { selector: "old", revision: "prior" },
        { selector: "current", revision: "current" },
        async () => old,
    );
    const all = diffHtml(report, before, after, "all");
    expect(all).toContain('<span class="edit">Unfinished text</span>.');
    expect(all).not.toContain('<del class="edit">gi</del>');
    expect(report.changes[0]?.edits).toContainEqual(expect.objectContaining({ kind: "delete" }));
});

it("reviews a shared input at each Reader location even when no page source changed", async () => {
    const old = setup();
    const current = setup();
    for (const root of [old, current]) {
        writeFileSync(
            join(root, "intro.md"),
            "Unchanged prose.\n\n![Trips](rides.csv#H)\n\n![Selected](rides.csv#L2)\n",
        );
        writeFileSync(join(root, "notes.md"), "![Summary](./rides.csv#H)\n");
        writeFileSync(join(root, "rides.csv"), `Day,Rides\nSat,${root === old ? "250" : "256"}\n`);
    }
    const { report, before, after } = await readDocumentComparison(
        current,
        { selector: "prior", revision: "prior" },
        { selector: "current", revision: "current" },
        async () => old,
    );
    expect(report.changes).toHaveLength(1);
    expect(report.changes[0]?.edits).toMatchObject([
        { kind: "replace", from: { text: "0" }, to: { text: "6" } },
    ]);
    const only = diffHtml(report, before, after);
    const all = diffHtml(report, before, after, "all");
    expect(only).not.toContain("Unchanged prose.");
    expect(only.match(/data-table-mode="header"/g)).toHaveLength(2);
    expect(only.match(/class="usage"/g)).toHaveLength(6);
    expect(only).toContain('class="expand"');
    expect(diffHtml(report, before, after, "only", "jpn")).toContain('<html lang="ja"');
    expect(only).not.toContain('value="native"');
    for (const html of [only, all]) {
        expect(html).not.toContain("No changes.");
        expect(html).toContain('class="page file-card initial" id="file-1"');
        expect(html).not.toContain("Directly referenced files");
        expect(html).toContain("Files without a direct reference");
        expect(html).toContain('href="#file-1" data-state="modified"');
        expect(html.match(/References <b>3<\/b>/g)).toHaveLength(2);
        expect(html.match(/class="locations" data-context/g)).toHaveLength(2);
        expect(html).toContain("intro.md · L3");
        expect(html).toContain("intro.md · L5");
        expect(html).toContain("notes.md · L1");
        expect(html).toContain('data-table-mode="header"');
        expect(html).toContain('<td><span class="edit">256</span></td>');
        expect(html).toContain('<td><span class="edit">250</span></td>');
        expect(html).toContain("<pre>Sat,256</pre>");
        expect(html).toContain('for="expand-file-1"');
        expect(html).not.toContain('name="snapshot-file-1"');
        expect(html).not.toMatch(/>(Before|After)</);
        expect(html).not.toContain('class="source-path">rides.csv');
        expect(html).not.toContain("<script>");
    }
    expect(all).toContain('name="snapshot-page-1-embed-3-1"');
    expect(all).toContain('aria-label="Before" value="old"');
    expect(all).toContain('aria-label="After" value="current" checked');
    expect(all).toContain('href="#page-1-embed-3-1"');
    expect(all).toContain('class="file-link" href="#file-1"');
    expect(all).toContain('id="nav-file-1"');
    expect(all).toContain("Unchanged prose.");
});

it("traces nested resources to old and new pages without following ordinary document links", async () => {
    const old = setup();
    const current = setup();
    for (const root of [old, current]) {
        writeFileSync(join(root, "intro.md"), "![Chart](chart.html)\n");
        writeFileSync(
            join(root, "notes.md"),
            root === old ? "![Full](chart.html)\n" : "[Index](intro.md)\n",
        );
        writeFileSync(
            join(root, "chart.html"),
            '<link rel="stylesheet" href="chart.css"><script>unsafe()</script>',
        );
        writeFileSync(join(root, "chart.css"), '@import "base.css";');
        writeFileSync(
            join(root, "base.css"),
            `@import "chart.css"; body { color: ${root === old ? "red" : "blue"}; }`,
        );
    }
    const { report, before, after } = await readDocumentComparison(
        current,
        { selector: "prior", revision: "prior" },
        { selector: "current", revision: "current" },
        async () => old,
    );
    const html = diffHtml(report, before, after);
    expect(html).toContain("References <b>2</b>");
    expect(html).toContain("References <b>1</b>");
    expect(html).not.toContain("2 → 1");
    expect(html).toContain("notes.md · L1 → chart.html");
    expect(html).toContain("intro.md · L1 → chart.html");
    expect(html).not.toContain("unsafe()");
    expect(html).not.toContain("<script>");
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
