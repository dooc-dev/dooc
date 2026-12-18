// The markup of preview blocks as the server sent it. Interactive figures rewrite their own
// elements as soon as they load, which can be before the editor client starts.

declare global {
    var __doocBlockSources: WeakMap<Element, string> | undefined;
}

/** Runs in the page as source text while it is parsed: keep it free of references. */
export function captureBlockSources(root: ParentNode | null): void {
    const sources = globalThis.__doocBlockSources ?? new WeakMap<Element, string>();
    globalThis.__doocBlockSources = sources;
    for (const block of root?.querySelector("article")?.children ?? [])
        sources.set(block, block.outerHTML);
}

/** The block as it was sent, or the block itself when it was not captured. */
export const sentBlock = (block: Element): Element => {
    const source = globalThis.__doocBlockSources?.get(block);
    if (source === undefined) return block;
    const template = document.createElement("template");
    template.innerHTML = source;
    return template.content.firstElementChild ?? block;
};
