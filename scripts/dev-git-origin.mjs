// A local stand-in for a pull-request provider, used by the development workspaces.
// Branches live in the workspace's bare demo origin; requests are kept beside it as JSON,
// so they survive the server restarts of `tsx watch`.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const identity = ["-c", "user.name=dooc demo", "-c", "user.email=demo@dooc.invalid"];
const run = (root, args, input) =>
    execFileSync("git", ["-C", root, ...args], {
        encoding: "utf8",
        stdio: ["pipe", "pipe", "pipe"],
        input,
    }).trim();
const attempt = (root, args) => {
    try {
        return run(root, args);
    } catch {
        return "";
    }
};

/** The demo origin of the repository that contains `root`, shared by its worktrees. */
export const demoOriginPath = (root) => {
    const common = attempt(root, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
    const origin = common && join(common, "demo-origin.git");
    return origin && existsSync(origin) ? origin : "";
};

const store = (origin) => {
    const file = resolve(origin, "..", "demo-pull-requests.json");
    const tip = (branch) => attempt(origin, ["rev-parse", "--verify", `refs/heads/${branch}`]);
    const load = () => {
        if (existsSync(file)) return JSON.parse(readFileSync(file, "utf8"));
        // Start with requests of several kinds, so that counts, menus and reviews have content.
        // Heads are branches whose local copy matches origin; `test` is left behind for Pull.
        const seeds = [
            ["review", "main", "Review the handbook draft", {}],
            ["example", "main", "Record a walkthrough", { draft: true }],
            [
                "review",
                "test",
                "Bring the review checklist into the exercises",
                { review: "APPROVED" },
            ],
            [
                "example",
                "test",
                "Add the walkthrough to the exercises",
                { review: "CHANGES_REQUESTED" },
            ],
            ["example", "review", "Compare the walkthrough with the checklist", {}],
        ];
        return seeds.flatMap(([head, base, title, extra], index) =>
            tip(head) && tip(base)
                ? [
                      {
                          number: index + 1,
                          title,
                          body: `A sample request. Open **${base}** and select its \`+N\` to merge it in the editor.`,
                          head,
                          base,
                          headCommit: tip(head),
                          draft: false,
                          state: "open",
                          ...extra,
                      },
                  ]
                : [],
        );
    };
    const save = (requests) => writeFileSync(file, `${JSON.stringify(requests, null, 2)}\n`);
    /** Follow pushes like a hosted provider: move heads, and close requests that were merged. */
    const refresh = () => {
        const requests = load();
        for (const pr of requests) {
            if (pr.state !== "open") continue;
            const head = tip(pr.head);
            const base = tip(pr.base);
            if (head && head !== pr.headCommit) {
                pr.headCommit = head;
                delete pr.review;
            }
            if (base) pr.baseCommit = base;
            if (base && isAncestor(origin, pr.headCommit, base)) pr.state = "merged";
        }
        save(requests);
        return requests;
    };
    return { tip, save, refresh };
};

const isAncestor = (origin, commit, base) => {
    try {
        run(origin, ["merge-base", "--is-ancestor", commit, base]);
        return true;
    } catch {
        return false;
    }
};

const published = (pr) => ({
    number: pr.number,
    title: pr.title,
    body: pr.body,
    url: "",
    head: pr.head,
    base: pr.base,
    headCommit: pr.headCommit,
    ...(pr.baseCommit ? { baseCommit: pr.baseCommit } : {}),
    draft: pr.draft,
    state: pr.state,
    status: [
        pr.state === "merged" ? "Merged" : pr.state === "closed" ? "Closed" : "Open",
        pr.state === "open" ? (pr.review ?? "REVIEW_REQUIRED") : "",
    ]
        .filter(Boolean)
        .join(" · "),
});

export const demoGitOrigin = {
    name: "Demo origin",
    capabilities: ["fetch", "pull", "push", "createPr", "updatePr", "reviewPr", "mergePr"],
    async read(context, openOnly = false) {
        const origin = demoOriginPath(context.root);
        if (!origin) return { url: "", defaultBranch: "", pullRequests: [] };
        const requests = store(origin).refresh().map(published);
        return {
            url: "",
            defaultBranch: "main",
            pullRequests: (openOnly ? requests.filter((pr) => pr.state === "open") : requests).sort(
                (a, b) => b.number - a.number,
            ),
        };
    },
    async readFiles(context, target) {
        const origin = demoOriginPath(context.root);
        const pr =
            origin &&
            store(origin)
                .refresh()
                .find((item) => item.number === target.number);
        if (!pr || pr.headCommit !== target.headCommit || pr.base !== target.base)
            throw new Error("Pull request changed. Reload before continuing.");
        const base = pr.baseCommit ?? store(origin).tip(pr.base);
        const range = `${base}...${pr.headCommit}`;
        const options = ["--no-color", "--no-ext-diff", "--no-textconv", "--no-renames"];
        const counts = run(origin, ["diff", "--numstat", ...options, range]);
        const files = (counts ? counts.split("\n") : []).map((line) => {
            const [additions, deletions, path] = line.split("\t");
            const diff = run(origin, ["diff", ...options, range, "--", path]);
            const hunk = diff.indexOf("\n@@ ");
            return {
                path,
                additions: Number(additions) || 0,
                deletions: Number(deletions) || 0,
                ...(hunk < 0 ? {} : { patch: diff.slice(hunk + 1, hunk + 100_001) }),
            };
        });
        return { files };
    },
    async execute(context, input) {
        const origin = demoOriginPath(context.root);
        if (!origin) throw new Error("This workspace has no demo origin");
        const requests = store(origin);
        if (input.action === "fetch") {
            run(context.root, ["fetch", "origin"]);
            return;
        }
        if (input.action === "push") {
            run(context.root, [
                "push",
                "--no-force",
                "origin",
                `${input.commit ?? context.head}:refs/heads/${context.branch}`,
            ]);
            // Record the upstream so that ahead and behind counts follow the branch.
            attempt(context.root, [
                "branch",
                `--set-upstream-to=origin/${context.branch}`,
                context.branch,
            ]);
            return;
        }
        if (input.action === "pull") {
            run(context.root, ["fetch", "origin", `refs/heads/${context.branch}`]);
            run(context.root, ["merge", "--ff-only", "FETCH_HEAD"]);
            return;
        }
        const all = requests.refresh();
        if (input.action === "createPr") {
            if (requests.tip(context.branch) !== (input.commit ?? context.head))
                throw new Error("Push this branch before creating a pull request");
            const base = requests.tip(input.base);
            if (!base) throw new Error(`Base branch ${input.base} was not found on origin`);
            if (input.base === context.branch) throw new Error("Choose another base branch");
            if (
                all.some(
                    (pr) =>
                        pr.state === "open" && pr.head === context.branch && pr.base === input.base,
                )
            )
                throw new Error("A pull request already exists for this branch");
            all.push({
                number: Math.max(0, ...all.map((pr) => pr.number)) + 1,
                title: input.title,
                body: input.body,
                head: context.branch,
                base: input.base,
                headCommit: input.commit ?? context.head,
                baseCommit: base,
                draft: input.draft,
                state: "open",
            });
            requests.save(all);
            return;
        }
        const number = input.action === "reviewPr" ? input.number : input.previous?.number;
        const pr = all.find((item) => item.number === number);
        if (!pr || pr.state !== "open") throw new Error("This pull request is closed");
        if (input.action === "reviewPr") {
            if (pr.headCommit !== input.headCommit)
                throw new Error("Pull request changed. Reload before continuing.");
            if (input.event === "APPROVE") pr.review = "APPROVED";
            if (input.event === "REQUEST_CHANGES") pr.review = "CHANGES_REQUESTED";
        } else if (input.action === "updatePr") {
            pr.title = input.title;
            pr.body = input.body;
        } else if (input.action === "mergePr") {
            if (pr.draft) throw new Error("Draft pull requests cannot be merged");
            const base = requests.tip(pr.base);
            let tree;
            try {
                tree = run(origin, ["merge-tree", "--write-tree", base, pr.headCommit]).split(
                    "\n",
                )[0];
            } catch {
                throw new Error(
                    "This pull request has conflicts. Open the target branch and merge it in the editor.",
                );
            }
            const parents =
                input.method === "merge" ? ["-p", base, "-p", pr.headCommit] : ["-p", base];
            const commit = run(
                origin,
                [...identity, "commit-tree", tree, ...parents, "-F", "-"],
                input.method === "merge"
                    ? `Merge pull request #${pr.number} from ${pr.head}\n`
                    : `${pr.title} (#${pr.number})\n`,
            );
            run(origin, ["update-ref", `refs/heads/${pr.base}`, commit, base]);
            pr.state = "merged";
        } else throw new Error("Unsupported pull request operation");
        requests.save(all);
    },
};
