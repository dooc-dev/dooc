import type { GitContext, GitOrigin } from "../../workspace/src/git-types.js";

type Git = (root: string, args: string[], input?: string) => Promise<string>;
export const nativeGitOrigin = async (root: string, git: Git): Promise<GitOrigin | undefined> => {
    const remote = await git(root, ["remote", "get-url", "origin"]).then(
        (value) => value.trim(),
        () => "",
    );
    if (!remote) return undefined;
    const validate = async () => {
        const current = (await git(root, ["remote", "get-url", "origin"])).trim();
        const pushes = (await git(root, ["remote", "get-url", "--push", "--all", "origin"]))
            .trim()
            .split("\n");
        if (current !== remote || pushes.length !== 1 || pushes[0] !== remote)
            throw new Error(
                "Origin must have one matching fetch and push URL. Reload after changing it.",
            );
    };
    const sync = async (
        action: "fetch" | "pull" | "push",
        context: GitContext,
        commit?: string,
    ) => {
        await validate();
        if (action === "fetch") {
            await git(root, ["fetch", "origin"]);
            return;
        }
        if (!context.branch || !/^[a-f\d]{40,64}$/i.test(context.head))
            throw new Error("A committed branch is required");
        await git(root, ["check-ref-format", `refs/heads/${context.branch}`]);
        if (
            (await git(root, ["rev-parse", "HEAD"])).trim() !== context.head ||
            (await git(root, ["branch", "--show-current"])).trim() !== context.branch
        )
            throw new Error("Branch changed. Reload before continuing.");
        if (action === "push")
            await git(root, [
                "-c",
                "push.followTags=false",
                "-c",
                "remote.origin.mirror=false",
                "push",
                "--no-force",
                "--no-follow-tags",
                "origin",
                `${commit ?? context.head}:refs/heads/${context.branch}`,
            ]);
        else {
            if ((await git(root, ["status", "--porcelain"])).trim())
                throw new Error("Commit changes before pulling");
            await git(root, ["fetch", "origin", `refs/heads/${context.branch}`]);
            await git(root, ["-c", "merge.autostash=false", "merge", "--ff-only", "FETCH_HEAD"]);
        }
    };
    return {
        name: "Git remote",
        capabilities: ["fetch", "pull", "push"],
        read: async () => ({
            url: /^https?:\/\//.test(remote) ? remote : "",
            defaultBranch: "",
            pullRequests: [],
        }),
        execute: async (context, input) => {
            if (input.action !== "fetch" && input.action !== "pull" && input.action !== "push")
                throw new Error("Pull requests require an origin plugin");
            await sync(input.action, context, input.action === "push" ? input.commit : undefined);
        },
    };
};
