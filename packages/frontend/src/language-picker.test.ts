import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import { ScriptTarget, transpileModule } from "typescript";
import { expect, it, vi } from "vitest";

const source = readFileSync(new URL("./language-picker.ts", import.meta.url), "utf8");
const extract = (start: string, end: string): string => {
    const from = source.indexOf(start);
    const to = source.indexOf(end, from);
    expect(from).toBeGreaterThanOrEqual(0);
    expect(to).toBeGreaterThan(from);
    return source.slice(from, to);
};
const run = (code: string, globals: Record<string, unknown>) => {
    const context = createContext(globals);
    runInContext(
        transpileModule(code, { compilerOptions: { target: ScriptTarget.ES2022 } }).outputText,
        context,
    );
    return context;
};

it("fits workspace labels with literal dots while retaining the full title and Unicode characters", () => {
    const header = {
        style: { setProperty: vi.fn() },
        querySelectorAll: () => [
            { style: { getPropertyValue: () => "260px" } },
            { style: { getPropertyValue: () => "" } },
        ],
    };
    const input = {
        clientWidth: 108,
        value: "",
        title: "",
        style: { setProperty: vi.fn() },
        closest: () => header,
    };
    let sizing = "fixed";
    let shorthand = "12px sans-serif";
    let canvasFont = "";
    const context = run(
        `${extract("const fitWorkspaceLabel =", "\n/**")}\nglobalThis.fit = fitWorkspaceLabel;`,
        {
            document: {
                createElement: () => ({
                    getContext: () => ({
                        set font(value: string) {
                            canvasFont = value;
                        },
                        measureText: (text: string) => ({ width: [...text].length * 10 }),
                    }),
                }),
            },
            getComputedStyle: () => ({
                getPropertyValue: (name: string) => (name === "field-sizing" ? sizing : ""),
                get font() {
                    return shorthand;
                },
                fontStyle: "italic",
                fontWeight: "600",
                fontSize: "12px",
                fontFamily: "Example",
                paddingLeft: "4px",
                paddingRight: "4px",
            }),
        },
    );
    const label = "feature🦄/long-repository";
    context.fit(input, label);
    expect(input.value).toBe("feature...");
    expect(input.title).toBe(label);
    expect(header.style.setProperty).toHaveBeenLastCalledWith("--workspace-labels-width", "260px");
    input.clientWidth = 118;
    context.fit(input, label);
    expect(input.value).toBe("feature🦄...");
    input.clientWidth = 400;
    context.fit(input, label);
    expect(input.value).toBe(label);
    expect(input.title).toBe(label);
    // A name drawn wider than the canvas measured gets the drawn width, not a clipped box.
    Object.assign(input, { clientWidth: 268, scrollWidth: 300 });
    context.fit(input, label);
    expect(input.style.setProperty).toHaveBeenLastCalledWith("--workspace-label-width", "302px");
    Object.assign(input, { scrollWidth: undefined });
    // Without a computed shorthand the canvas font comes from the longhands.
    shorthand = "";
    context.fit(input, label);
    expect(canvasFont).toBe("italic 600 12px Example");
    sizing = "content";
    input.clientWidth = 108;
    context.fit(input, label);
    expect(input.value).toBe(label);
    expect(input.title).toBe(label);
});

