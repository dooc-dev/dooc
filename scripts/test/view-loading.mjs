import {
    deferredFigureHtml,
    mountFigurePreviews,
} from "../../packages/frontend/src/figure-preview.ts";
import { mountFileViewers } from "../../packages/frontend/src/file-viewer-host.ts";
import { mountPlugins } from "../../packages/frontend/src/plugins-ui.ts";
import { readWithVisibleRetry } from "../../packages/frontend/src/visible-read.ts";

// Bundle with esbuild and run testViewLoading() in a browser on a local HTTP origin.
window.testViewLoading = async () => {
    const assert = (value, message) => {
        if (!value) throw new Error(message);
    };
    const pause = () => new Promise((resolve) => setTimeout(resolve, 100));
    const wait = async (test) => {
        for (let i = 0; i < 60; i++) {
            if (test()) return;
            await pause();
        }
        throw new Error(`Timed out: ${test}`);
    };
    document.body.innerHTML =
        '<main style="height:400px;overflow:auto"><div id="first" data-embed-url="https://example.com/1">First</div><div style="height:2000px"></div><div id="last" data-embed-url="https://example.com/2">Last</div></main>';
    const calls = [];
    let release;
    const connect = mountPlugins(true);
    connect(async (input) => {
        calls.push(input);
        if (input.action === "resolve") return { plugin: "example", connected: true };
        if (input.action === "read") {
            await new Promise((resolve) => {
                release = resolve;
            });
            return { view: { blocks: [{ type: "text", text: "Loaded" }] }, user: { name: "Test" } };
        }
        if (input.action === "actions") return { actions: [] };
        throw new Error(`Unexpected ${input.action}`);
    });
    await wait(() => release);
    assert(
        calls.filter((call) => call.action === "resolve").length === 1,
        "Offscreen plugin was resolved eagerly",
    );
    assert(
        document.querySelector('#first [aria-busy="true"]'),
        "Slow plugin lacks a local loading state",
    );
    document.querySelector("#first").remove();
    release();
    await pause();
    assert(
        !document.querySelector("[data-plugin]"),
        "Removed plugin was restored by a late result",
    );
    release = undefined;
    document.querySelector("#last").scrollIntoView();
    await wait(() => release);
    release();
    await wait(() => document.querySelector('[data-ready="true"]'));
    assert(
        calls.filter((call) => call.action === "resolve").length === 2,
        "Scrolled plugin was not loaded",
    );
    connect(null);
    const figure = { name: "large", file: "large.svg", kind: "svg", markup: "x".repeat(100_001) };
    document.querySelector("main").innerHTML =
        `<div style="height:2000px"></div><dooc-file-view data-file="large.svg" data-standard="image"><figure class="fig">${deferredFigureHtml(figure)}</figure></dooc-file-view>`;
    document.querySelector("main").dataset.workspace = "preview-workspace";
    document.querySelector("main").scrollTop = 0;
    const originalFetch = window.fetch;
    let requests = 0;
    let sourceRequests = 0;
    window.fetch = async (url, _init, workspace) => {
        if (new URL(url, location.href).pathname === "/api/viewer-file") sourceRequests++;
        assert(workspace === "preview-workspace", "Preview used the wrong workspace");
        requests++;
        if (new URL(url, location.href).searchParams.get("file") === "wide.png") {
            await new Promise((resolve) => {
                release = resolve;
            });
            const canvas = document.createElement("canvas");
            canvas.width = 1600;
            canvas.height = 880;
            return new Response(
                `<img width="1600" height="880" src="${canvas.toDataURL()}" alt="Wide screenshot">`,
            );
        }
        if (requests === 1) return new Response("unavailable", { status: 503 });
        await new Promise((resolve) => {
            release = resolve;
        });
        return new Response('<iframe title="Large preview" sandbox="" srcdoc="Preview"></iframe>');
    };
    try {
        release = undefined;
        mountFileViewers();
        mountFigurePreviews(readWithVisibleRetry);
        const placeholder = document.querySelector("[data-figure-preview]");
        await pause();
        assert(requests === 0, "Offscreen preview fetched eagerly");
        assert(sourceRequests === 0, "The built-in viewer requested the offscreen source file");
        placeholder.scrollIntoView();
        await wait(() => requests === 1);
        assert(!placeholder.querySelector("button"), "A transient failure exposed a retry button");
        assert(
            placeholder.getAttribute("aria-busy") === "true",
            "The placeholder lost its loading state",
        );
        document.querySelector("main").scrollTop = 0;
        await new Promise((resolve) => setTimeout(resolve, 1100));
        assert(requests === 1, "A hidden preview retried");
        placeholder.scrollIntoView();
        await wait(() => release);
        assert(requests === 2, "A visible preview should retry automatically");
        await pause();
        assert(requests === 2, "A slow retry overlapped another request");
        release();
        await wait(() => document.querySelector("iframe"));
        assert(
            !document.querySelector("[data-figure-preview]"),
            "Placeholder survived successful loading",
        );
        release = undefined;
        document.querySelector("main").innerHTML = deferredFigureHtml(figure);
        await wait(() => release);
        assert(
            document.querySelector('[aria-busy="true"]'),
            "Inserted preview lacks loading state",
        );
        document.querySelector("main").innerHTML = "Next page";
        release();
        await pause();
        assert(
            document.querySelector("main").textContent === "Next page",
            "Late preview replaced the next page",
        );
        release = undefined;
        const wide = {
            ...figure,
            file: "wide.png",
            kind: "image",
            dimensions: { width: 1600, height: 880 },
        };
        document.querySelector("main").innerHTML =
            `<article><figure class="fig">${deferredFigureHtml(wide)}</figure><p>Next paragraph</p></article>`;
        const frame = document.querySelector("figure");
        await wait(() => release);
        const pending = frame.querySelector("[data-figure-preview]");
        assert(
            pending.querySelector('[role="status"]').textContent === "",
            "Unexpected loading text",
        );
        const sizes = [640, 320, 120, 1800];
        const measure = (element, width) => {
            frame.style.width = `${width}px`;
            const box = element.getBoundingClientRect();
            const next = frame.nextElementSibling.getBoundingClientRect().top - box.top;
            return [box.width, box.height, next];
        };
        const before = sizes.map((width) => measure(pending, width));
        release();
        await wait(() => frame.querySelector("img")?.naturalWidth === 1600);
        const image = frame.querySelector("img");
        for (const [i, width] of sizes.entries()) {
            const after = measure(image, width);
            assert(after[0] === width, "The deferred image should fill the text column");
            assert(
                after[1] === (after[0] * 880) / 1600,
                "The deferred image lost its aspect ratio",
            );
            assert(
                before[i].every((value, j) => value === after[j]),
                `Layout shifted at ${width}px: ${before[i]} to ${after}`,
            );
        }
        // Refreshing an image file mounts the viewer without the original figure wrapper.
        const viewer = document.createElement("dooc-viewer-image");
        viewer.append(image);
        frame.replaceWith(viewer);
        const article = viewer.closest("article");
        article.style.width = "320px";
        const box = image.getBoundingClientRect();
        assert(box.width === 320 && box.height === 176, "A refreshed image overflowed the article");
    } finally {
        window.fetch = originalFetch;
    }
    return {
        pluginRequests: calls.length,
        previewRequests: requests,
        checks: "automatic visible loading, workspace ownership, slow response, removal, retry, navigation",
    };
};
