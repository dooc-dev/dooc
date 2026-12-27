import type { ReadBlendOptions } from "@arcue/blend";
import { type Branch, type Hierarchy, type Item, maxDepth, maxEntries } from "./hierarchy.js";

type Inspection = Parameters<NonNullable<ReadBlendOptions["inspectScene"]>>[0];
type Block = Inspection["scene"];

// Blender DNA Object.type and restriction flags for the active viewport.
const types: Record<number, string> = {
    0: "Empty",
    1: "Mesh",
    2: "Curve",
    3: "Surface",
    4: "Text",
    5: "Metaball",
    10: "Light",
    11: "Camera",
    12: "Speaker",
    13: "Light probe",
    22: "Lattice",
    25: "Armature",
    26: "Grease Pencil",
    27: "Curves",
    28: "Point cloud",
    29: "Volume",
    30: "Grease Pencil",
};
const hideViewport = 1;
const layerExclude = 1 << 4;
const layerHide = 1 << 7;

export function parentTree(objects: Map<number, Item>, parents: Map<number, number>) {
    const children = new Map<number, number[]>();
    const roots: number[] = [];
    for (const id of objects.keys()) {
        const parent = parents.get(id);
        if (parent === undefined || !objects.has(parent)) roots.push(id);
        else {
            const siblings = children.get(parent) ?? [];
            siblings.push(id);
            children.set(parent, siblings);
        }
    }
    const seen = new Set<number>();
    const branches: Branch[] = [];
    let truncated = false;
    function place(id: number, target: Branch[], depth: number) {
        const item = objects.get(id);
        if (!item || seen.has(id) || depth > maxDepth) {
            truncated = true;
            return;
        }
        seen.add(id);
        const branch: Branch = { item, children: [] };
        target.push(branch);
        for (const child of children.get(id) ?? []) place(child, branch.children, depth + 1);
    }
    for (const root of roots) place(root, branches, 0);
    // A malformed cycle has no root. Keep its objects inspectable exactly once.
    for (const id of objects.keys()) if (!seen.has(id)) place(id, branches, 0);
    return { branches, truncated };
}

/** Copy only structural metadata. No decoded block or backing file escapes the reader. */
export function blendStructure({
    scene,
    layer,
    meshes,
    eyeHidden,
    blockName,
    linkedBlock,
}: Inspection) {
    const master = scene.deref("master_collection");
    if (!master) return;
    const objects = new Map<number, Item>();
    const parents = new Map<number, number>();
    const nodes = new Map<number, Item>();
    const tree: Hierarchy = {
        name: [blockName(scene), layer?.string("name")].filter(Boolean).join(" · ") || "Scene",
        roots: [],
    };
    const path = new Set<number>();
    let remaining = maxEntries;
    function visit(collection: Block, view: Block | undefined, target: Branch[]) {
        if (path.has(collection.offset) || path.size >= maxDepth || --remaining < 0) {
            tree.truncated = true;
            return;
        }
        const flags = view?.number("flag") ?? 0;
        const linked = linkedBlock(collection);
        const excluded = flags & layerExclude;
        const restricted = collection.number("flag") & hideViewport;
        const item: Item = {
            name: blockName(collection) || "Scene Collection",
            kind: "Collection",
            hidden: Boolean(flags & layerHide),
            disabled: Boolean(linked || excluded || restricted),
            note: linked
                ? "Linked"
                : excluded
                  ? "Excluded"
                  : restricted
                    ? "Viewport disabled"
                    : undefined,
            surfaces: [],
        };
        const children: Branch[] = [];
        target.push({ item, children });
        if (linked) return;
        path.add(collection.offset);
        const layers = new Map<number, Block>();
        for (const child of view?.list("layer_collections") ?? []) {
            const id = child.deref("collection")?.offset;
            if (id !== undefined) layers.set(id, child);
        }
        for (const entry of collection.list("children")) {
            const child = entry.deref("collection");
            if (child) visit(child, layers.get(child.offset), children);
            if (remaining < 0) break;
        }
        for (const entry of collection.list("gobject")) {
            if (--remaining < 0) {
                tree.truncated = true;
                break;
            }
            const object = entry.deref("ob");
            if (!object) continue;
            const id = object.offset;
            let member = objects.get(id);
            if (!member) {
                const parent = object.deref("parent");
                if (parent) parents.set(id, parent.offset);
                const linked = linkedBlock(object);
                const disabled = Boolean(object.number("restrictflag") & hideViewport);
                member = {
                    name: blockName(object) || "Object",
                    kind: linked ? "Object" : (types[object.number("type")] ?? "Object"),
                    note: linked ? "Linked" : disabled ? "Viewport disabled" : undefined,
                    hidden: eyeHidden.has(id),
                    disabled: linked || disabled,
                    surfaces: [],
                };
                objects.set(id, member);
            }
            children.push({ item: member, children: [] });
        }
        path.delete(collection.offset);
    }
    visit(master, layer?.list("layer_collections")[0], tree.roots);
    for (const { node, object } of meshes) {
        const item = objects.get(object.struct.offset);
        if (!item || !object.shown) continue;
        nodes.set(node, item);
        const display = object.struct.number("dt");
        if (object.instancerHidden || display === 1 || display === 2) item.hidden = true;
    }
    const parentsView = parentTree(objects, parents);
    tree.parents = parentsView.branches;
    tree.truncated ||= parentsView.truncated;
    return { tree, nodes };
}
