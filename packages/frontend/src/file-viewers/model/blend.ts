import { type BlendMaterial, type BlendMesh, readBlend } from "@arcue/blend";
import * as THREE from "three";
import { blendStructure } from "./blend-structure.js";
import { nativeTrees } from "./hierarchy.js";

function surface(source?: BlendMaterial) {
    const [r, g, b, opacity] = source?.baseColor ?? [0.62, 0.68, 0.73, 1];
    const material = new THREE.MeshStandardMaterial({
        color: new THREE.Color(r, g, b),
        side: THREE.DoubleSide,
        opacity,
        transparent: opacity < 1,
    });
    if (source) {
        material.name = source.name;
        material.emissive.fromArray(source.emissive);
        material.roughness = source.roughness;
        material.metalness = source.metallic;
        material.vertexColors = source.vertexColors.baseColor === "multiply";
    }
    return material;
}

function mesh(data: BlendMesh, materials: THREE.MeshStandardMaterial[]) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(data.positions, 3));
    geometry.setAttribute("normal", new THREE.BufferAttribute(data.normals, 3));
    if (data.colors) geometry.setAttribute("color", new THREE.BufferAttribute(data.colors, 4));
    geometry.setIndex(new THREE.BufferAttribute(data.indices, 1));
    const slots = data.groups.map(({ start, triangleCount, material }, i) => {
        geometry.addGroup(start * 3, triangleCount * 3, i);
        return materials[material] ?? surface();
    });
    return new THREE.Mesh(geometry, slots.length ? slots : surface());
}

/** Preview the rest pose. The reader receives no callback to load linked files or images. */
export async function loadBlend(buffer: ArrayBuffer) {
    let structure: ReturnType<typeof blendStructure>;
    const scene = await readBlend(new Uint8Array(buffer), {
        inspectScene(data) {
            structure = blendStructure(data);
        },
    });
    const root = new THREE.Group();
    if (structure) nativeTrees.set(root, structure.tree);
    const nodes: THREE.Group[] = [];
    const materials = scene.materials.map(surface);
    for (const [index, node] of scene.nodes.entries()) {
        const group = new THREE.Group();
        group.name = node.name;
        group.position.fromArray(node.translation);
        group.quaternion.fromArray(node.rotation);
        group.scale.fromArray(node.scale);
        (nodes[node.parent] ?? root).add(group);
        nodes.push(group);
        // Blender's visibility flag applies to this object's surface, not its children.
        const data = node.mesh === null ? undefined : scene.meshes[node.mesh];
        if (!data?.indices.length) continue;
        const part = mesh(data, materials);
        part.visible = !node.hidden;
        structure?.nodes.get(index)?.surfaces.push(part);
        group.add(part);
    }
    return root;
}
