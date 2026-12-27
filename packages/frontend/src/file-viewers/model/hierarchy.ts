import * as THREE from "three";

export type Surface = THREE.Mesh | THREE.Line | THREE.Points;

export interface Item {
    name: string;
    kind: string;
    note?: string;
    hidden?: boolean;
    disabled?: boolean;
    surfaces: Surface[];
    container?: THREE.Object3D;
}

// A place in the tree is distinct from the object that occupies it.
export interface Branch {
    item: Item;
    children: Branch[];
}

export interface Hierarchy {
    name: string;
    roots: Branch[];
    parents?: Branch[];
    truncated?: boolean;
}

export const nativeTrees = new WeakMap<THREE.Object3D, Hierarchy>();
export const maxDepth = 64;
export const maxEntries = 10000;

export function isSurface(node: THREE.Object3D): node is Surface {
    return node instanceof THREE.Mesh || node instanceof THREE.Line || node instanceof THREE.Points;
}

export function modelHierarchy(model: THREE.Object3D): Hierarchy | undefined {
    const native = nativeTrees.get(model);
    if (native) return native;
    if (
        !model.children.length ||
        (model.children.length === 1 && !model.children[0]?.children.length && !isSurface(model))
    )
        return;
    const tree: Hierarchy = { name: model.name || "Scene", roots: [] };
    let remaining = maxEntries;
    function visit(node: THREE.Object3D, depth: number): Branch {
        const label = node.userData.name;
        const item: Item = {
            name: (typeof label === "string" && label) || node.name || node.type,
            kind: node.type,
            hidden: !node.visible,
            surfaces: isSurface(node) ? [node] : [],
            container: !node.visible && !isSurface(node) ? node : undefined,
        };
        const children: Branch[] = [];
        for (const child of node.children) {
            if (depth >= maxDepth || --remaining < 0) {
                tree.truncated = true;
                break;
            }
            children.push(visit(child, depth + 1));
        }
        return { item, children };
    }
    const top = visit(model, 0);
    tree.roots = isSurface(model) || !model.visible ? [top] : top.children;
    return tree;
}

export function itemsUnder(branches: Branch[], paths?: Set<Branch>, result = new Set<Item>()) {
    for (const branch of branches) {
        if (paths && !paths.has(branch)) continue;
        result.add(branch.item);
        itemsUnder(branch.children, paths, result);
    }
    return result;
}

export class Visibility {
    readonly hidden = new Set<Item>();
    readonly visible = new Set<Item>();
    readonly paths = new Set<Branch>();
    readonly items: Set<Item>;
    readonly owners = new Map<Surface, Item>();
    private readonly masks = new Map<Surface, number>();
    isolated?: Branch;
    constructor(private readonly tree: Hierarchy) {
        this.items = itemsUnder(tree.roots);
        for (const item of this.items) {
            for (const surface of item.surfaces) {
                this.owners.set(surface, item);
                this.masks.set(surface, surface.layers.mask);
            }
        }
        this.restore();
    }

    restore() {
        this.isolated = undefined;
        this.hidden.clear();
        for (const item of this.items) if (item.hidden) this.hidden.add(item);
        this.apply();
    }

    apply() {
        this.visible.clear();
        this.paths.clear();
        const walk = (branches: Branch[]) => {
            for (const branch of branches) {
                const { item, children } = branch;
                if (item.disabled || this.hidden.has(item)) continue;
                this.paths.add(branch);
                // A shared object can be reached through any enabled collection.
                this.visible.add(item);
                walk(children);
            }
        };
        walk(this.tree.roots);
        if (this.isolated) {
            const enabled = this.paths.has(this.isolated) ? this.paths : undefined;
            const only = itemsUnder([this.isolated], enabled);
            for (const item of this.visible) if (!only.has(item)) this.visible.delete(item);
        }
        for (const item of this.items) {
            if (item.container) item.container.visible = !this.hidden.has(item);
        }
        for (const [surface, item] of this.owners) {
            const show = this.visible.has(item);
            // Preserve child transforms when a renderable node is also a parent.
            if (surface.children.length) {
                surface.visible = true;
                surface.layers.mask = show ? (this.masks.get(surface) ?? 1) : 0;
            } else surface.visible = show;
        }
    }

    pathTo(roots: Branch[], item: Item) {
        function find(branches: Branch[], enabledOnly: boolean): Branch[] | undefined {
            for (const branch of branches) {
                if (branch.item === item) return [branch];
                if (enabledOnly && (branch.item.disabled || hidden.has(branch.item))) continue;
                const nested = find(branch.children, enabledOnly);
                if (nested) return [branch, ...nested];
            }
        }
        const { hidden } = this;
        return (roots === this.tree.roots && find(roots, true)) || find(roots, false);
    }
}

export function bounds(surfaces: Iterable<Surface>, box = new THREE.Box3()) {
    box.makeEmpty();
    const part = new THREE.Box3();
    for (const node of surfaces) {
        const source =
            node instanceof THREE.SkinnedMesh || node instanceof THREE.InstancedMesh
                ? node
                : node.geometry;
        if (!source.boundingBox) source.computeBoundingBox();
        if (source.boundingBox)
            box.union(part.copy(source.boundingBox).applyMatrix4(node.matrixWorld));
    }
    return box;
}
