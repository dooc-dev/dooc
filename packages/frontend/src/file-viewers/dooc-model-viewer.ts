import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { createPlaybackControls } from "../media-controls.js";
import { attachAxes } from "./model/axes.js";
import { control, controls, useControlFont } from "./model/controls.js";
import { bounds, isSurface, modelHierarchy, type Surface } from "./model/hierarchy.js";
import { loadModel } from "./model/loaders.js";
import { attachOutliner } from "./model/outliner.js";
import { watchViewerTheme } from "./theme.js";

function disposeTree(root: THREE.Object3D) {
    const resources = new Set<
        THREE.BufferGeometry | THREE.Material | THREE.Texture | THREE.Skeleton
    >();
    root.traverse((node) => {
        if (node instanceof THREE.SkinnedMesh) resources.add(node.skeleton);
        if (
            !(
                node instanceof THREE.Mesh ||
                node instanceof THREE.Line ||
                node instanceof THREE.Points
            )
        )
            return;
        resources.add(node.geometry);
        for (const material of [node.material].flat()) {
            if (!material) continue;
            resources.add(material);
            for (const value of Object.values(material)) {
                if (value instanceof THREE.Texture) resources.add(value);
            }
        }
    });
    for (const resource of resources) {
        if (resource instanceof THREE.Texture && resource.image instanceof ImageBitmap)
            resource.image.close();
        resource.dispose();
    }
}

function format(seconds: number) {
    return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
}

function lightStudio(
    scene: THREE.Scene,
    renderer: THREE.WebGLRenderer,
    dispose: Array<() => void>,
) {
    const room = new RoomEnvironment();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const env = pmrem.fromScene(room, 0.04, 0.1, 100, { size: 128 });
    room.dispose();
    pmrem.dispose();
    scene.environment = env.texture;
    scene.environmentIntensity = 0.74;
    dispose.push(() => env.dispose());

    const key = new THREE.DirectionalLight(0xfff4e6, 2.1);
    key.position.set(3, 8, 5);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    Object.assign(key.shadow.camera, { left: -2, right: 2, top: 2, bottom: -2, near: 1, far: 16 });
    key.shadow.normalBias = 0.004;
    key.shadow.bias = -0.0002;
    key.shadow.radius = 4;
    const rim = new THREE.DirectionalLight(0xc1dfff, 2.7);
    rim.position.set(-3, 4, -3);
    scene.add(key, rim, new THREE.HemisphereLight(0xdce8ff, 0x9fa3ac, 0.61));
    dispose.push(() => key.shadow.dispose());
}

