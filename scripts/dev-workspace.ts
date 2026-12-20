import { execFileSync } from "node:child_process";
import { randomInt } from "node:crypto";
import {
    copyFileSync,
    cpSync,
    existsSync,
    lstatSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    realpathSync,
    rmSync,
    symlinkSync,
    watch,
    writeFileSync,
} from "node:fs";
import { devNull, tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parse, parseDocument, stringify } from "yaml";
import { rewriteFileLinks } from "../packages/engine/src/compiler/files.js";
import { addProjectFont } from "../packages/engine/src/compiler/fonts.js";
import { readManifest } from "../packages/engine/src/compiler/manifest.js";
import { textfilePath } from "../packages/engine/src/compiler/textfile.js";
import { flattenTree } from "../packages/engine/src/core/content-metadata.js";
import { FORMAT_TRAITS } from "../packages/engine/src/core/format-collections.js";
import { handbookSources, isHandbookSource } from "../packages/server/src/handbook-sources.js";

const repository = fileURLToPath(new URL("../", import.meta.url));

export const isolatedGitEnv = () =>
    Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")));

export const sourceFiles = (source: string, paths: readonly string[]) =>
    execFileSync(
        "git",
        ["ls-files", "--cached", "--others", "--exclude-standard", "-z", "--", ...paths],
        { cwd: source, env: isolatedGitEnv(), encoding: "utf8" },
    )
        .split("\0")
        .filter(Boolean);

const sourceInputFilter = (source: string, paths: readonly string[] = ["."]) => {
    const inputs = new Set([""]);
    for (const file of sourceFiles(source, paths)) {
        const parts = file.split("/");
        for (let i = 1; i <= parts.length; i++) inputs.add(parts.slice(0, i).join("/"));
    }
    return (file: string) => inputs.has(relative(source, file).split(sep).join("/"));
};

export const initDevRepository = (root: string) => {
    const env = {
        ...isolatedGitEnv(),
        GIT_CONFIG_GLOBAL: devNull,
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_TERMINAL_PROMPT: "0",
    };
    const git = (...args: string[]) =>
        execFileSync("git", ["-C", root, ...args], { env, stdio: "pipe" });
    git("init", "--initial-branch=main");
    git("config", "user.name", "Dooc Development");
    git("config", "user.email", "dev@dooc.invalid");
    git("config", "commit.gpgsign", "false");
    git("config", "core.hooksPath", devNull);
    git("add", ".");
    git("commit", "-m", "Generate disposable workspace");
    return git;
};

const handbookDrafts = [
    {
        page: "quickstart",
        test: "Build a release guide from scratch.\n\n1. Create an **Overview** page.\n2. Add a release date and a link to the changelog.",
        review: "Check the guide from a new reader's perspective.\n\n- Open **Overview** from the document tree.\n- Follow the changelog link and verify the release date.",
    },
    {
        page: "markdown",
        test: "Write a short troubleshooting guide.\n\n1. Give each symptom its own heading.\n2. Put the commands for each fix in a code block.",
        review: "Review the troubleshooting guide in the preview.\n\n- Scan the headings for a specific symptom.\n- Copy a command and check that its indentation survives.",
    },
    {
        page: "media",
        test: "Illustrate the setup steps with a screenshot.\n\n1. Upload the image beside the instructions.\n2. Describe the selected control in the caption.",
        review: "Check the screenshot on a narrow screen.\n\n- Make sure the caption identifies the control.\n- Expand the image and read the smallest label.",
    },
    {
        page: "editor",
        test: "Edit a page with the preview open.\n\n1. Turn a paragraph into a short list.\n2. Save the page and reopen it from the sidebar.",
        review: "Compare the saved page with its source.\n\n- Check that every list item appears in the preview.\n- Open the reader and confirm the order.",
    },
    {
        page: "workspaces",
        test: "Try a change on a separate branch.\n\n1. Choose **Create** and name the branch **draft**.\n2. Edit a page and commit the change.",
        review: "Check a draft before merging it.\n\n- Open the same page on both branches.\n- Choose **Merge** on the destination branch and select **draft**.",
    },
];

