import { readFileSync } from "node:fs";
import * as THREE from "three";
import { expect, it } from "vitest";
import { loadBlend } from "./blend.js";
import { parentTree } from "./blend-structure.js";
import {
    type Branch,
    bounds,
    type Item,
    itemsUnder,
    modelHierarchy,
    Visibility,
} from "./hierarchy.js";

it("opens a compressed Blender scene with transforms, indexed triangles and material colors", async () => {
    const file = readFileSync("dooc-docs/contents/catalog/model/gantry.blend");
    const scene = await loadBlend(Uint8Array.from(file).buffer);
    const housing = scene.getObjectByName("Probe housing");
    expect(housing?.position.y).toBeCloseTo(2.946);
    const mesh = housing?.children[0];
    expect(mesh).toBeInstanceOf(THREE.Mesh);
    if (!(mesh instanceof THREE.Mesh)) throw new Error("Missing housing mesh");
    expect(mesh.geometry.index?.count).toBeGreaterThan(3);
    expect(mesh.material[0].name).toBe("Amber");
    expect(mesh.material[0].color.r).toBeGreaterThan(mesh.material[0].color.g);
    await expect(loadBlend(new ArrayBuffer(4))).rejects.toThrow();
});

async function loadGantry() {
    const file = readFileSync("dooc-docs/contents/catalog/model/gantry.blend");
    const model = await loadBlend(Uint8Array.from(file).buffer);
    const tree = modelHierarchy(model);
    if (!tree?.parents) throw new Error("Missing native hierarchy");
    return { roots: tree.roots, parents: tree.parents, tree, state: new Visibility(tree) };
}

function find(roots: Branch[], ...names: string[]) {
    let current = roots;
    let found: Branch | undefined;
    for (const name of names) {
        found = current.find((branch) => branch.item.name === name);
        if (!found) throw new Error(`Missing hierarchy entry ${name}`);
        current = found.children;
    }
    if (!found) throw new Error("Expected a path");
    return found;
}

it("retains direct collection members, non-mesh objects and a separate Blender parent graph", async () => {
    const { roots, parents, tree, state } = await loadGantry();
    expect(tree.name).toBe("Inspection gantry · Assembly");
    const scene = find(roots, "Scene Collection");
    expect(scene.children.map((entry) => entry.item.name)).toEqual([
        "Measuring head",
        "Bridge",
        "Linear table",
        "Machine base",
        "Calibration",
        "Camera rig",
    ]);
    expect(find(scene.children, "Camera rig", "Overview camera").item.kind).toBe("Camera");
    expect(find(parents, "Z slide").item.kind).toBe("Empty");
    const collar = find(parents, "Z slide", "Probe housing", "Steel collar");
    const object = find(scene.children, "Measuring head", "Touch probe", "Steel collar");
    expect(collar.item === object.item).toBe(true);
    expect(object.children).toEqual([]);
    const sleeve = find(collar.children, "Protective sleeve").item;
    expect(state.hidden.has(sleeve)).toBe(true);
    expect(sleeve.surfaces[0]?.visible).toBe(false);
    state.hidden.delete(sleeve);
    state.hidden.add(collar.item);
    state.apply();
    expect(sleeve.surfaces[0]?.visible).toBe(true);
    expect(collar.item.surfaces[0]?.visible).toBe(false);
    state.restore();
    expect(sleeve.surfaces[0]?.visible).toBe(false);
    expect(collar.item.surfaces[0]?.visible).toBe(true);
});

it("uses the union of enabled paths and one surface for a Blender object with two memberships", async () => {
    const { roots, state } = await loadGantry();
    const head = find(roots, "Scene Collection", "Measuring head");
    const calibration = find(roots, "Scene Collection", "Calibration");
    const tip = find(head.children, "Touch probe", "Ruby tip");
    const shared = find(calibration.children, "Ruby tip");
    expect(tip.item === shared.item).toBe(true);
    expect(tip.item.surfaces).toHaveLength(1);
    expect(state.owners.size).toBe(149);
    state.hidden.add(head.item);
    state.apply();
    expect(state.paths.has(tip)).toBe(false);
    expect(state.pathTo(roots, tip.item)?.at(-1) === shared).toBe(true);
    expect(shared.item.surfaces[0]?.visible).toBe(true);
    state.hidden.add(calibration.item);
    state.apply();
    expect(shared.item.surfaces[0]?.visible).toBe(false);
    state.restore();
    state.isolated = calibration;
    state.apply();
    expect([...state.owners.keys()].filter((node) => node.visible)).toHaveLength(1);
    expect(tip.item.surfaces[0]?.visible).toBe(true);
});

it("keeps malformed parent cycles and duplicate names finite and distinct", () => {
    const item = (): Item => ({ name: "Duplicate", kind: "Empty", surfaces: [] });
    const objects = new Map([
        [1, item()],
        [2, item()],
        [3, item()],
    ]);
    const result = parentTree(
        objects,
        new Map([
            [1, 2],
            [2, 1],
            [3, 999],
        ]),
    );
    expect(result.truncated).toBe(true);
    expect(itemsUnder(result.branches).size).toBe(3);
});

it("follows loaded 3D nodes without manufacturing collections for a flat model", () => {
    const scene = new THREE.Group();
    const frame = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    scene.add(frame);
    expect(modelHierarchy(scene)).toBeUndefined();
    const child = frame.clone();
    child.position.x = 3;
    child.userData.name = "Blade A";
    frame.name = "Rotor";
    frame.add(child);
    scene.updateMatrixWorld();
    expect(bounds([child]).getCenter(new THREE.Vector3()).x).toBe(3);
    const tree = modelHierarchy(scene);
    if (!tree) throw new Error("Missing 3D hierarchy");
    expect(tree.parents).toBeUndefined();
    const state = new Visibility(tree);
    state.isolated = find(tree.roots, "Rotor", "Blade A");
    state.apply();
    expect(frame.layers.mask).toBe(0);
    expect(frame.visible && child.visible).toBe(true);
    state.restore();
    expect(frame.layers.mask).toBe(1);
    state.hidden.add(find(tree.roots, "Rotor").item);
    state.apply();
    expect(child.visible).toBe(false);
});
