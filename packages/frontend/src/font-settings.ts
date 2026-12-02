import type { ProjectFont } from "../../engine/src/compiler/fonts.js";

export const defaultFontFile = "udev-gothic-regular.woff2";
export const readerFontFace = (url: string, license?: string): string =>
    (license ? `/* ${license.replaceAll("*/", "* /")} */\n` : "") +
    `@font-face { font-family:'UDEV Gothic'; font-style:normal; font-weight:400; font-display:swap; src:url(${url}) format('woff2'); }`;

/** Self-contained because published readers embed this function directly. */
export const createFontSettings = (registered: readonly ProjectFont[]) => {
    type Target = "editor" | "reader";
    const fonts = new Map<string, FontFace>();
    const selected = { editor: "", reader: "" };
    const key = (target: Target): string => `docs-${target === "reader" ? "preview" : target}:font`;
    for (const target of ["editor", "reader"] as const) {
        try {
            selected[target] = localStorage.getItem(key(target)) ?? "";
        } catch {
            /* Defaults still work when storage is unavailable. */
        }
    }
    const apply = (): void => {
        for (const target of ["editor", "reader"] as const) {
            const face = fonts.get(selected[target]);
            if (face)
                document.documentElement.style.setProperty(
                    `--${target}-font`,
                    `"${face.family}", "UDEV Gothic", monospace`,
                );
            else document.documentElement.style.removeProperty(`--${target}-font`);
        }
        document.dispatchEvent(new Event("docs:font-change"));
    };
    const select = (target: Target, family: string): void => {
        if (family && !fonts.has(family)) throw new Error("Invalid font file");
        selected[target] = family;
        apply();
        try {
            localStorage.setItem(key(target), family);
        } catch {
            throw new Error("Font choice applies only to this tab");
        }
    };
    const ready = (async () => {
        const results = await Promise.allSettled(
            registered.map(async ({ family, source }) => {
                const face = await new FontFace(family, source).load();
                document.fonts.add(face);
                fonts.set(family, face);
            }),
        );
        for (const target of ["editor", "reader"] as const)
            if (!fonts.has(selected[target])) selected[target] = "";
        apply();
        if (results.some((result) => result.status === "rejected"))
            throw new Error("Some registered fonts could not be loaded");
    })();
    return { fonts, selected, ready, select };
};