const prepareHandbookDrafts = (root: string) => {
    const linked = new Set(flattenTree(readManifest(root).tree).map((node) => node.file));
    const candidates = handbookDrafts.flatMap(({ page, test, review }) => {
        const file = `dooc-docs/contents/md/${page}.md`;
        const path = join(root, file);
        if (!linked.has(file) || !existsSync(path) || !lstatSync(path).isFile()) return [];
        const main = readFileSync(path, "utf8");
        const intro = main.match(/^[A-Za-z][^\r\n]*(?=\r?\n\r?\n|\r?\n?$)/)?.[0];
        if (!intro) return [];
        const rest = main.slice(intro.length);
        const example = `Use the ${page} page for a short walkthrough.\n\nStart with a question, demonstrate one task, then ask the reader to repeat it.`;
        const notes = `Try the ${page} instructions on your own.\n\nNote where you paused and suggest one change that would make the next step clearer.`;
        return [
            {
                file,
                main,
                test: test + rest,
                review: review + rest,
                "no-pr": notes + rest,
                example: example + rest,
                rest,
            },
        ];
    });
    const pages = [];
    while (pages.length < 3 && candidates.length) {
        const [page] = candidates.splice(randomInt(candidates.length), 1);
        if (!page) break;
        // Each branch replaces the same draft, including the original handbook on main.
        writeFileSync(join(root, page.file), `Introduction pending.${page.rest}`);
        pages.push(page);
    }
    return pages;
};

// Each branch completes a separate task so its file changes merge cleanly beside the conflicts.
const handbookTasks = {
    main: ["Publish the handbook", "Read the published pages and verify their links."],
    test: ["Try the exercises", "Complete each exercise in a fresh workspace."],
    review: ["Review the instructions", "Check the steps against the editor controls."],
    "no-pr": ["Collect reader notes", "Suggest a clearer next step for each page."],
    example: ["Record a walkthrough", "Repeat the demonstration with a new reader."],
};

export const copyDocsWorkspace = (source: string, root: string): string[] => {
    const docs = realpathSync(source);
    const included = sourceInputFilter(docs, handbookSources);
    const links = new Map<string, string>();
    cpSync(docs, root, {
        recursive: true,
        filter: (path, destination) => {
            if (!included(path)) return false;
            if (!lstatSync(path).isSymbolicLink()) return true;
            // Rebase internal links so even absolute links point into the session copy.
            const target = existsSync(path) && realpathSync(path);
            if (target && included(target))
                links.set(destination, relative(dirname(path), target) || ".");
            return false;
        },
    });
    for (const [path, target] of links) symlinkSync(target, path);
    const drafts = prepareHandbookDrafts(root);
    const examples = join(root, "merge-examples");
    if (drafts.length) {
        mkdirSync(examples);
        for (const [branch, [title]] of Object.entries(handbookTasks)) {
            const folder = join(examples, branch);
            mkdirSync(folder);
            writeFileSync(join(folder, "plan.md"), `# ${title}\n\nStatus: Pending\n`);
            writeFileSync(join(folder, "reminder.md"), `Prepare the checklist for “${title}”.\n`);
        }
    }
    const git = initDevRepository(root);
    copyFileSync(join(repository, ".gitignore"), join(root, ".git/info/exclude"));

    const pages = drafts.map(({ file }) => file);
    const example = drafts[0];
    if (!example) return pages;
    // Earlier editions of the front page give the version selector several versions to open.
    const front = join(root, "README.md");
    if (existsSync(front)) {
        const text = readFileSync(front, "utf8");
        const editions = [
            [
                "Announce the first edition",
                "\n## Editions\n\nFirst edition: the handbook is open for review.\n",
            ],
            [
                "Announce the second edition",
                "\n## Editions\n\nSecond edition: review comments are included.\n",
            ],
            ["Publish the current edition", ""],
        ] as const;
        for (const [message, note] of editions) {
            writeFileSync(front, note ? `${text.trimEnd()}\n${note}` : text);
            git("commit", "-m", message, "--", "README.md");
        }
    }
    const origin = join(root, ".git", "demo-origin.git");
    git("init", "--bare", "--initial-branch=main", origin);
    git("remote", "add", "origin", origin);
    const syncedBranches = ["review", "no-pr"] as const;
    for (const branch of ["test", ...syncedBranches, "example", "main"] as const) {
        if (branch === "main") git("switch", "main");
        else if (branch === "example") git("switch", "--detach", "main");
        else git("switch", "-c", branch, "main");
        for (const draft of drafts) writeFileSync(join(root, draft.file), draft[branch]);
        const folder = join("merge-examples", branch);
        const [title, task] = handbookTasks[branch];
        writeFileSync(join(root, folder, "plan.md"), `# ${title}\n\nStatus: Ready for review\n`);
        git("rm", "--", join(folder, "reminder.md"));
        writeFileSync(
            join(root, folder, "checklist.md"),
            `# ${title}\n\n- [ ] ${task}\n- [ ] Share feedback.\n`,
        );
        writeFileSync(
            join(root, folder, "pages.md"),
            `# Pages to check\n\n${pages.map((file) => `- ${file}`).join("\n")}\n`,
        );
        git("add", "--", ...pages, folder);
        git("commit", "-m", `${title} in the temporary handbook`);
        if (branch === "example") git("push", "origin", "HEAD:refs/heads/example");
    }
    // Leave one fast-forward update for Pull, without changing the local test branch.
    git("switch", "--detach", "test");
    writeFileSync(
        join(root, example.file),
        `${example.test.trimEnd()}\n\n## Final check\n\nOpen the reader and verify the saved example.\n`,
    );
    git("commit", "-m", "Add a reader check to the exercise", "--", example.file);
    git("push", "origin", "main", ...syncedBranches, "HEAD:refs/heads/test");
    git("remote", "set-head", "origin", "main");
    git("switch", "main");
    for (const branch of ["main", "test", ...syncedBranches])
        git("branch", `--set-upstream-to=origin/${branch}`, branch);
    return pages;
};

