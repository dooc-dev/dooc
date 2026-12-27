import { unzipSync } from "fflate";
import * as THREE from "three";
import { ThreeMFLoader } from "three/addons/loaders/3MFLoader.js";
import { AMFLoader } from "three/addons/loaders/AMFLoader.js";
import { ColladaLoader } from "three/addons/loaders/ColladaLoader.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { KTX2Loader } from "three/addons/loaders/KTX2Loader.js";
import { MTLLoader } from "three/addons/loaders/MTLLoader.js";
import { OBJLoader } from "three/addons/loaders/OBJLoader.js";
import { PCDLoader } from "three/addons/loaders/PCDLoader.js";
import { PLYLoader } from "three/addons/loaders/PLYLoader.js";
import { STLLoader } from "three/addons/loaders/STLLoader.js";
import { TDSLoader } from "three/addons/loaders/TDSLoader.js";
import { TGALoader } from "three/addons/loaders/TGALoader.js";
import { USDLoader } from "three/addons/loaders/USDLoader.js";
import { VRMLLoader } from "three/addons/loaders/VRMLLoader.js";
import { VTKLoader } from "three/addons/loaders/VTKLoader.js";
import { XYZLoader } from "three/addons/loaders/XYZLoader.js";

import { modelFormats } from "../../../../engine/src/core/model-formats.js";
import { loadBlend } from "./blend.js";
import { inlineBuffer } from "./gltf-buffers.js";

const formats = new Set<string>(modelFormats);
const extension = (path: string) => path.slice(path.lastIndexOf(".") + 1).toLowerCase();
const decode = (bytes: ArrayBuffer | Uint8Array) => new TextDecoder().decode(bytes);
const basename = (path: string) => path.split("/").pop();
const folder = (path: string) => path.slice(0, path.lastIndexOf("/") + 1);
const key = (path: string) =>
    new URL(path.replaceAll("\\", "/"), "https://model.invalid/").pathname.toLowerCase();

// dooc supplies one File. Resolve sidecars from its archive, never from the host site.
function openPackage(
    name: string,
    data: ArrayBuffer,
    manager: THREE.LoadingManager,
    dispose: Array<() => void>,
) {
    const assets = new Map<string, Uint8Array>();
    const blobs = new Map<string, string>();
    if (extension(name) === "zip") {
        let total = 0;
        const files = unzipSync(new Uint8Array(data), {
            filter(entry) {
                total += entry.originalSize;
                if (total > 256 * 1024 * 1024)
                    throw new Error("The unpacked model exceeds 256 MB.");
                return !entry.name.endsWith("/") && !entry.name.includes("__MACOSX/");
            },
        });
        for (const [path, bytes] of Object.entries(files)) assets.set(key(path), bytes);
        const models = [...assets.keys()].filter((k) => formats.has(extension(k)));
        if (models.length !== 1 || !models[0])
            throw new Error("Include one model and its supporting files in the ZIP.");
        name = models[0];
        const bytes = assets.get(name);
        if (!bytes) throw new Error("The ZIP contains no model.");
        data = new Uint8Array(bytes).buffer;
    }
    const find = (path: string) => {
        const full = key(path);
        if (assets.has(full)) return full;
        const matches = [...assets.keys()].filter((k) => basename(k) === basename(full));
        if (matches.length === 1 && matches[0]) return matches[0];
        throw new Error(`Missing ${basename(full)}. Add the model and its resources to a ZIP.`);
    };
    manager.setURLModifier((url) => {
        if (/^(blob:|data:)/i.test(url)) return url;
        const path = find(url);
        const cached = blobs.get(path);
        if (cached) return cached;
        const bytes = assets.get(path);
        if (!bytes) throw new Error(`Missing resource ${path}`);
        const src = URL.createObjectURL(new Blob([new Uint8Array(bytes)]));
        blobs.set(path, src);
        dispose.push(() => URL.revokeObjectURL(src));
        return src;
    });
    return { name, data, find, assets };
}

function mesh(geometry: THREE.BufferGeometry, points = false) {
    const vertexColors = !!geometry.attributes.color;
    if (points) {
        geometry.computeBoundingSphere();
        const size = (geometry.boundingSphere?.radius ?? 1) * 0.008;
        return new THREE.Points(geometry, new THREE.PointsMaterial({ size, vertexColors }));
    }
    if (!geometry.attributes.normal) geometry.computeVertexNormals();
    const material = new THREE.MeshStandardMaterial({
        color: vertexColors ? 0xffffff : 0xbcc6d1,
        vertexColors,
        side: THREE.DoubleSide,
        roughness: 0.52,
    });
    return new THREE.Mesh(geometry, material);
}

