import { squareSvg } from "../../engine/src/core/icons.js";
import { pageWorkspace } from "../../workspace/src/client.js";
import { showDialog } from "./edit-dialog.js";
import { type FileItem, type FileSnapshot, itemName, placeFiles } from "./file-placement.js";
import { titledField } from "./form-controls.js";
import { t } from "./i18n.js";
import { STANDARD_ICONS } from "./standard-icons.js";

const standardFiles = new WeakSet<File>();

export const resolveProjectIcon = async (
    items: FileItem[],
    id: string,
    within = "",
): Promise<string | undefined> => {
    const item = items[0];
    if (items.length !== 1 || !item || !itemName(item).endsWith(".svg"))
        throw new Error(t("Choose one SVG file"));
    if (item instanceof File && !squareSvg(await item.text()))
        throw new Error(t("SVG requires a viewBox or width and height"));
    return (
        await placeFiles(items, id, {
            within,
            copy: item instanceof File && standardFiles.has(item),
        })
    )?.paths[0];
};

export const chooseProjectIcon = async (id: string, within = ""): Promise<FileItem | undefined> => {
    const workspace = pageWorkspace(id);
    const snapshot = await workspace.request<FileSnapshot>("files", { action: "read" });
    const body = document.createElement("div");
    body.className = "icon-picker";
    const search = document.createElement("input");
    search.type = "search";
    const list = document.createElement("div");
    list.className = "icon-picker-list";
    const section = (title: string) => {
        const container = document.createElement("section");
        const heading = document.createElement("h3");
        heading.textContent = title;
        const grid = document.createElement("div");
        grid.className = "icon-picker-grid";
        container.append(heading, grid);
        list.append(container);
        return grid;
    };
    const standard = section(t("Standard icons"));
    const project = section(t("Project SVG files"));
    const empty = document.createElement("p");
    empty.textContent = t("No matching SVG files");
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".svg,image/svg+xml";
    input.hidden = true;
    const browse = document.createElement("button");
    browse.type = "button";
    browse.textContent = t("Choose from device");
    browse.onclick = () => input.click();
    let result: FileItem | undefined;
    const pick = (file: FileItem) => {
        result = file;
        body.closest("dialog")?.close("pick");
    };
    input.onchange = () => {
        if (input.files?.[0]) pick(input.files[0]);
    };
    const observer = new IntersectionObserver(
        (entries) => {
            for (const { target, isIntersecting } of entries) {
                if (!isIntersecting || !(target instanceof HTMLButtonElement)) continue;
                observer.unobserve(target);
                const file = target.title;
                const img = target.querySelector("img");
                void workspace
                    .request<string>("files", { action: "icon-preview", file })
                    .then((src) => {
                        if (img) img.src = src;
                    })
                    .catch(() => {
                        target.disabled = true;
                        target.title = t("Invalid SVG · {path}", { path: file });
                    });
            }
        },
        { root: list },
    );
    for (const { name, keywords, svg } of STANDARD_ICONS) {
        const button = document.createElement("button");
        button.type = "button";
        button.title = name;
        button.dataset.search = `${name} ${keywords}`;
        const img = document.createElement("img");
        img.alt = "";
        img.src = `data:image/svg+xml,${encodeURIComponent(svg)}`;
        const label = document.createElement("strong");
        label.textContent = name;
        button.append(img, label);
        button.onclick = () => {
            const file = new File([svg], `${name}.svg`, { type: "image/svg+xml" });
            standardFiles.add(file);
            pick(file);
        };
        standard.append(button);
    }
    for (const { path } of snapshot.files.filter(
        (file) => file.path.startsWith(within) && file.path.endsWith(".svg"),
    )) {
        const button = document.createElement("button");
        button.type = "button";
        button.title = path;
        button.dataset.search = path.toLowerCase();
        button.setAttribute("aria-label", path);
        const img = document.createElement("img");
        img.alt = "";
        const name = document.createElement("strong");
        name.textContent = itemName(path);
        const dir = document.createElement("small");
        dir.textContent = path.slice(0, -name.textContent.length) || t("Project root");
        button.append(img, name, dir);
        button.onclick = () => pick(path);
        project.append(button);
        observer.observe(button);
    }
    const filter = () => {
        const query = search.value.trim().toLowerCase();
        for (const button of list.querySelectorAll("button"))
            button.hidden = !button.dataset.search?.includes(query);
        for (const container of list.querySelectorAll("section"))
            container.hidden = !container.querySelector("button:not([hidden])");
        empty.hidden = !!list.querySelector("section:not([hidden])");
    };
    search.oninput = filter;
    filter();
    body.append(titledField(t("Search SVG files"), search), list, empty, input, browse);
    try {
        const answer = await showDialog(t("Choose an icon"), body, [
            { value: "", label: t("Cancel") },
        ]);
        return answer === "pick" ? result : undefined;
    } finally {
        observer.disconnect();
    }
};