export const devWorkspaceSnapshot = (root: string): Map<string, Buffer> =>
    new Map(
        execFileSync("git", ["-C", root, "ls-files", "-z"], { encoding: "utf8" })
            .split("\0")
            .filter(Boolean)
            .map((file) => [file, readFileSync(join(root, file))]),
    );

/** Apply source updates only while the working copy still matches its previous source. */
export const syncDevWorkspace = (
    root: string,
    before: Map<string, Buffer>,
    after: Map<string, Buffer>,
): { updated: string[]; conflicts: string[] } => {
    const updated: string[] = [];
    const conflicts: string[] = [];
    const same = (a?: Buffer, b?: Buffer) => (a && b ? a.equals(b) : a === b);
    for (const file of new Set([...before.keys(), ...after.keys()])) {
        const old = before.get(file);
        const next = after.get(file);
        if (same(old, next)) continue;
        let path: string;
        let current: Buffer | undefined;
        try {
            path = textfilePath(root, file);
            if (path !== resolve(root, file)) throw new Error("Generated path was redirected");
            current = existsSync(path) ? readFileSync(path) : undefined;
        } catch {
            conflicts.push(file);
            continue;
        }
        if (same(current, next)) continue;
        if (!same(current, old)) {
            conflicts.push(file);
            continue;
        }
        if (next) {
            mkdirSync(dirname(path), { recursive: true });
            writeFileSync(path, next);
        } else rmSync(path);
        updated.push(file);
    }
    return { updated, conflicts };
};

