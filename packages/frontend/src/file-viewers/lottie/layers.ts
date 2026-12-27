import type { Animation } from "./document.js";

export interface Layer {
    name: string;
    type: string;
    index?: number;
    parent?: Layer;
    hidden: boolean;
    start: number;
    stretch: number;
    remapped: boolean;
    inPoint?: number;
    outPoint?: number;
    asset?: string;
    children?: Layer[];
}

const types = new Map([
    [0, "Precomp"],
    [1, "Solid"],
    [2, "Image"],
    [3, "Null"],
    [4, "Shape"],
    [5, "Text"],
    [6, "Audio"],
    [13, "Camera"],
    [15, "Data"],
]);

const name = (value: unknown) => (typeof value === "string" ? value.slice(0, 256) : "");
const frame = (value: unknown) =>
    typeof value === "number" && Number.isFinite(value) ? value : undefined;
const index = (value: unknown) => {
    if (value === undefined) return;
    if (typeof value !== "number" || !Number.isSafeInteger(value))
        throw new Error("Invalid Lottie layer index.");
    return value;
};

// Snapshot the source before lottie-web resolves, mutates and copies each precomposition.
// Layer order and transform parenting are independent. Indices are local to one instance.
export function readLayers(data: Animation): Layer[] {
    const assets = new Map<string, NonNullable<Animation["assets"]>[number]>();
    const sizes = new Map<string, number>();
    for (const asset of data.assets ?? []) {
        if (asset.id === undefined) continue;
        if (assets.has(asset.id)) throw new Error("Duplicate Lottie asset ID.");
        assets.set(asset.id, asset);
    }
    const active = new Set<string>();
    let remaining = 4096;
    let budget = 32 * 1024 * 1024;
    function instance(id: string | undefined): Layer[] {
        const asset = id !== undefined ? assets.get(id) : undefined;
        if (!Array.isArray(asset?.layers) || id === undefined)
            throw new Error("Missing Lottie precomposition.");
        if (active.has(id)) throw new Error("Circular Lottie precomposition.");
        // The player clones repeated instances including shape and keyframe data.
        const size = sizes.get(id) ?? JSON.stringify(asset.layers).length;
        sizes.set(id, size);
        budget -= size;
        if (active.size >= 24 || budget < 0)
            throw new Error("The nested Lottie compositions are too large or too deep.");
        active.add(id);
        const result = composition(asset.layers);
        active.delete(id);
        return result;
    }

    function composition(items: unknown[]): Layer[] {
        remaining -= items.length;
        if (remaining < 0) throw new Error("The animation exceeds 4,096 layer instances.");
        const local = new Map<number, Layer>();
        const parents = new Map<Layer, number>();
        const result = items.map((item, order) => {
            if (!item || typeof item !== "object" || Array.isArray(item) || "layers" in item)
                throw new Error("Invalid Lottie layer.");
            const source = item as Record<string, unknown>;
            const type = types.get(frame(source.ty) ?? -1) ?? "Layer";
            const layer: Layer = {
                name: name(source.nm) || `${type} ${order + 1}`,
                type,
                index: index(source.ind),
                hidden: !!source.hd,
                start: frame(source.st) ?? 0,
                stretch: frame(source.sr) || 1,
                remapped: !!source.tm,
                inPoint: frame(source.ip),
                outPoint: frame(source.op),
            };
            if (layer.index !== undefined) {
                if (local.has(layer.index)) throw new Error("Duplicate Lottie layer index.");
                local.set(layer.index, layer);
            }
            const parent = index(source.parent);
            if (parent !== undefined) parents.set(layer, parent);
            if (source.ty === 0) {
                const id = typeof source.refId === "string" ? source.refId : undefined;
                layer.children = instance(id);
                if (id !== undefined) {
                    const label = name(assets.get(id)?.nm);
                    layer.asset = label && label !== id ? `${label} (${name(id)})` : name(id);
                }
            }
            return layer;
        });
        for (const [layer, id] of parents) {
            layer.parent = local.get(id);
            if (!layer.parent) throw new Error("Missing Lottie parent layer.");
        }
        for (const layer of parents.keys()) {
            let depth = 0;
            for (let parent: Layer | undefined = layer.parent; parent; parent = parent.parent) {
                if (parent === layer || ++depth > 64)
                    throw new Error("Circular or excessively deep Lottie layer parenting.");
            }
        }
        return result;
    }

    const layers = composition(data.layers);
    // The player also loads extra compositions and glyph assets outside the timeline.
    for (const asset of data.assets ?? []) if (asset.xt) instance(asset.id);
    for (const glyph of data.chars ?? []) if (glyph.t === 1) instance(glyph.data?.refId);
    return layers;
}
