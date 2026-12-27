import { unzipSync } from "fflate";

const jsonLimit = 16 * 1024 * 1024;
const archiveLimit = 64 * 1024 * 1024;
const maxEntries = 1024;
const decoder = new TextDecoder();

export interface Animation {
    nm?: string;
    w: number;
    h: number;
    fr: number;
    ip: number;
    op: number;
    layers: unknown[];
    assets?: {
        id?: string;
        nm?: string;
        xt?: boolean;
        p?: string;
        u?: string;
        e?: number;
        t?: number;
        layers?: unknown[];
        w?: number;
        h?: number;
    }[];
    chars?: { t?: number; data?: { refId?: string } }[];
    fonts?: { list: { fPath?: string; fClass?: string }[] };
    segments?: unknown[];
    slots?: unknown;
}

function isAnimation(input: unknown): input is Animation {
    const data = input as Animation;
    return (
        !!data &&
        Number.isFinite(data.w) &&
        data.w > 0 &&
        Number.isFinite(data.h) &&
        data.h > 0 &&
        Number.isFinite(data.fr) &&
        data.fr > 0 &&
        Number.isFinite(data.ip) &&
        Number.isFinite(data.op) &&
        data.op - data.ip >= 1 &&
        Array.isArray(data.layers) &&
        (!data.assets || Array.isArray(data.assets)) &&
        (!data.fonts || Array.isArray(data.fonts.list))
    );
}

export async function matchesLottie(file: File) {
    if (/\.lottie$/i.test(file.name)) return true;
    if (file.size > jsonLimit) return false;
    try {
        return isAnimation(JSON.parse(await file.text()));
    } catch {
        return false;
    }
}

function offlineAnimation(source: string, images: Map<string, string>) {
    const data: unknown = JSON.parse(source);
    if (!isAnimation(data)) throw new Error("Invalid Lottie animation.");
    if (
        data.w > 16384 ||
        data.h > 16384 ||
        data.fr > 1000 ||
        data.op - data.ip > 1_000_000 ||
        data.layers.length > 4096 ||
        (data.fonts?.list.length ?? 0) > 128 ||
        (data.assets?.length ?? 0) > maxEntries
    )
        throw new Error("This Lottie animation is too large to preview.");
    if (data.segments?.length) throw new Error("This animation uses external segments.");
    // No segment requests, external fonts or slot overrides of image paths.
    delete data.segments;
    delete data.slots;
    for (const font of data.fonts?.list ?? []) {
        delete font.fPath;
        delete font.fClass;
    }
    let pixels = 0;
    for (const asset of data.assets ?? []) {
        if (Array.isArray(asset.layers)) {
            delete asset.p;
            delete asset.u;
            continue;
        }
        if (asset.t || typeof asset.p !== "string" || !asset.p)
            throw new Error("Only embedded Lottie images are supported.");
        const { w = 0, h = 0 } = asset;
        pixels += w * h;
        if (
            !Number.isFinite(pixels) ||
            w < 0 ||
            h < 0 ||
            w > 8192 ||
            h > 8192 ||
            pixels > 16_777_216
        )
            throw new Error("The Lottie images are too large to preview.");
        if (!/^data:image\/(?:png|jpe?g|webp|gif);base64,/i.test(asset.p)) {
            const path = `${asset.u ?? ""}${asset.p}`.replace(/^(?:\.\.\/)?(?:i|images)\//, "");
            const image = images.get(path);
            if (!image) throw new Error("Include all raster images in the Lottie file.");
            asset.p = image;
        }
        asset.e = 1;
        delete asset.u;
    }
    return data;
}

export async function openLottie(file: File, signal: AbortSignal) {
    const archive = /\.lottie$/i.test(file.name);
    if (file.size > (archive ? archiveLimit : jsonLimit))
        throw new Error("Lottie previews support up to 16 MiB of JSON or a 64 MiB archive.");
    const images = new Map<string, string>();
    if (!archive) {
        const text = await file.text();
        signal.throwIfAborted();
        return { names: [file.name], load: () => offlineAnimation(text, images) };
    }
    const bytes = await file.arrayBuffer();
    signal.throwIfAborted();
    let size = 0;
    let entries = 0;
    const files = unzipSync(new Uint8Array(bytes), {
        filter(entry) {
            size += Math.max(entry.size, entry.originalSize);
            if (size > archiveLimit || ++entries > maxEntries)
                throw new Error("The unpacked Lottie file exceeds 64 MiB or 1,024 entries.");
            return /^(manifest\.json|(?:a|animations)\/[^/]+\.json|(?:i|images)\/.+\.(png|jpe?g|webp|gif))$/i.test(
                entry.name,
            );
        },
    });
    const manifest = files["manifest.json"];
    if (!manifest) throw new Error("Missing dotLottie manifest.");
    if (manifest.byteLength > jsonLimit) throw new Error("The dotLottie manifest is too large.");
    const metadata: { animations: { id: string }[]; initial?: { animation?: string } } = JSON.parse(
        decoder.decode(manifest),
    );
    if (!Array.isArray(metadata.animations) || metadata.animations.length > maxEntries)
        throw new Error("Invalid dotLottie animation list.");
    const names = metadata.animations.map((entry) => entry?.id);
    if (
        !names.length ||
        names.some((id) => !id || typeof id !== "string" || id.includes("/")) ||
        new Set(names).size !== names.length
    )
        throw new Error("The dotLottie manifest lists no valid animations.");
    const initial = metadata.initial?.animation;
    if (initial && names.includes(initial))
        names.unshift(...names.splice(names.indexOf(initial), 1));
    signal.addEventListener("abort", () => {
        for (const url of images.values()) URL.revokeObjectURL(url);
    });
    for (const [path, image] of Object.entries(files)) {
        if (!/^(i|images)\//.test(path)) continue;
        const name = path.slice(path.indexOf("/") + 1);
        if (images.has(name)) continue;
        const ext = path.split(".").at(-1)?.toLowerCase();
        const blob = new Blob([new Uint8Array(image)], {
            type: `image/${ext === "jpg" ? "jpeg" : ext}`,
        });
        images.set(name, URL.createObjectURL(blob));
    }
    return {
        names,
        load(id: string) {
            const entry = files[`a/${id}.json`] ?? files[`animations/${id}.json`];
            if (!entry) throw new Error("The animation is missing from the dotLottie archive.");
            if (entry.byteLength > jsonLimit) throw new Error("Animation JSON exceeds 16 MiB.");
            return offlineAnimation(decoder.decode(entry), images);
        },
    };
}
