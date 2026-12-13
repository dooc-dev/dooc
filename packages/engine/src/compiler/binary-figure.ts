import { imageSize } from "image-size";
import type { FigureEntry } from "../core/content-types.js";
import { escapeHtml } from "../core/escape-html.js";
import { PDF_VIEWPORT } from "../core/figure-frame.js";
import { fileExtension } from "../core/files.js";
import { closeSync, openSync, readFileSync, readSync, statSync } from "./host.js";

const IMAGE_MIME: Record<string, string> = {
    png: "image/png",
    webp: "image/webp",
    gif: "image/gif",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
};

// JPEG frame markers can follow variable-length EXIF and color profile segments.
const headerBytes: Record<string, number> = {
    png: 24,
    gif: 10,
    webp: 30,
    jpg: 64 * 1024,
    jpeg: 64 * 1024,
    pdf: 5,
};

const readHeader = (path: string, length: number): Buffer => {
    const buffer = Buffer.alloc(length);
    if (!length) return buffer;
    const fd = openSync(path, "r");
    try {
        const count = readSync(fd, buffer, 0, length, 0);
        return buffer.subarray(0, count);
    } finally {
        closeSync(fd);
    }
};

const imageDimensions = (data: Uint8Array, mime: string): FigureEntry["dimensions"] => {
    try {
        const { type, width, height, orientation } = imageSize(data);
        if (!type || IMAGE_MIME[type] !== mime || !(width > 0 && height > 0)) return;
        return orientation && orientation >= 5 && orientation <= 8
            ? { width: height, height: width }
            : { width, height };
    } catch {
        // A short or unrecognized header still gets the usual unsized preview.
        return undefined;
    }
};

export const loadBinaryFigure = (
    name: string,
    file: string,
    checkedPath: () => string,
    inlineLimit?: number,
): FigureEntry => {
    const path = checkedPath();
    const ext = fileExtension(file);
    const mime = IMAGE_MIME[ext];
    const kind = mime ? "image" : ext === "pdf" ? "pdf" : "video";
    // The PDF object and both fallback links contain the same base64 data.
    const deferred =
        inlineLimit !== undefined &&
        Math.ceil(statSync(path).size / 3) * 4 * (kind === "pdf" ? 3 : 1) > inlineLimit;
    const data = deferred ? readHeader(path, headerBytes[ext] ?? 0) : readFileSync(path);
    if (kind === "pdf" && data.subarray(0, 5).toString("ascii") !== "%PDF-")
        throw new Error("Expected a PDF file beginning with %PDF-");
    const dimensions = mime ? imageDimensions(data, mime) : undefined;
    const render = (base64: string): string => {
        if (kind === "image") {
            const size = dimensions
                ? ` width="${dimensions.width}" height="${dimensions.height}"`
                : "";
            return `<img${size} src="data:${mime};base64,${base64}" alt="${name}">`;
        }
        if (kind === "video")
            return `<video data-dooc-video controls playsinline preload="metadata" aria-label="Video preview" src="data:video/${ext};base64,${base64}"></video>`;
        const uri = `data:application/pdf;base64,${base64}`;
        const download = `<a href="${uri}" download="${escapeHtml(file.split("/").at(-1) ?? "document.pdf")}" data-i18n="Download PDF">Download PDF</a>`;
        return `<object type="application/pdf" data="${uri}" aria-label="PDF preview" style="display:block;${PDF_VIEWPORT}">${download}</object>${download}`;
    };
    const figure = { name, file, kind, dimensions } as const;
    if (!deferred) return { ...figure, markup: render(data.toString("base64")) };
    let markup: string | undefined;
    return {
        ...figure,
        deferred: true,
        get markup() {
            markup ??= render(readFileSync(checkedPath()).toString("base64"));
            return markup;
        },
    };
};
