import { type Layer, readPsd } from "ag-psd";

const limit = 64 * 1024 * 1024;

export interface LayerNode {
    layer: Layer;
    visibility: "Visible" | "Hidden" | "Hidden by group";
    children?: LayerNode[];
}

export function layerTree(items: Layer[]) {
    let layers = 0;
    let groups = 0;
    let hasHidden = false;
    function visit(stack: Layer[], depth: number, parentHidden: boolean): LayerNode[] {
        if (depth > 64) throw new Error("Too many nested Photoshop groups.");
        // ag-psd stores each stack bottom first. Keep its original order and visibility intact.
        const nodes: LayerNode[] = [];
        for (let i = stack.length - 1; i >= 0; i--) {
            if (layers + groups >= 2000) throw new Error("Too many Photoshop layers.");
            const layer = stack[i];
            if (!layer) continue;
            const visibility = layer.hidden
                ? "Hidden"
                : parentHidden
                  ? "Hidden by group"
                  : "Visible";
            hasHidden ||= !!layer.hidden;
            const node: LayerNode = { layer, visibility };
            if (layer.children) {
                groups++;
                node.children = visit(layer.children, depth + 1, visibility !== "Visible");
            } else {
                layers++;
            }
            nodes.push(node);
        }
        return nodes;
    }
    const nodes = visit(items, 0, false);
    return { nodes, layers, groups, hasHidden };
}

// The decoder's memory limit applies while parsing, not to the lazy per-layer bitmap helpers.
export function checkBitmap(width: number, height: number, depth = 8) {
    if (width < 1 || height < 1) throw new Error("This layer has no pixel data.");
    if (width > 8192 || height > 8192 || width * height * 4 * Math.max(1, depth / 8) > limit)
        throw new Error("The Photoshop bitmap is too large to preview.");
}

export async function openPsd(file: File) {
    if (file.size > limit) throw new Error("Photoshop previews support files up to 64 MiB.");
    const data = await file.arrayBuffer();
    if (data.byteLength < 26 || new DataView(data).getUint32(0) !== 0x38425053)
        throw new Error("Invalid Photoshop document.");
    const document = readPsd(data, {
        useRawData: true,
        skipThumbnail: true,
        skipLinkedFilesData: true,
        imageResourcesWhitelist: [],
        totalMemoryLimit: limit,
    });
    checkBitmap(document.width, document.height, document.bitsPerChannel);
    return { document, ...layerTree(document.children ?? []) };
}