it("opens, navigates, selects, and closes the readonly workspace picker from the keyboard", () => {
    const input = new EventTarget();
    let opened = false;
    const open = vi.fn(() => {
        opened = true;
    });
    const hidePopover = vi.fn(() => {
        opened = false;
    });
    const item = { dataset: { value: "feature" } };
    const highlight = vi.fn();
    const choose = vi.fn();
    run(
        extract(
            'input.addEventListener("keydown"',
            '\n        list.addEventListener("pointerdown"',
        ),
        {
            input,
            workspace: true,
            translations: false,
            trigger: null,
            settings: {},
            isOpen: () => opened,
            open,
            active: 1,
            highlight,
            list: { children: [0, 1, 2], querySelector: () => item },
            choose,
            popup: { hidePopover },
        },
    );
    const key = (value: string, isComposing = false) => {
        const event = new Event("keydown", { cancelable: true });
        Object.assign(event, { key: value, isComposing });
        input.dispatchEvent(event);
        return event;
    };
    expect(key("Enter", true).defaultPrevented).toBe(false);
    expect(open).not.toHaveBeenCalled();
    expect(key(" ").defaultPrevented).toBe(true);
    expect(open).toHaveBeenCalledOnce();
    key("ArrowDown");
    expect(highlight).toHaveBeenLastCalledWith(2);
    key("ArrowUp");
    expect(highlight).toHaveBeenLastCalledWith(0);
    key("Home");
    expect(highlight).toHaveBeenLastCalledWith(0);
    key("End");
    expect(highlight).toHaveBeenLastCalledWith(2);
    key("Enter");
    expect(choose).toHaveBeenCalledWith(item);
    key("Escape");
    expect(hidePopover).toHaveBeenCalledOnce();
    expect(opened).toBe(false);
    key("ArrowDown");
    expect(open).toHaveBeenCalledTimes(2);
});

const searchKey = (text: string): string => text.normalize("NFKC").toLowerCase();
const catalogScope = (entries: { value: string; text: string }[] = [], lazy = false) => ({
    CATALOG_PAGE: 100,
    searchKey,
    lazy: () => lazy,
    limit: 100,
    more: false,
    active: 0,
    catalogEntries: () =>
        entries.map((option) => ({
            option: { ...option, dataset: { name: option.text, added: "false" } },
            key: searchKey(option.text),
        })),
});

it("draws a long language list in parts and keeps the document's languages first", () => {
    const element = () => ({
        dataset: {} as Record<string, string>,
        children: [] as unknown[],
        textContent: "",
        scrollTop: 0,
        setAttribute() {},
        append(child: unknown) {
            this.children.push(child);
        },
        prepend() {},
        replaceChildren(fragment: { children: unknown[] }) {
            this.children = fragment.children;
        },
    });
    const list = element() as Omit<ReturnType<typeof element>, "children"> & {
        children: { dataset: Record<string, string> }[];
    };
    const select = {
        id: "fm-lang",
        disabled: false,
        dataset: { catalog: "", source: "eng" } as Record<string, string>,
        options: [
            { value: "eng", text: "English (eng)", selected: true, dataset: { added: "true" } },
        ],
    };
    const entries = [
        { value: "eng", text: "English (eng)" },
        ...Array.from({ length: 250 }, (_, index) => ({
            value: `l${index}`,
            text: `Language ${index} (l${index})`,
        })),
    ];
    const highlight = vi.fn();
    const scope = {
        workspace: false,
        versions: false,
        translations: true,
        settings: {},
        isOpen: () => true,
        query: "",
        select,
        list,
        document: { createElement: element, createDocumentFragment: element },
        empty: {},
        actions: undefined,
        highlight,
        t: (key: string) => key,
        ...catalogScope(entries, true),
    };
    const context = run(
        `${extract("const render =", "\n        const sync =")}\nglobalThis.render = render; globalThis.extend = extend; render();`,
        scope,
    );
    expect(list.children).toHaveLength(100);
    expect(list.children.slice(0, 2).map((item) => item.dataset.value)).toEqual(["eng", "l0"]);
    expect(context.more).toBe(true);
    context.active = 99;
    list.scrollTop = 900;
    context.extend();
    expect(list.children).toHaveLength(200);
    expect(list.scrollTop).toBe(900);
    expect(highlight).toHaveBeenLastCalledWith(99, false);
    context.extend();
    expect(list.children).toHaveLength(251);
    expect(context.more).toBe(false);
    context.query = "(l24";
    context.render();
    expect(list.children.map((item) => item.dataset.value)).toEqual([
        "l24",
        ...Array.from({ length: 10 }, (_, index) => `l24${index}`),
    ]);
    context.query = "";
    select.dataset.readOnly = "true";
    context.render();
    expect(list.children.map((item) => item.dataset.value)).toEqual(["eng"]);
});

