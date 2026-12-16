import { Matrix4, type PerspectiveCamera, Quaternion, Vector3 } from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

import { control } from "./controls.js";

interface Handle {
    button: HTMLButtonElement;
    line: SVGLineElement;
    label: string;
    direction: Vector3;
    sign: number;
}
interface Drag {
    id: number;
    x: number;
    y: number;
    start: Quaternion;
    handle?: Handle;
    held?: boolean;
    motion?: "horizontal" | "vertical";
}

const axes = [
    ["X", new Vector3(1, 0, 0)],
    ["Y", new Vector3(0, 1, 0)],
    ["Z", new Vector3(0, 0, 1)],
] as const;
const origin = new Vector3();
const up = new Vector3(0, 1, 0);

// OrbitControls works in a local frame so X and Z rotations can cross the poles.
export function attachAxes(
    root: ShadowRoot,
    camera: PerspectiveCamera,
    draw: () => void,
    home: () => void,
    dispose: Array<() => void>,
) {
    const canvas = control<HTMLCanvasElement>(root, "canvas");
    const gizmo = control(root, ".axes");
    const triad = control(gizmo, ".triad");
    const svg = control(gizmo, "svg");
    const angle = control(gizmo, ".angle");
    const local = camera.clone();
    const orbit = new OrbitControls(local, canvas);
    orbit.enablePan = false;
    orbit.minDistance = 0.4;
    orbit.maxDistance = 12;
    const basis = new Quaternion();
    const handles: Handle[] = [];
    let drag: Drag | undefined;
    let hold: number | undefined;
    let tween = 0;

    for (const [label, axis] of axes) {
        for (const sign of [1, -1]) {
            const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
            if (sign < 0) line.classList.add("back");
            svg.append(line);
            const button = document.createElement("button");
            const name = (sign > 0 ? "+" : "−") + label;
            button.setAttribute("aria-label", `View from ${name}`);
            button.title = `${name} · Click to align, drag to rotate`;
            if (sign > 0) button.textContent = label;
            else button.className = "back";
            const direction = axis.clone().multiplyScalar(sign);
            const handle = { button, line, label: sign > 0 ? label : name, direction, sign };
            button.onclick = (event) => {
                if (!event.detail) align(handle);
            };
            triad.append(button);
            handles.push(handle);
        }
    }

    function update() {
        camera.position.copy(local.position).applyQuaternion(basis);
        camera.quaternion.copy(basis).multiply(local.quaternion);
        const inverse = camera.quaternion.clone().invert();
        for (const { button, line, direction, label, sign } of handles) {
            const { x, y, z } = direction.clone().applyQuaternion(inverse);
            line.setAttribute("x2", String(x * 36));
            line.setAttribute("y2", String(-y * 36));
            // A face-on view projects the two ends of one axis onto the same point.
            button.style.visibility = z < -0.97 ? "hidden" : "";
            if (sign < 0) {
                button.classList.toggle("back", z <= 0.97);
                button.textContent = z > 0.97 ? label : "";
            }
            button.style.left = `${50 + x * 36}%`;
            button.style.top = `${50 - y * 36}%`;
            button.style.zIndex = String(Math.round(100 + z * 99));
        }
        draw();
    }
    orbit.addEventListener("change", update);
    orbit.addEventListener("start", () => cancelAnimationFrame(tween));

    // Recenter the orbit without changing zoom or the current view.
    function rebase() {
        cancelAnimationFrame(tween);
        basis.copy(camera.quaternion);
        local.position.set(0, 0, camera.position.length());
        orbit.update();
    }
    function align({ direction }: Handle) {
        rebase();
        const side = direction.clone();
        if (camera.position.clone().normalize().dot(side) > 0.9999) side.negate();
        const vertical = side.y ? new Vector3(0, 0, -side.y) : up;
        const target = new Quaternion().setFromRotationMatrix(
            new Matrix4().lookAt(side, origin, vertical),
        );
        const from = basis.clone();
        const start = performance.now();
        function step(now: number) {
            const t = Math.min(1, Math.max(0, now - start) / 200);
            basis.slerpQuaternions(from, target, t * t * (3 - 2 * t));
            update();
            if (t < 1) tween = requestAnimationFrame(step);
        }
        step(matchMedia("(prefers-reduced-motion: reduce)").matches ? start + 200 : start);
    }

    gizmo.oncontextmenu = (event) => event.preventDefault();
    gizmo.onpointerdown = (event) => {
        if (drag || event.button !== 0) return;
        event.preventDefault();
        gizmo.setPointerCapture(event.pointerId);
        const handle = handles.find((h) => h.button === event.target);
        gizmo.classList.add("pressed");
        rebase();
        drag = {
            id: event.pointerId,
            x: event.clientX,
            y: event.clientY,
            start: basis.clone(),
            handle,
        };
        if (handle) {
            handle.button.classList.add("active");
            handle.line.classList.add("active");
            hold = window.setTimeout(() => {
                if (!drag) return;
                drag.held = true;
                angle.textContent = `${handle.label} 0°`;
            }, 250);
        }
    };
    gizmo.onpointermove = (event) => {
        if (event.pointerId !== drag?.id) return;
        const dx = event.clientX - drag.x;
        const dy = event.clientY - drag.y;
        if (!drag.motion && Math.hypot(dx, dy) < 4) return;
        clearTimeout(hold);
        drag.motion ||= Math.abs(dx) > Math.abs(dy) ? "horizontal" : "vertical";
        if (drag.handle) {
            const degrees = (drag.motion === "horizontal" ? dx : -dy) * 0.75;
            const { direction, label } = drag.handle;
            basis.setFromAxisAngle(direction, (degrees * Math.PI) / 180).multiply(drag.start);
            angle.textContent = `${label} ${Math.round(degrees)}°`;
        } else {
            basis
                .copy(drag.start)
                .multiply(new Quaternion().setFromAxisAngle(up, -dx * 0.012))
                .multiply(new Quaternion().setFromAxisAngle(axes[0][1], -dy * 0.012));
        }
        update();
    };
    function release(event: PointerEvent) {
        if (event.pointerId !== drag?.id) return;
        clearTimeout(hold);
        const { handle, motion, held } = drag;
        drag = undefined;
        gizmo.classList.remove("pressed");
        handle?.button.classList.remove("active");
        handle?.line.classList.remove("active");
        angle.textContent = "";
        if (event.type === "pointerup" && !motion && !held) {
            if (handle) align(handle);
            else home();
        }
    }
    gizmo.onpointerup = gizmo.onpointercancel = gizmo.onlostpointercapture = release;
    gizmo.onkeydown = (event) => {
        if (event.key === "Home") {
            event.preventDefault();
            home();
        }
    };
    canvas.ondblclick = home;
    dispose.push(() => {
        clearTimeout(hold);
        cancelAnimationFrame(tween);
        orbit.dispose();
    });
    return {
        reset(position: Vector3) {
            cancelAnimationFrame(tween);
            basis.identity();
            local.position.copy(position);
            orbit.update();
            update();
        },
        resize(ratio: number) {
            local.position.multiplyScalar(ratio);
            orbit.update();
            update();
        },
    };
}