export async function loadModel(
    file: File,
    renderer: THREE.WebGLRenderer,
    invalidate: () => void,
    dispose: Array<() => void>,
): Promise<THREE.Object3D> {
    const manager = new THREE.LoadingManager(invalidate);
    manager.addHandler(/\.tga$/i, new TGALoader(manager));
    const { name, data, assets, find } = openPackage(
        file.name,
        await file.arrayBuffer(),
        manager,
        dispose,
    );
    const ext = extension(name);
    const path = folder(name);
    switch (ext) {
        case "blend":
            return loadBlend(data);
        // VRM renders as glTF geometry. Avatar controls are outside this viewer.
        case "vrm":
        case "gltf":
        case "glb": {
            const draco = new DRACOLoader(manager);
            const basis = new KTX2Loader(manager).detectSupport(renderer);
            dispose.push(
                () => draco.dispose(),
                () => basis.dispose(),
            );
            const loader = new GLTFLoader(manager).setDRACOLoader(draco).setKTX2Loader(basis);
            // Offline readers allow local images but disallow fetch, even for data URIs.
            loader.register((parser) => {
                const binaryChunk = parser.loadBuffer.bind(parser);
                parser.loadBuffer = async (index) => {
                    const uri: unknown = parser.json.buffers[index].uri;
                    if (uri === undefined) return binaryChunk(index);
                    if (typeof uri !== "string") throw new Error("Invalid glTF buffer URI.");
                    if (/^data:/i.test(uri)) return inlineBuffer(uri);
                    const content = assets.get(find(path + uri));
                    if (!content) throw new Error("Missing glTF buffer.");
                    return new Uint8Array(content).buffer;
                };
                parser.textureLoader = new THREE.TextureLoader(manager);
                return { name: "dooc-local-resources" };
            });
            // Meshopt starts compiling WebAssembly at import time. Some offline readers
            // prohibit WebAssembly, and ordinary models do not need this decoder.
            const header = new DataView(data);
            const json =
                data.byteLength >= 20 && header.getUint32(0) === 0x676c5446
                    ? new Uint8Array(
                          data,
                          20,
                          Math.min(header.getUint32(12, true), data.byteLength - 20),
                      )
                    : new Uint8Array(data);
            if (decode(json).includes("EXT_meshopt_compression")) {
                const { MeshoptDecoder } = await import(
                    "three/addons/libs/meshopt_decoder.module.js"
                );
                if (
                    MeshoptDecoder.supported &&
                    (await MeshoptDecoder.ready.then(
                        () => true,
                        () => false,
                    ))
                )
                    loader.setMeshoptDecoder(MeshoptDecoder);
            }
            const gltf = await loader.parseAsync(data, path);
            gltf.scene.animations = gltf.animations;
            return gltf.scene;
        }
        case "fbx":
            return new FBXLoader(manager).parse(data, path);
        case "obj": {
            const obj = new OBJLoader(manager);
            const text = decode(data);
            const library = text.match(/^mtllib\s+(.+)$/m)?.[1]?.trim();
            if (library && assets.size) {
                const mtl = find(path + library);
                const bytes = assets.get(mtl);
                if (bytes)
                    obj.setMaterials(new MTLLoader(manager).parse(decode(bytes), folder(mtl)));
            }
            return obj.parse(text);
        }
        case "drc": {
            const loader = new DRACOLoader(manager);
            dispose.push(() => loader.dispose());
            const geometry = await new Promise<THREE.BufferGeometry>((resolve, reject) =>
                loader.parse(data, resolve, reject),
            );
            return mesh(geometry, !geometry.index);
        }
        case "wrl":
        case "vrml":
            return new VRMLLoader(manager).parse(decode(data), path);
        case "dae": {
            const result = new ColladaLoader(manager).parse(decode(data), path);
            if (!result) throw new Error("Invalid Collada scene.");
            return result.scene;
        }
        case "3ds":
            return new TDSLoader(manager).parse(data, path);
        case "3mf":
            return new ThreeMFLoader(manager).parse(data);
        case "amf":
            return new AMFLoader(manager).parse(data);
        case "usd":
        case "usda":
        case "usdc":
        case "usdz":
            return new USDLoader(manager).parse(data, path);
        case "stl":
            return mesh(new STLLoader(manager).parse(data));
        case "vtk": {
            // VTKLoader probes a 250-byte prefix even on shorter ASCII files.
            const header = data.byteLength < 250 ? new Uint8Array(250).fill(32) : null;
            header?.set(new Uint8Array(data));
            return mesh(new VTKLoader(manager).parse(header?.buffer ?? data, path));
        }
        case "ply": {
            const geometry = new PLYLoader(manager).parse(data);
            return mesh(geometry, !geometry.index);
        }
        case "xyz": {
            // r187 parses XYZ synchronously despite the callback in its type declaration.
            const loader = new XYZLoader(manager);
            const parse = loader.parse as (input: string) => THREE.BufferGeometry;
            return mesh(parse.call(loader, decode(data)), true);
        }
        case "pcd":
            return new PCDLoader(manager).parse(data);
        default:
            throw new Error("Unsupported model type.");
    }
}