export const watchDevWorkspace = (
    root: string,
    testPageUrl?: string,
    initial = devWorkspaceSnapshot(root),
): { close: () => void } => {
    let before = initial;
    let timer: NodeJS.Timeout | undefined;
    const refresh = () => {
        timer = undefined;
        const generated = mkdtempSync(join(tmpdir(), "dooc-dev-source-"));
        try {
            createDevWorkspace(generated, testPageUrl);
            const after = devWorkspaceSnapshot(generated);
            const result = syncDevWorkspace(root, before, after);
            before = after;
            if (result.updated.length)
                console.log(`Updated ${result.updated.length} playground files from source.`);
            if (result.conflicts.length)
                console.warn(`Kept local playground edits: ${result.conflicts.join(", ")}`);
        } catch (error) {
            console.error("Could not update the playground:", error);
        } finally {
            rmSync(generated, { recursive: true, force: true });
        }
    };
    const queueRefresh = () => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(refresh, 150);
    };
    const watchers = [
        "dooc-docs/contents",
        "themes",
        "sample/dooc-sample-project",
        "scripts/fixtures/dev-workspace",
    ].map((source) =>
        watch(join(repository, source), { recursive: true }, (_event, file) => {
            if (!file || /(^|[\\/])(?:\.git|dooc-imports)(?:[\\/]|$)|\.(?:tmp|swp)$/.test(file))
                return;
            queueRefresh();
        }),
    );
    watchers.push(
        watch(repository, (_event, file) => {
            if (file && isHandbookSource(file)) queueRefresh();
        }),
    );
    return {
        close() {
            if (timer) clearTimeout(timer);
            for (const watcher of watchers) watcher.close();
        },
    };
};

