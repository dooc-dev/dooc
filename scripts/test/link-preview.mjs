import { mountLinkPreviews } from "../../packages/frontend/src/link-preview.ts";

const testPreviews = async (network) => {
    const assert = (value, message) => {
        if (!value) throw new Error(message);
    };
    const wait = (ms = 700) => new Promise((resolve) => setTimeout(resolve, ms));
    const host = document.createElement("main");
    host.innerHTML = `<div data-workspace="other" style="position:fixed;right:8px;bottom:8px">
        <a id="preview-doc" href="/client/guide?lang=eng" title="Guide title" aria-describedby="existing"><span>Guide</span><b> document</b></a>
        <a id="preview-slow" href="/client/slow">Slow</a>
        <a id="preview-failed" href="/client/failed">Missing</a>
        <a id="preview-media" class="figref" href="/_files/file/shape.svg">Shape<span class="figpop"><svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg></span></a>
        <a id="preview-term" class="dictref" href="#term">Term<span class="dictpop">Definition</span></a>
        <a id="preview-published" href="#/published">Published</a>
        <a id="preview-external" href="https://preview.example/page">External</a>
        <a id="preview-download" href="/download" download>Download</a>
        <a id="preview-unsafe" href="javascript:void(0)">Unsupported</a>
        <a id="preview-anchor" href="#preview-section">Section</a>
        <div class="page-actions"><a id="preview-action" href="/client/guide">Control</a></div>
        <table><tbody><tr data-record-file="src/example.ts"><td><button type="button" data-subformat-record="0" id="preview-table">Example</button></td></tr></tbody></table>
        <article class="subformat-card"><div class="format-preview">Unrelated card</div><a id="preview-reference" href="/client/guide">Reference</a></article>
        <section id="preview-section"><h2>Section content</h2></section>
        </div><template data-route="published"><h1>Offline document</h1></template><template data-route="_files/file/src%2Fexample.ts"><pre>const example = 1;</pre></template>`;
    document.body.append(host);
    const sidebar = document.createElement("aside");
    sidebar.id = "sidebar";
    sidebar.innerHTML = '<a id="preview-navigation" href="/client/guide">Navigation</a>';
    document.body.append(sidebar);
    window.__doocClientBase = "/client/";
    const requests = [];
    let slow;
    mountLinkPreviews(async (url, init, workspace) => {
        requests.push({ url, init, workspace });
        if (url.includes("slow"))
            return new Promise((resolve) => {
                slow = resolve;
            });
        return new Response(JSON.stringify({ html: "<h1>Workspace document</h1>" }), {
            status: url.includes("failed") ? 404 : 200,
            headers: { "content-type": "application/json" },
        });
    }, network);
    const hover = async (id, pointerType = "mouse") => {
        const target = document.getElementById(id);
        target.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType }));
        await wait();
        return target;
    };
    const popup = () => document.querySelector(".link-preview");
    const content = () => popup()?.querySelector("iframe")?.srcdoc ?? "";
    const close = () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    try {
        const doc = document.getElementById("preview-doc");
        const point = (type, target = doc, extra = {}) =>
            target.dispatchEvent(
                new PointerEvent(type, { bubbles: true, pointerType: "mouse", ...extra }),
            );
        point("pointerover");
        await wait(300);
        assert(
            !popup() && !requests.length,
            "Passing over a link does not open or fetch its preview",
        );
        point("pointerout", doc, { relatedTarget: host });
        await wait();
        assert(
            !popup() && doc.title === "Guide title",
            "Leaving cancels the pending preview and restores its title",
        );
        point("pointerover");
        await wait(350);
        point("pointermove", doc, { clientX: 40 });
        await wait(350);
        assert(!popup(), "A moving pointer must pause before a preview opens");
        close();
        await hover("preview-navigation");
        await hover("preview-action");
        assert(!popup() && !requests.length, "Navigation and toolbar controls remain clear");
        doc.firstChild.dispatchEvent(
            new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" }),
        );
        doc.firstChild.dispatchEvent(
            new PointerEvent("pointerout", { bubbles: true, relatedTarget: doc.lastChild }),
        );
        doc.lastChild.dispatchEvent(
            new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" }),
        );
        await wait();
        assert(popup(), "Moving between children does not cancel delayed hover");
        assert(
            doc.getAttribute("aria-describedby") === "existing dooc-link-preview",
            "Tooltip extends the accessible description",
        );
        if (network) {
            assert(content().includes("Workspace document"), "Local document content is rendered");
            assert(
                requests[0].workspace === "other" &&
                    requests[0].url === "/api/page?lang=eng&route=%2Fguide",
                "Preview requests retain workspace ownership and strip the client base",
            );
        } else {
            assert(
                !requests.length && popup().textContent.includes("Preview unavailable"),
                "Offline previews do not fetch missing documents",
            );
        }
        const bounds = popup().getBoundingClientRect();
        assert(
            bounds.left >= 0 &&
                bounds.top >= 0 &&
                bounds.right <= innerWidth &&
                bounds.bottom <= innerHeight,
            "The popup stays inside the viewport near its lower right edge",
        );
        close();
        assert(
            !popup() &&
                doc.title === "Guide title" &&
                doc.getAttribute("aria-describedby") === "existing",
            "Closing restores the original title and description",
        );
        await hover("preview-media");
        assert(
            content().includes("<circle") && popup().querySelector("iframe").sandbox.length === 0,
            "Media reuses its existing script-free preview",
        );
        await hover("preview-term");
        assert(content().includes("Definition"), "Term definitions keep hover previews");
        await hover("preview-published");
        assert(content().includes("Offline document"), "Published routes use embedded templates");
        await hover("preview-anchor");
        assert(content().includes("Section content"), "In-page links preview their section");
        await hover("preview-table");
        assert(
            content().includes("const example = 1"),
            "Table source buttons resolve offline file previews",
        );
        if (network) {
            await hover("preview-reference");
            assert(
                content().includes("Workspace document") && !content().includes("Unrelated card"),
                "Reference links preview their own destination",
            );
        }
        close();
        await hover("preview-download");
        assert(!popup(), "Download actions do not become hover navigation");
        await hover("preview-unsafe");
        assert(!popup(), "Unsupported protocols never create frames");
        close();
        await hover("preview-media", "touch");
        assert(!popup(), "Touch interaction does not open hover previews");
        doc.focus();
        await wait();
        assert(popup(), "Keyboard focus opens a preview");
        assert(document.activeElement === doc, "Hover and focus previews never steal focus");
        close();
        let activated = 0;
        const activation = () => activated++;
        window.addEventListener("click", activation, true);
        try {
            doc.dispatchEvent(
                new PointerEvent("pointerdown", {
                    bubbles: true,
                    pointerType: "touch",
                    isPrimary: true,
                    pointerId: 1,
                    button: 0,
                }),
            );
            await wait();
            assert(popup()?.matches("dialog:modal"), "A stationary touch opens the overlay");
            doc.dispatchEvent(
                new PointerEvent("pointerup", {
                    bubbles: true,
                    pointerType: "touch",
                    pointerId: 1,
                }),
            );
            const released = new MouseEvent("click", {
                bubbles: true,
                cancelable: true,
                detail: 1,
            });
            doc.dispatchEvent(released);
            assert(
                released.defaultPrevented && activated === 0,
                "Long-press release is suppressed before window-level link actions",
            );
        } finally {
            window.removeEventListener("click", activation, true);
            close();
        }
        if (network) {
            await hover("preview-slow");
            assert(popup().textContent.includes("Loading"), "Slow reads show a loading state");
            const pending = requests.at(-1);
            await hover("preview-term");
            assert(pending.init.signal.aborted, "Leaving a link cancels its request");
            slow(
                new Response(JSON.stringify({ html: "<h1>Stale document</h1>" }), {
                    headers: { "content-type": "application/json" },
                }),
            );
            await wait();
            assert(
                content().includes("Definition") && !content().includes("Stale document"),
                "Late responses cannot replace a newer hover",
            );
            await hover("preview-failed");
            assert(
                popup().textContent.includes("Preview unavailable"),
                "Failed reads have an explicit fallback",
            );
        }
        await hover("preview-external");
        if (network) {
            const frame = popup().querySelector("iframe");
            assert(
                frame.src === "https://preview.example/page" &&
                    !frame.sandbox.contains("allow-same-origin"),
                "External previews remain sandboxed",
            );
        } else
            assert(
                !popup().querySelector("iframe"),
                "Offline publications do not load external frames",
            );
        document.dispatchEvent(new Event("scroll"));
        assert(!popup(), "Scrolling dismisses the detached hover context");
    } finally {
        close();
        host.remove();
        sidebar.remove();
    }
};

window.testLinkPreviews = () => testPreviews(true);
window.testOfflineLinkPreviews = () => testPreviews(false);
