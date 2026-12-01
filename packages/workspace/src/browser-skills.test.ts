import { afterEach, expect, it, vi } from "vitest";
import { applicationRequest } from "../../frontend/src/application-request.js";
import { createDocumentApplication } from "../../frontend/src/document-application.js";
import { createMcpOperations } from "../../frontend/src/mcp-operations.js";
import { fs } from "./browser-host.js";
import { handleRpc } from "./mcp.js";
import { createMcpTools } from "./mcp-tools.js";

vi.mock("../../engine/src/compiler/host.js", () => import("./browser-host.js"));
afterEach(() => fs.rmSync("/skills-workspace", { recursive: true, force: true }));

it("reads configured project skills and their source documents through the browser host", async () => {
    const root = "/skills-workspace";
    fs.mkdirSync(`${root}/.agents/skills/review-docs`, { recursive: true });
    fs.writeFileSync(
        `${root}/dooc.yaml`,
        "system:\n  skills: [.agents/skills/review-docs/SKILL.md]\ndocument: {}\n",
    );
    const content =
        "---\nname: review-docs\ndescription: Apply the project checklist.\n---\nUse read_file to read checklist.md.\n";
    fs.writeFileSync(`${root}/.agents/skills/review-docs/SKILL.md`, content);
    fs.writeFileSync(`${root}/checklist.md`, "Check error handling.\n");
    const operations = createMcpOperations(root);
    const tools = createMcpTools((name, args) => operations[name]?.(args), true, true);
    expect(await handleRpc(tools, { jsonrpc: "2.0", id: 1, method: "skills/list" })).toMatchObject({
        result: { skills: [{ uri: "skill://review-docs/SKILL.md" }] },
    });
    expect(
        await handleRpc(tools, {
            jsonrpc: "2.0",
            id: 2,
            method: "resources/read",
            params: { uri: "skill://review-docs/SKILL.md" },
        }),
    ).toMatchObject({ result: { contents: [{ text: content }] } });
    expect(await tools.read_file?.run({ file: "checklist.md" })).toEqual({
        file: "checklist.md",
        content: "Check error handling.\n",
    });
});

it("exposes only configured skill names and requested text to the editor chat", async () => {
    const root = "/skills-workspace";
    fs.mkdirSync(`${root}/skills/review`, { recursive: true });
    fs.writeFileSync(
        `${root}/dooc.yaml`,
        "system:\n  skills: [skills/review/SKILL.md]\ndocument: {}\n",
    );
    const content = "---\nname: review\ndescription: Review this document.\n---\nCheck clarity.\n";
    fs.writeFileSync(`${root}/skills/review/SKILL.md`, content);
    fs.writeFileSync(`${root}/private.txt`, "Not a skill");
    const app = createDocumentApplication(root, {
        fontCss: () => "",
        readWorkspaceSource: () => ({ protocol: "storage", folder: "Skills", service: "Browser" }),
        sourceFileBase: () => undefined,
        gitBaseBody: () => null,
        gitBaseText: () => null,
        changedTrackedFiles: async () => new Set(),
        setSubformatChanges: () => {},
        runCodeTool: vi.fn(),
        validateCodeTools: vi.fn(),
        validateTextfileCode: vi.fn(),
    });
    const get = async (url: string) =>
        applicationRequest(app, "edit", { url, method: "GET", body: "", headers: {} });
    const list = await get("/api/llm-skills");
    expect(JSON.parse(String(list.body))).toEqual({
        skills: [{ name: "review", description: "Review this document." }],
    });
    const read = await get("/api/llm-skills?name=review");
    expect(JSON.parse(String(read.body))).toEqual({ content });
    expect((await get("/api/llm-skills?name=../../private.txt")).status).toBe(404);
});
