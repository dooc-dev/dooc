import { afterEach, expect, it, vi } from "vitest";
import { initializeThemes, mountThemePickers } from "./theme-picker.js";

afterEach(() => vi.unstubAllGlobals());

it.each([
    { themes: ["dark"], stored: "light", expected: "dark" },
    { themes: ["light"], stored: "auto", expected: "light" },
    { themes: ["light", "dark"], stored: "light", expected: "light" },
    { themes: ["light", "dark"], stored: null, expected: "auto" },
    { themes: ["light", "dark"], stored: "light", expected: "light", editing: false },
    { themes: ["dark"], stored: "light", expected: "dark", editing: false },
])("initializes declared themes despite an incompatible saved preference: %j", ({
    themes,
    stored,
    expected,
    editing = true,
}) => {
    const pane = { dataset: { theme: "unsupported" }, classList: { toggle: vi.fn() } };
    const resource = { dataset: { theme: "unsupported" } };
    const sidebar = { id: "sidebar", dataset: { theme: "unsupported" } };
    const root = { dataset: { theme: "light", editorTheme: "" } };
    let sync = () => {};
    vi.stubGlobal("document", {
        documentElement: root,
        body: { append: vi.fn() },
        getElementById: (id: string) => (id === "sidebar" ? sidebar : null),
        createElement: () => ({ setAttribute: vi.fn(), addEventListener: vi.fn() }),
        addEventListener: vi.fn(),
        querySelector: (selector: string) =>
            editing && selector === ".preview-pane.active" ? pane : null,
        querySelectorAll: (selector: string) =>
            selector === ".resources-pane, .pane-resource, #panel"
                ? [resource]
                : selector === ".preview-pane:not(.resources-pane)"
                  ? [pane]
                  : [],
    });
    vi.stubGlobal("localStorage", { getItem: () => stored });
    vi.stubGlobal(
        "MutationObserver",
        class {
            constructor(callback: () => void) {
                sync = callback;
            }
            observe() {}
        },
    );
    initializeThemes(themes);
    expect(root.dataset.theme).toBe(expected);
    mountThemePickers({}, themes);
    expect(root.dataset.theme).toBe(expected);
    expect(pane.dataset.theme).toBe(expected);
    expect(root.dataset.editorTheme).toBe(stored === "light" ? "light" : "auto");
    expect(resource.dataset.theme).toBe(root.dataset.editorTheme);
    expect(sidebar.dataset.theme).toBe(expected);
    for (const theme of ["dark", "light", "auto"]) {
        root.dataset.editorTheme = theme;
        sync();
        expect(resource.dataset.theme).toBe(theme);
        expect(sidebar.dataset.theme).toBe(expected);
        expect(pane.dataset.theme).toBe(expected);
    }
    if (editing && themes.length > 1) {
        pane.dataset.theme = "dark";
        sync();
        expect(root.dataset.theme).toBe("dark");
        expect(sidebar.dataset.theme).toBe("dark");
    }
});