it.each([true, false])("shows unavailable options only in workspace pickers (%s)", (workspace) => {
    const element = () => ({
        dataset: {} as Record<string, string>,
        attributes: {} as Record<string, string>,
        children: [] as unknown[],
        textContent: "",
        setAttribute(name: string, value: string) {
            this.attributes[name] = value;
        },
        append(child: unknown) {
            this.children.push(child);
        },
        replaceChildren(...children: unknown[]) {
            this.children = children;
        },
    });
    const list = {
        children: [] as ReturnType<typeof element>[],
        replaceChildren(fragment: { children: ReturnType<typeof element>[] }) {
            this.children = fragment.children;
        },
    };
    const reason = "This branch is unavailable while its workspace is disconnected.";
    const select = {
        id: "workspace-select-1",
        disabled: false,
        options: [
            { value: "main", text: "main/repo", selected: true, dataset: {} },
            {
                value: "offline",
                text: "offline/repo",
                title: reason,
                disabled: true,
                dataset: { unavailable: reason },
            },
            { value: "create", text: "Create branch...", dataset: { create: "true" } },
        ],
    };
    const scans = vi.spyOn(select.options, Symbol.iterator);
    run(`${extract("const render =", "\n        const sync =")}\nrender();`, {
        workspace,
        versions: false,
        translations: false,
        settings: {},
        isOpen: () => false,
        query: "",
        select,
        list,
        document: { createElement: element, createDocumentFragment: element },
        empty: {},
        actions: undefined,
        highlight: vi.fn(),
        t: (key: string) => key,
        ...catalogScope(),
    });
    expect(scans).toHaveBeenCalledOnce();
    expect(list.children.map((item) => item.dataset.value)).toEqual(
        workspace ? ["main", "offline"] : ["main", "create"],
    );
    if (workspace) {
        const unavailable = list.children[1];
        expect(unavailable?.attributes["aria-disabled"]).toBe("true");
        expect(unavailable?.attributes["aria-description"]).toBe(reason);
        expect(unavailable).toMatchObject({ title: reason, disabled: false });
        expect(unavailable?.children[1]).toMatchObject({
            className: "workspace-unavailable-icon",
            attributes: { "aria-hidden": "true" },
        });
    }
});

it("rejects disabled or removed workspace rows and dispatches the creation action normally", () => {
    const select = {
        value: "main",
        disabled: false,
        options: [
            { value: "main", disabled: false },
            { value: "offline", disabled: true },
            { value: "create", disabled: false, dataset: { create: "true" } },
            { value: "topic", disabled: false, dataset: {} },
        ],
        dispatchEvent: vi.fn(),
    };
    const hidePopover = vi.fn();
    const sync = vi.fn();
    const context = run(
        `${extract("const choose =", "\n        const toggle =")}\nglobalThis.choose = choose;`,
        {
            workspace: true,
            translations: false,
            trigger: null,
            select,
            popup: { hidePopover },
            sync,
            Event,
            lazy: () => false,
        },
    );
    context.choose({ dataset: { value: "offline" } });
    context.choose({ dataset: { value: "removed" } });
    expect(select.value).toBe("main");
    expect(select.dispatchEvent).not.toHaveBeenCalled();
    expect(hidePopover).not.toHaveBeenCalled();
    context.choose({ dataset: { value: "create" } });
    expect(select.value).toBe("create");
    expect(select.dispatchEvent).toHaveBeenCalledWith(
        expect.objectContaining({ type: "change", bubbles: true }),
    );
    expect(hidePopover).toHaveBeenCalledOnce();
    expect(sync).toHaveBeenCalledOnce();
    // Opening a branch leaves the list open for the next choice.
    context.choose({ dataset: { value: "topic" } });
    expect(select.value).toBe("topic");
    expect(select.dispatchEvent).toHaveBeenCalledTimes(2);
    expect(hidePopover).toHaveBeenCalledOnce();
});