export const createDevWorkspace = (root: string, testPageUrl?: string): void => {
    rmSync(root, { recursive: true, force: true });
    const sourceInput = sourceInputFilter(repository);
    const project = join(repository, "sample/dooc-sample-project");
    // The playground merges the handbook and sample under one contents directory.
    const playgroundPath = (file: string) =>
        file.replace(/^(themes\/[^/]+\/)?dooc-docs\/contents(?=\/|$)/, "$1contents");
    const moves = new Map(
        sourceFiles(repository, handbookSources)
            .filter((file) => file !== "dooc.yaml" && existsSync(join(repository, file)))
            .map((file) => [file, playgroundPath(file)]),
    );
    for (const [file, destination] of moves) {
        const source = join(repository, file);
        const target = join(root, destination);
        mkdirSync(dirname(target), { recursive: true });
        if (lstatSync(source).isSymbolicLink()) {
            const resolved = realpathSync(source);
            const linked = relative(repository, resolved).split(sep).join("/");
            if (isHandbookSource(linked) && sourceInput(resolved))
                symlinkSync(relative(dirname(target), join(root, playgroundPath(linked))), target);
        } else if (file.endsWith(".md")) {
            const raw = rewriteFileLinks(readFileSync(source, "utf8"), moves);
            writeFileSync(
                target,
                raw.replaceAll("?folder=dooc-docs/contents)", "?folder=contents)"),
            );
        } else if (/\.(performance|speed)$/.test(file)) {
            const record = parseDocument(readFileSync(source, "utf8"));
            const field = file.endsWith(".speed") ? "class" : "latest_speed";
            const reference = record.get(field);
            if (typeof reference === "string") record.set(field, playgroundPath(reference));
            writeFileSync(target, record.toString());
        } else copyFileSync(source, target);
    }
    const renamed = [
        ["index", "atlas"],
        ["records", "atlas-records"],
    ] as const;
    cpSync(join(project, "contents"), join(root, "contents"), {
        recursive: true,
        filter: (file) =>
            sourceInput(file) &&
            !renamed.some(([name]) => file === join(project, `contents/md/${name}.md`)),
    });
    const atlas = parse(readFileSync(join(project, "dooc.yaml"), "utf8"));
    for (const [name, replacement] of renamed) {
        const file = `contents/md/${name}.md`;
        const destination = `contents/md/${replacement}.md`;
        writeFileSync(
            join(root, destination),
            readFileSync(join(project, file), "utf8").replaceAll(
                "contents/md/records.md",
                "contents/md/atlas-records.md",
            ),
        );
        for (const { document } of atlas.document.children)
            if (document.url === file) document.url = destination;
    }
    cpSync(join(repository, "scripts/fixtures/dev-workspace"), root, {
        recursive: true,
        filter: sourceInput,
    });
    addProjectFont(root, join(repository, "packages/server/src/fonts/udev-gothic-regular.woff2"));
    cpSync(
        join(repository, "packages/server/src/fonts/LICENSE.txt"),
        join(root, ".dooc/fonts/LICENSE.txt"),
    );
    const reference = parse(readFileSync(join(repository, "dooc.yaml"), "utf8"), (_key, value) =>
        typeof value === "string" ? playgroundPath(value) : value,
    );
    const chapters = reference.document.children;
    for (const { document } of chapters)
        if (document.children)
            document.children = document.children.filter(
                (page: { document: { subformat?: string } }) =>
                    page.document.subformat !== "feature",
            );
    const [overview, ...projectPages] = atlas.document.children;
    const manifest = {
        ...reference,
        system: {
            ...reference.system,
            skills: [...(reference.system.skills ?? []), "skills/review-playground/SKILL.md"],
        },
        version: { major: 1, minor: "git", patch: "git" },
        document: {
            title: "dooc playground",
            url: "contents/md/start.md",
            icon: reference.document.icon,
            sidebar: { ...reference.document.sidebar, title: { eng: "dooc playground" } },
            children: [
                {
                    document: {
                        url: reference.document.url,
                        title: "README.md",
                        icon: "contents/svg/icons/readme.svg",
                    },
                },
                ...chapters,
                {
                    document: {
                        url: "contents/md/features.md",
                        title: "Features",
                        children: [
                            { document: { subformat: "feature", title: "Feature records" } },
                            {
                                document: {
                                    url: "contents/md/playground.md",
                                    title: "Editing playground",
                                },
                            },
                            {
                                document: {
                                    url: "contents/md/form-controls.md",
                                    title: "Form controls",
                                    children: [{ document: { subformat: "task", title: "Tasks" } }],
                                },
                            },
                            {
                                document: {
                                    url: "contents/md/history.md",
                                    title: "History playground",
                                },
                            },
                            ...(testPageUrl
                                ? [{ document: { url: testPageUrl, title: "Iframe test page" } }]
                                : []),
                            {
                                document: {
                                    url: "https://dooc.dev/",
                                    title: "dooc.dev",
                                },
                            },
                        ],
                    },
                },
                {
                    document: {
                        ...overview.document,
                        title: "Project delivery",
                        children: projectPages,
                    },
                },
                {
                    document: {
                        url: "contents/md/collections.md",
                        title: "Formats",
                        children: [
                            { document: { format: "all", title: "All formats" } },
                            ...Object.keys(FORMAT_TRAITS).map((format) => ({
                                document: {
                                    format,
                                    title: format.charAt(0).toUpperCase() + format.slice(1),
                                },
                            })),
                        ],
                    },
                },
                {
                    document: {
                        url: "contents/md/library.md",
                        title: "Library",
                        children: [
                            { document: { library: "urls", title: "URLs" } },
                            { document: { library: "url-previews", title: "URL previews" } },
                            { document: { library: "link-graph", title: "Link graph" } },
                            { document: { library: "skills", title: "Project skills" } },
                            {
                                document: {
                                    url: "contents/md/integrations.md",
                                    title: "Local integrations",
                                },
                            },
                        ],
                    },
                },
            ],
        },
        json_subformats: [
            {
                ext: "task",
                format: "json",
                schema: "contents/json/task.schema.json",
                icon: "contents/svg/icons/issue.svg",
                layouts: { card_title: "title", group_by: "status", sort_by: "due" },
            },
            ...atlas.json_subformats,
            ...reference.json_subformats,
        ],
    };
    delete manifest.default_subformat_folder;
    writeFileSync(join(root, "dooc.yaml"), stringify(manifest));
    const git = initDevRepository(root);
    const taskFile = "contents/task/first.task";
    const task = JSON.parse(readFileSync(join(root, taskFile), "utf8"));
    task.status = "Doing";
    task.progress = 50;
    writeFileSync(join(root, taskFile), `${JSON.stringify(task, null, 2)}\n`);
    git("add", taskFile);
    git("commit", "-m", "Start the form-control review");
    git("branch", "example", "HEAD~1");
};

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
    if (process.argv.length !== 2) throw new Error("Expected no arguments");
    const root = fileURLToPath(new URL("../build/dev/workspace/", import.meta.url));
    createDevWorkspace(root);
    console.log(`Created disposable workspace: ${root}`);
}
