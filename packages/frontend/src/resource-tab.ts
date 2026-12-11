/** Also embedded in standalone readers. The new browsing context inherits the resource base URL. */
export function mountResourceTabs(doc: Document, blockDownloads?: () => void): void {
    doc.addEventListener("click", (event) => {
        const button =
            event.target instanceof Element
                ? event.target.closest<HTMLButtonElement>("button[data-resource-open-tab]")
                : null;
        if (!button) return;
        const id = button.getAttribute("aria-controls");
        const source = id ? doc.getElementById(id) : button.closest(".downloadable-resource");
        const media = source?.querySelector(
            "iframe[data-doc-figure-frame], img, video, object[type='application/pdf']",
        );
        if (!media) return;
        const tab = window.open("", "_blank");
        if (!tab) return;
        tab.opener = null;
        const page = tab.document;
        page.title = button.dataset.resourceOpenTab?.split("/").pop() ?? doc.title;
        page.documentElement.lang = doc.documentElement.lang;
        const viewport = page.createElement("meta");
        viewport.name = "viewport";
        viewport.content = "width=device-width, initial-scale=1";
        const theme = getComputedStyle(media);
        page.documentElement.style.colorScheme = theme.colorScheme;
        page.documentElement.style.background = theme.getPropertyValue("--doc-bg");
        const style = page.createElement("style");
        style.textContent =
            "body{margin:0;min-height:100dvh;display:grid;place-items:center}img,video{display:block;max-width:100%;max-height:100dvh}iframe,object{display:block;width:100%;height:100dvh;border:0}";
        page.head.append(viewport, style);
        if (media instanceof HTMLIFrameElement) {
            const frame = page.createElement("iframe");
            frame.title = media.title;
            frame.sandbox.value = media.sandbox.contains("allow-scripts") ? "allow-scripts" : "";
            frame.referrerPolicy = "no-referrer";
            const figure = new DOMParser().parseFromString(media.srcdoc, "text/html");
            const paneTheme = media.closest<HTMLElement>("[data-theme]")?.dataset.theme;
            figure.documentElement.dataset.docTheme =
                paneTheme === "dark" || paneTheme === "light"
                    ? paneTheme
                    : matchMedia("(prefers-color-scheme: dark)").matches
                      ? "dark"
                      : "light";
            figure.documentElement.style.overflow = "auto";
            figure.body.style.overflow = "visible";
            frame.srcdoc = `<!doctype html>${figure.documentElement.outerHTML}`;
            page.body.append(frame);
        } else if (media instanceof HTMLImageElement) {
            const image = page.createElement("img");
            image.alt = media.alt;
            image.src = media.currentSrc || media.src;
            page.body.append(image);
        } else if (media instanceof HTMLVideoElement) {
            const video = page.createElement("video");
            video.controls = true;
            video.playsInline = true;
            video.src = media.currentSrc || media.src;
            page.body.append(video);
        } else if (media instanceof HTMLObjectElement) {
            const pdf = page.createElement("object");
            pdf.type = "application/pdf";
            pdf.data = media.data;
            pdf.ariaLabel = media.ariaLabel;
            page.body.append(pdf);
        }
        if (blockDownloads) {
            const script = page.createElement("script");
            script.textContent = `var __name = (f) => f; (${blockDownloads.toString()})();`;
            page.body.append(script);
        }
    });
}
