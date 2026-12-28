import { lstatSync, mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import type { ProjectSkill } from "../../engine/src/compiler/skills.js";

const ensureDirectory = (path: string) => {
    const entry = lstatSync(path, { throwIfNoEntry: false });
    if (entry) return entry.isDirectory();
    mkdirSync(path, { mode: 0o700 });
    return true;
};

const install = (root: string, name: string, description: string, instructions: string) => {
    const folder = join(root, name);
    if (!ensureDirectory(folder)) return;
    const file = join(folder, "SKILL.md");
    if (lstatSync(file, { throwIfNoEntry: false })) return;
    const source = `---
name: ${name}
description: ${JSON.stringify(description)}
---

Use the dooc MCP server for the current workspace. ${instructions}

Apply the returned workflow within the user's requested scope. Read any supporting files with the same tool using their skill:// URIs.
`;
    writeFileSync(file, source, { flag: "wx", mode: 0o600 });
};

/** Codex indexes local SKILL.md files separately from the MCP resource list. */
export const registerCodexSkills = (bundled: readonly ProjectSkill[]) => {
    if (process.env.DOOC_CODEX_SKILLS === "0") return;
    try {
        const home = process.env.CODEX_HOME || join(homedir(), ".codex");
        if (!isAbsolute(home)) throw new Error("Expected an absolute Codex home directory");
        const skills = join(home, "skills");
        const root = join(skills, "dooc-mcp");
        for (const path of [home, skills, root]) {
            if (!ensureDirectory(path)) throw new Error(`Expected a local directory at ${path}`);
        }
        install(
            root,
            "dooc",
            "Choose a dooc workflow for this project or list the available workflows.",
            'Call its `skills` tool with `{"action":"list"}`. If the task is unclear, show the choices and stop. Otherwise read the selected SKILL.md with `{"action":"read","uri":"<listed URI>"}`.',
        );
        // Project overrides are resolved by MCP at invocation time. Never install project content.
        for (const { frontmatter } of bundled) {
            const { name, description } = frontmatter;
            const shortcut = `dooc-${name}`;
            if (shortcut.length > 64 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)) continue;
            install(
                root,
                shortcut,
                description,
                `Call its \`skills\` tool with \`{"action":"read","uri":"skill://${name}/SKILL.md"}\`.`,
            );
        }
    } catch (error) {
        // An unavailable user directory must not prevent serving MCP requests.
        console.error(
            "Could not register dooc skills for Codex:",
            error instanceof Error ? error.message : error,
        );
    }
};
