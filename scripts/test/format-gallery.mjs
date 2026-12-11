import { FORMAT_META_FIELDS } from "../../packages/engine/src/core/format-collections.ts";
import { blocksHtml } from "../../packages/engine/src/core/html.ts";
import { mountResourceExpand } from "../../packages/frontend/src/resource-download.ts";
import { mountResourceLibrary } from "../../packages/frontend/src/resource-library-ui.ts";
import { mountVideos } from "../../packages/frontend/src/video-ui.ts";

window.testFormatGallery = async () => {
    const assert = (value, message) => {
        if (!value) throw new Error(message);
    };
    const tick = () =>
        new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const figures = new Map();
    const downloads = new Map();
    const portrait = document.createElement("canvas");
    portrait.width = 200;
    portrait.height = 2000;
    const records = [
        "assets/a.svg",
        "assets/b.png",
        "assets/c.svg",
        "assets/d.svg",
        "movies/demo.webm",
    ].map((file, index) => {
        const format = file.split(".").at(-1);
        const data = {
            file,
            folder: file.split("/")[0],
            format,
            traits: ["media"],
            kind: "file",
            line: 1,
        };
        const name = `preview-${index}`;
        figures.set(name, {
            name,
            file,
            kind: format === "webm" ? "video" : format === "png" ? "image" : "svg",
            markup:
                format === "webm"
                    ? '<video data-dooc-video controls preload="none" aria-label="Demo video"></video>'
                    : format === "png"
                      ? `<img src="${portrait.toDataURL()}" alt="Portrait">`
                      : `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${index === 0 ? "200 2000" : "2000 200"}"><rect width="100%" height="100%" fill="teal"/></svg>`,
        });
        downloads.set(file, `data:text/plain,${encodeURIComponent(file)}`);
        return {
            file,
            data,
            content: JSON.stringify(data),
            preview: [{ type: "figureRef", name }],
        };
    });
    const host = document.createElement("main");
    host.style.width = "780px";
    host.style.maxWidth = "100%";
    host.innerHTML = blocksHtml(
        [
            {
                type: "code",
                lang: "json",
                lines: [],
                subformat: {
                    resource: true,
                    ext: "format/media",
                    schema: "format/media.schema.json",
                    format: "json",
                    fields: FORMAT_META_FIELDS,
                    records,
                },
                embed: { view: "grid", columns: 3, rows: 2, fields: ["folder"] },
            },
        ],
        { figures, downloads },
    );
    document.body.append(host);
    mountResourceLibrary();
    mountResourceExpand();
    mountVideos(document);
    const root = host.querySelector(".format-collection");
    const cards = () => [...root.querySelectorAll(".format-card")];
    const layout = () => root.querySelector("[data-format-layout]");
    const resizeKey = (key) =>
        root
            .querySelector("[data-format-grid-resize]")
            .dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    const closeLayout = () => {
        root.querySelector(".format-layout-popover").hidePopover();
        layout().focus();
    };
    try {
        await tick();
        assert(cards().length === 5, "Grid defaults show up to columns times rows");
        await root.querySelector(".format-preview img").decode();
        for (const media of root.querySelectorAll(
            '.format-preview :is(img, iframe[data-doc-figure-frame="svg"])',
        )) {
            const preview = media.closest(".format-preview");
            const box = media.getBoundingClientRect();
            const frame = preview.getBoundingClientRect();
            assert(
                preview.scrollWidth === preview.clientWidth &&
                    preview.scrollHeight === preview.clientHeight &&
                    box.width > 0 &&
                    box.height > 0 &&
                    box.left >= frame.left &&
                    box.right <= frame.right &&
                    box.top >= frame.top &&
                    box.bottom <= frame.bottom,
                "The whole image fits in its card without scrolling",
            );
        }
        assert(
            root.querySelectorAll(".format-card-header [data-resource-expand]").length === 5,
            "Every expansion action belongs to its card header",
        );
        assert(
            !root.querySelector(
                ".format-preview [data-resource-download], .format-preview [data-resource-expand]",
            ),
            "Preview content has no overlay actions",
        );
        assert(
            cards().every((card) => !card.querySelector(":scope > .subformat-card-meta")),
            "Cards have no metadata or folder footer",
        );
        assert(
            layout().textContent === "3×2",
            "The layout control only labels its exact dimensions",
        );
        assert(
            cards()[0].querySelector(".format-card-header").getBoundingClientRect().height <= 36,
            "Card headers stay compact without shrinking the action targets",
        );
        assert(
            getComputedStyle(cards()[0].querySelector(".format-card-header")).borderBottomStyle ===
                "solid",
            "A rule separates the header from the preview",
        );
        assert(
            root.querySelector('[data-format-display][aria-expanded="false"]'),
            "Secondary settings start collapsed",
        );
        const first = cards()[0];
        const download = first.querySelector(".format-card-header [data-resource-download]");
        assert(
            download.download === "a.svg" &&
                decodeURIComponent(download.href).endsWith("assets/a.svg"),
            "Header download retains its real source URL and filename",
        );
        first.querySelector("[data-resource-expand]").click();
        await tick();
        const dialog = root.querySelector(".resource-modal:popover-open");
        assert(dialog?.querySelector("iframe"), "Header expansion targets the matching preview");
        assert(!dialog.querySelector(".format-card-header"), "Expansion excludes card chrome");
        dialog.querySelector("[data-close]").click();
        await tick();
        layout().click();
        const editorBox = root.querySelector("[data-format-grid-resize]").getBoundingClientRect();
        const cellBoxes = [
            ...root.querySelectorAll("[data-format-grid-resize] .format-grid-boxes > rect"),
        ].map((cell) => cell.getBoundingClientRect());
        assert(
            Math.abs(editorBox.width - editorBox.height) < 1 &&
                cellBoxes.every((box) => Math.abs(box.width - box.height) < 1),
            "The editor and its cells remain square for unequal row and column counts",
        );
        assert(cellBoxes[1].left - cellBoxes[0].right >= 4, "Square cells keep visible spacing");
        const gripBox = root
            .querySelector("[data-format-grid-resize] .format-grid-grip")
            .getBoundingClientRect();
        const lastCell = cellBoxes.at(-1);
        assert(
            gripBox.left >= lastCell.left &&
                gripBox.top >= lastCell.top &&
                gripBox.right <= lastCell.right + 1 &&
                gripBox.bottom <= lastCell.bottom + 1,
            "The grip belongs to the last grid cell",
        );
        resizeKey("ArrowLeft");
        resizeKey("ArrowUp");
        closeLayout();
        assert(
            cards().length === 2 &&
                root.querySelector(".subformat-embed-toolbar .format-page-count").textContent ===
                    "1 / 3",
            "Resizing changes the grid and toolbar page count",
        );
        assert(document.activeElement === layout(), "Grid selection returns focus to its trigger");
        const boardBox = root.querySelector("[data-subformat-board]").getBoundingClientRect();
        const rails = [...root.querySelectorAll("[data-format-page]")].map((button) =>
            button.getBoundingClientRect(),
        );
        assert(
            rails.every(
                (rail) =>
                    rail.height === boardBox.height && rail.y === boardBox.y && rail.width === 28,
            ) &&
                rails[0].right <= boardBox.left &&
                rails[1].left >= boardBox.right,
            "Page rails fill the gallery height without covering content",
        );
        root.querySelector('[data-format-page="1"]').click();
        assert(
            root.querySelector(".format-page-count").textContent === "2 / 3",
            "Page arrows advance the toolbar page number",
        );
        root.querySelector('[data-format-page="1"]').click();
        assert(
            cards().length === 1 && document.activeElement?.dataset.formatPage === "-1",
            "The last page retains focus on an available arrow",
        );
        const video = root.querySelector("video");
        Object.defineProperty(video, "duration", { configurable: true, value: 10 });
        let played = false;
        video.play = async () => {
            played = true;
        };
        video.dispatchEvent(new Event("loadedmetadata"));
        await tick();
        const player = video.closest(".video-player");
        const bar = player.querySelector(".video-controls");
        assert(
            !bar.hidden && bar.getBoundingClientRect().top >= video.getBoundingClientRect().bottom,
            "Playback controls sit below the video",
        );
        bar.querySelector('[aria-label="Play"]').click();
        await tick();
        assert(played, "The card play button controls its video");
        const seek = bar.querySelector(".video-seek");
        seek.value = "4";
        seek.dispatchEvent(new Event("input"));
        assert(video.currentTime === 4, "Seeking controls the same video");
        host.style.width = "290px";
        await tick();
        assert(
            player.querySelector(".video-controls").getBoundingClientRect().right <=
                video.closest(".format-card").getBoundingClientRect().right,
            "Video controls remain inside a narrow card",
        );
        cards()[0].querySelector("[data-resource-expand]").click();
        await tick();
        assert(
            root.querySelectorAll(".resource-stage .video-player").length === 1,
            "Expanded video initializes only one playback bar",
        );
        const expandedPlay = root.querySelector('.resource-stage [aria-label="Play"]');
        const playBox = expandedPlay.getBoundingClientRect();
        assert(
            expandedPlay.contains(
                document.elementFromPoint(
                    playBox.x + playBox.width / 2,
                    playBox.y + playBox.height / 2,
                ),
            ),
            "The expansion surface does not block video controls",
        );
        const expandedSeek = root.querySelector(".resource-stage .video-seek");
        assert(
            expandedSeek.dispatchEvent(
                new KeyboardEvent("keydown", {
                    key: "ArrowRight",
                    bubbles: true,
                    cancelable: true,
                }),
            ),
            "Expanded video preserves native slider keyboard controls",
        );
        root.querySelector(".resource-modal:popover-open [data-close]").click();
        await tick();
        layout().click();
        resizeKey("ArrowDown");
        closeLayout();
        assert(
            cards().length === 4 &&
                root.querySelector(".format-page-count").textContent === "1 / 2",
            "New dimensions reset to the first page",
        );
        layout().click();
        for (let index = 0; index < 14; index++) resizeKey("ArrowLeft");
        assert(
            root.querySelector(".format-grid-size output").textContent === "1 × 2",
            "Columns cannot fall below one",
        );
        for (let index = 0; index < 14; index++) resizeKey("ArrowRight");
        assert(
            root.querySelector(".format-grid-size output").textContent === "12 × 2",
            "Columns respect the URL dimension limit",
        );
        assert(
            root.querySelectorAll("[data-format-grid-resize] rect").length === 2 &&
                root.querySelector("[data-format-grid-resize] .format-grid-ellipsis"),
            "Large grids use two diagonal squares and a wave while preserving the exact dimension label",
        );
        for (let index = 0; index < 10; index++) resizeKey("ArrowLeft");
        assert(
            root.querySelectorAll("[data-format-grid-resize] rect").length === 4 &&
                !root.querySelector("[data-format-grid-resize] .format-grid-ellipsis"),
            "Returning to a small grid restores all its squares",
        );
        closeLayout();
        root.querySelector('[data-format-view="list"]').click();
        await tick();
        assert(
            root.querySelectorAll(".subformat-list-record").length === 5 &&
                !root.querySelector(".format-gallery"),
            "List view uses all records without grid pagination",
        );
        assert(
            root.querySelectorAll(".format-list-preview[inert]").length === 5 &&
                !root.querySelector(".format-list-preview .video-controls"),
            "List rows retain small inert previews without playback bars",
        );
        const videoRow = root.querySelector('article[data-record-file="movies/demo.webm"]');
        videoRow.querySelector("[data-resource-expand]").click();
        await tick();
        assert(
            root.querySelector(".resource-stage video") &&
                root.querySelector(".resource-stage .video-controls"),
            "List video expansion restores live playback controls",
        );
        assert(
            root.querySelector(".resource-stage video").getBoundingClientRect().width > 300 &&
                root.querySelector('.resource-stage [aria-label="Play"]').getBoundingClientRect()
                    .width <= 32 &&
                getComputedStyle(root.querySelector(".resource-modal [data-close]")).opacity ===
                    "1",
            "Expansion uses the full preview width with native-size controls and a visible close button",
        );
        root.querySelector(".resource-modal:popover-open [data-close]").click();
        await tick();
        root.querySelector('[data-format-view="table"]').click();
        assert(root.querySelectorAll("tbody tr").length === 5, "Table view retains records");
        root.querySelector('[data-format-view="grid"]').click();
        assert(cards().length === 4, "Returning to Grid retains the chosen layout");
        root.querySelector("[data-format-display]").click();
        assert(root.querySelector(".format-display-fields:popover-open"), "Display opens a popup");
        root.querySelector('[data-subformat-setting="sort_order"]').click();
        root.querySelector('[data-setting-value="desc"]').click();
        assert(
            root.querySelector(".format-display-fields:popover-open"),
            "Display stays open when a nested setting changes",
        );
        root.querySelector(".format-display-fields").hidePopover();
        root.querySelector("[data-subformat-filters]").click();
        assert(
            root.querySelector(".format-filter-popover:popover-open"),
            "Filters open above the gallery",
        );
        root.querySelector("[data-filter-add]").click();
        const field = root.querySelector("[data-filter-field]");
        field.value = "folder";
        field.dispatchEvent(new Event("change"));
        root.querySelector("[data-filter-value]").value = "movies";
        root.querySelector(".format-filter-popover").requestSubmit();
        assert(cards().length === 1, "Filter submission narrows the grid");
        root.querySelector("[data-subformat-filters]").click();
        root.querySelector("[data-filter-clear]").click();
        assert(cards().length === 4, "Clearing filters restores the grid");
        root.querySelector("[data-format-view-cycle]").click();
        assert(
            root.querySelectorAll(".format-list-preview").length === 5,
            "The compact view button cycles to List",
        );
        root.querySelector("[data-format-view-cycle]").click();
        assert(
            root.querySelectorAll("tbody tr").length === 5,
            "The compact view button cycles to Table",
        );
        root.querySelector("[data-format-view-cycle]").click();
        assert(cards().length === 5, "Expand displays every matching card");
        assert(
            !root.querySelector("[data-format-page], [data-format-layout]"),
            "Expand has no pages or row setting",
        );
        const columns = root.querySelector("[data-format-columns]");
        columns.value = "3";
        columns.dispatchEvent(new Event("change"));
        assert(
            getComputedStyle(root.querySelector(".subformat-cards")).gridTemplateColumns.split(" ")
                .length === 3,
            "Expand honors its column count",
        );
        root.querySelector("[data-format-view-cycle]").click();
        assert(
            cards().length === 5,
            "Grid keeps the new column count and its configured row count",
        );
        root.querySelector("[data-subformat-search]").click();
        const search = root.querySelector("[data-resource-search]");
        search.value = "missing";
        search.dispatchEvent(new Event("input", { bubbles: true }));
        assert(
            !cards().length && root.querySelector(".format-page-count").textContent === "0 / 0",
            "Empty searches have a clear page count and no cards",
        );
        assert(
            [...root.querySelectorAll("[data-format-page]")].every((button) => button.disabled),
            "Empty searches disable both arrows",
        );
    } finally {
        host.remove();
    }
};
