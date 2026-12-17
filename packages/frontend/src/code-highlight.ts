import { workspaceId } from "../../workspace/src/connection.js";
import { paintCode } from "./code-fold.js";
import { codeGrammar, codeTheme, codeTokens } from "./code-tokens.js";

type Tokens = Awaited<ReturnType<typeof codeTokens>>;
// A page that returns to the document repaints in the same frame as its text.
const cache = new Map<string, Tokens>();
const remember = (signature: string, tokens: Tokens): void => {
    cache.delete(signature);
    cache.set(signature, tokens);
    if (cache.size > 300) cache.delete(cache.keys().next().value ?? signature);
};
// Color a block one screen before it scrolls into view.
const ahead = "1000px";
const painted = new WeakMap<Element, string>();
const visible = new Map<Element, boolean>();
const visibility = new IntersectionObserver(
    (entries) => {
        for (const entry of entries) visible.set(entry.target, entry.isIntersecting);
        highlight();
    },
    // rootMargin stops at a nested scroll container, where the preview scrolls.
    { rootMargin: ahead, scrollMargin: ahead } as IntersectionObserverInit,
);
const highlight = (): void => {
    for (const block of visible.keys())
        if (!block.isConnected) {
            visibility.unobserve(block);
            visible.delete(block);
        }
    for (const block of document.querySelectorAll(".codeblk")) {
        // A block that just arrived takes prepared colors even while offscreen.
        const arrived = !visible.has(block);
        if (arrived) {
            visible.set(block, false);
            visibility.observe(block);
        } else if (!visible.get(block)) continue;
        const theme = codeTheme(block);
        const workspace =
            block.closest<HTMLElement>("[data-workspace]")?.dataset.workspace ?? workspaceId();
        const code = block.querySelector("pre code");
        const lang =
            block.getAttribute("data-lang") ??
            block.querySelector(".codeblk-lang")?.textContent ??
            "";
        if (!code) continue;
        const source = code.textContent ?? "";
        const signature = `${workspace}\0${theme}\0${lang}\0${source}`;
        if (painted.get(code) === signature) continue;
        const known = cache.get(signature);
        if (known) {
            painted.set(code, signature);
            paintCode(code, source, codeGrammar(lang, workspace)?.name ?? lang, known);
            continue;
        }
        if (!visible.get(block)) continue;
        painted.set(code, signature);
        void codeTokens(source, lang, theme, workspace)
            .then((tokens) => {
                remember(signature, tokens);
                if (!code.isConnected || painted.get(code) !== signature) return;
                paintCode(code, source, codeGrammar(lang, workspace)?.name ?? lang, tokens);
            })
            .catch(() => {
                /* Unsupported grammar features leave the original text readable. */
            });
    }
};
globalThis.__docsPrepareCode = async (html, context) => {
    const theme = codeTheme(context);
    const workspace =
        context.closest<HTMLElement>("[data-workspace]")?.dataset.workspace ?? workspaceId();
    const template = document.createElement("template");
    template.innerHTML = html;
    await Promise.all(
        [...template.content.querySelectorAll(".codeblk")].map(async (block) => {
            const source = block.querySelector("pre code")?.textContent;
            const lang =
                block.getAttribute("data-lang") ??
                block.querySelector(".codeblk-lang")?.textContent ??
                "";
            const signature = `${workspace}\0${theme}\0${lang}\0${source}`;
            if (!source || cache.has(signature)) return;
            try {
                remember(signature, await codeTokens(source, lang, theme, workspace));
            } catch {
                /* The block stays readable as plain text. */
            }
        }),
    );
};
new MutationObserver(highlight).observe(document.body, { childList: true, subtree: true });
new MutationObserver(highlight).observe(document.documentElement, {
    attributeFilter: ["data-theme"],
    subtree: true,
});
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", highlight);
highlight();
