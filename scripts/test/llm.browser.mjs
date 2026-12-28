import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { browserTest, root, start, urls } from "./browser-fixture.mjs";
import { testLlmCardTouch, testLlmChat } from "./llm.mjs";

for (const runtime of ["node", "web"])
    browserTest(`LLM chat scopes context and protects API keys (${runtime})`, async (page) => {
        const project = join(root, `llm-${runtime}`);
        mkdirSync(join(project, "assets"), { recursive: true });
        mkdirSync(join(project, "skills/review-docs"), { recursive: true });
        writeFileSync(
            join(project, "dooc.yaml"),
            "system:\n  skills: [skills/review-docs/SKILL.md]\ndocument:\n  title: Guide\n  url: home.md\n",
        );
        writeFileSync(
            join(project, "home.md"),
            "# Guide\n\nOriginal paragraph.\n\n## Section\nSection body.\n### Child\nChild body.\n## Next\nExcluded sibling.\n\n- Parent item\n  - Nested item\n\n```md\n# Example inside code\n```\n\nAppendix\n-------\nNotes.\n",
        );
        writeFileSync(
            join(project, "assets/info.svg"),
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>',
        );
        writeFileSync(
            join(project, "skills/review-docs/SKILL.md"),
            "---\nname: review-docs\ndescription: Review clarity.\n---\nCheck clarity.\n",
        );
        await testLlmChat(
            page,
            await start("editor", runtime, project),
            runtime === "web"
                ? Object.fromEntries(
                      [
                          "dooc.yaml",
                          "home.md",
                          "assets/info.svg",
                          "skills/review-docs/SKILL.md",
                      ].map((file) => [file, readFileSync(join(project, file), "utf8")]),
                  )
                : undefined,
        );
    });

browserTest(
    "LLM conversation card supports touch and small viewports",
    async (page) => {
        await testLlmCardTouch(page, urls.editor);
    },
    { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
);