async function mount(
    root: ShadowRoot,
    file: File,
    signal: AbortSignal,
    dispose: Array<() => void>,
) {
    useControlFont(dispose);
    const canvas = control<HTMLCanvasElement>(root, "canvas");
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.93;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(32, 1, 0.01, 100);
    let outline: ReturnType<typeof attachOutliner> | undefined;
    const draw = () => {
        if (signal.aborted || !canvas.width || !canvas.height) return;
        outline?.update();
        renderer.render(scene, camera);
    };
    dispose.push(
        () => renderer.dispose(),
        () => disposeTree(scene),
    );
    const model = await loadModel(file, renderer, draw, dispose);
    if (signal.aborted) {
        disposeTree(model);
        return;
    }
    const hierarchy = modelHierarchy(model);
    const box = new THREE.Box3();
    if (hierarchy) {
        model.updateWorldMatrix(true, true);
        const parts: Surface[] = [];
        model.traverseVisible((node) => {
            if (isSurface(node)) parts.push(node);
        });
        bounds(parts, box);
    }
    if (box.isEmpty()) box.setFromObject(model, true);
    if (box.isEmpty() && hierarchy?.parents)
        box.setFromCenterAndSize(new THREE.Vector3(), new THREE.Vector3(2, 2, 2));
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const scale = 2 / Math.max(size.x, size.y, size.z);
    if (!Number.isFinite(scale) || scale <= 0) {
        disposeTree(model);
        throw new Error("This file has no visible geometry.");
    }

    // Preserve the original node transforms and animation targets.
    const pivot = new THREE.Group();
    const offset = new THREE.Group();
    offset.position.copy(center).multiplyScalar(-scale);
    offset.scale.setScalar(scale);
    offset.add(model);
    pivot.add(offset);
    scene.add(pivot);
    model.traverse((node) => {
        if (node instanceof THREE.Mesh) node.castShadow = node.receiveShadow = true;
    });
    lightStudio(scene, renderer, dispose);
    const grid = new THREE.GridHelper(16, 64, 0xffffff, 0xd0d0d0);
    grid.position.y = (-size.y * scale) / 2 - 0.015;
    grid.material.transparent = true;
    grid.material.toneMapped = false;
    grid.material.depthWrite = false;
    const floor = new THREE.Mesh(
        new THREE.PlaneGeometry(16, 16),
        new THREE.ShadowMaterial({ opacity: 0.38 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = grid.position.y - 0.005;
    floor.receiveShadow = true;
    scene.add(floor, grid);
    const fog = new THREE.FogExp2(0, 0.068);
    scene.fog = fog;

    const direction = new THREE.Vector3(0.68, 0.68, 1).normalize();
    const view = attachAxes(root, camera, draw, home, dispose);
    let distance = 0;
    function home() {
        view.reset(direction.clone().multiplyScalar(distance));
    }
    function resize() {
        const w = canvas.clientWidth;
        const h = canvas.clientHeight;
        if (!w || !h) return;
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        // Fit the projected height and the horizontal sweep of the model.
        const sweep = Math.hypot(size.x, size.z) * scale;
        const height = size.y * scale * Math.sqrt(1 - direction.y ** 2) + sweep * direction.y;
        const previous = distance;
        distance =
            (0.624 * Math.max(height, sweep / camera.aspect)) /
            Math.tan((camera.fov * Math.PI) / 360);
        if (previous) view.resize(distance / previous);
        else home();
    }
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    dispose.push(() => observer.disconnect());

    const clip = model.animations.find((clip) => clip.duration > 0);
    const mixer = new THREE.AnimationMixer(model);
    const action = clip && mixer.clipAction(clip).play();
    if (action) action.paused = true;
    dispose.push(() => mixer.uncacheRoot(model));
    const duration = clip?.duration || 8;
    const playback = createPlaybackControls(control(root, ".video-player"), {
        settingsLabel: "Animation settings",
        seekLabel: "Animation time",
        step: "any",
        signal,
    });
    const { play, seek, time, speed } = playback;
    const end = format(duration);
    let current = 0;
    let frame = 0;
    let start = 0;
    function sync() {
        playback.update(!frame, current, duration, `${format(current)} / ${end}`);
    }
    function rebase() {
        start = performance.now() - (current * 1000) / speed.valueAsNumber;
    }
    function show(t: number) {
        current = Math.max(0, Math.min(t, duration));
        if (action) {
            action.time = current;
            mixer.update(0);
        } else pivot.rotation.y = (2 * Math.PI * current) / duration;
        sync();
        draw();
    }
    function tick(now: number) {
        const t = ((now - start) * speed.valueAsNumber) / 1000;
        show(t);
        if (t >= duration) setPlaying(false);
        else frame = requestAnimationFrame(tick);
    }
    function setPlaying(playing: boolean) {
        cancelAnimationFrame(frame);
        frame = 0;
        if (playing) {
            if (current >= duration) show(0);
            rebase();
            frame = requestAnimationFrame(tick);
        }
        sync();
    }
    dispose.push(() => cancelAnimationFrame(frame));
    speed.oninput = rebase;
    play.onclick = () => setPlaying(!frame);
    seek.oninput = () => {
        show(seek.valueAsNumber);
        rebase();
    };
    const gridButton = control(root, ".grid");
    gridButton.onclick = () => {
        grid.visible = !grid.visible;
        gridButton.setAttribute("aria-pressed", String(grid.visible));
        draw();
    };
    canvas.onkeydown = (event) => {
        if (event.code === "Space") setPlaying(!frame);
        else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
            show(current + (event.key === "ArrowRight" ? 0.5 : -0.5));
            rebase();
        } else if (event.key === "Home") home();
        else return;
        event.preventDefault();
        event.stopPropagation();
    };
    document.addEventListener(
        "visibilitychange",
        () => {
            if (document.hidden) setPlaying(false);
        },
        { signal },
    );
    resize();
    if (hierarchy) outline = attachOutliner(root, hierarchy, scene, camera, draw, signal);
    const section = control(root, "section");
    watchViewerTheme(section, signal, (dark) => {
        const style = getComputedStyle(section);
        fog.color.setStyle(style.backgroundColor);
        grid.material.color.setStyle(getComputedStyle(time).color);
        grid.material.opacity = dark ? 0.15 : 0.12;
        floor.material.opacity = dark ? 0.38 : 0.18;
        outline?.setColor(getComputedStyle(canvas).outlineColor);
        draw();
    });
    show(0);
    control(root, "output").textContent = "";
}

// dooc registers this class and assigns the referenced File before connection.
export default class ModelViewer extends HTMLElement {
    declare file: File;
    private cleanup?: () => void;
    async connectedCallback() {
        const root = this.shadowRoot || this.attachShadow({ mode: "open" });
        root.innerHTML = controls;
        const controller = new AbortController();
        const dispose: Array<() => void> = [];
        this.cleanup = () => {
            controller.abort();
            for (const release of dispose.splice(0).reverse()) release();
        };
        try {
            await mount(root, this.file, controller.signal, dispose);
        } catch (error) {
            if (!controller.signal.aborted) {
                control(root, "output").textContent =
                    error instanceof Error ? error.message : "Could not load model.";
                control(root, "nav").style.visibility = "hidden";
                this.cleanup();
            }
        } finally {
            if (controller.signal.aborted) for (const release of dispose.reverse()) release();
        }
    }

    disconnectedCallback() {
        this.cleanup?.();
    }
}
