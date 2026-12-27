import { feature as decode } from "topojson-client";
import atlas from "world-atlas/land-110m.json" with { type: "json" };
import { type MapFeature, mapFeatures, type Shape } from "./data.js";
import {
    bounds,
    formatDistance,
    latitude,
    longitude,
    metresPerDegree,
    northing,
} from "./geometry.js";

let land: Path2D | undefined;
function continents() {
    if (land) return land;
    const outline = new Path2D();
    // Imported JSON widens TopoJSON's fixed-length coordinate tuples to arrays.
    const data = decode(atlas as unknown as Parameters<typeof decode>[0], "land");
    for (const item of mapFeatures(data)) {
        for (const shape of item.shapes) {
            for (const ring of shape.paths) {
                ring.forEach(({ lon, lat }, i) => {
                    if (i) outline.lineTo(lon, -northing(lat));
                    else outline.moveTo(lon, -northing(lat));
                });
                outline.closePath();
            }
        }
    }
    land = outline;
    return land;
}

function step(value: number) {
    const unit = 10 ** Math.floor(Math.log10(value));
    const n = value / unit;
    return (n < 2 ? 1 : n < 5 ? 2 : 5) * unit;
}

const colors = {
    light: {
        water: "#dfedf3",
        land: "#f3f4e9",
        coast: "#b6ccbf",
        text: "#4a6571",
        inactive: "#187b85",
        halo: "#ffffff",
    },
    dark: {
        water: "#142533",
        land: "#233638",
        coast: "#3b5553",
        text: "#aec6cf",
        inactive: "#64c9c7",
        halo: "#12212c",
    },
};

export function mountCanvas(
    canvas: HTMLCanvasElement,
    features: MapFeature[],
    choose: (index: number) => void,
    signal: AbortSignal,
) {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas is unavailable.");
    const extent = bounds(features);
    const order = { Polygon: 0, LineString: 1, Point: 2 };
    const shapes = features
        .flatMap((feature, index) =>
            feature.shapes.map((shape) => ({
                index,
                shape,
                path: new Path2D(),
            })),
        )
        .sort((a, b) => order[a.shape.kind] - order[b.shape.kind]);
    const forced = matchMedia("(forced-colors: active)");
    let palette = { ...colors.light, route: "currentColor" };
    let fitted = true;
    let selected = 0;
    let x = extent.x;
    let y = extent.y;
    let scale = 1;
    let ratio = 1;
    let width = 0;
    let height = 0;
    const px = (lon: number) => width / 2 + (lon - x) * scale;
    const py = (lat: number) => height / 2 + (y - northing(lat)) * scale;

    function theme(dark: boolean) {
        const style = getComputedStyle(canvas);
        const route = style.color;
        if (forced.matches) {
            // Canvas 2D does not reliably resolve system colors against the user's
            // forced palette. Use the actual foreground and surface painted by CSS.
            const surface = style.backgroundColor;
            const text = getComputedStyle(canvas.parentElement ?? canvas).color;
            palette = {
                water: surface,
                land: surface,
                halo: surface,
                coast: text,
                text,
                inactive: text,
                route,
            };
        } else {
            palette = { ...colors[dark ? "dark" : "light"], route };
        }
        paint();
    }

    function paint() {
        if (!ctx || !width || !height) return;
        ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
        const showLand = scale < 200;
        ctx.fillStyle = showLand ? palette.water : palette.land;
        ctx.fillRect(0, 0, width, height);
        if (showLand) {
            ctx.save();
            ctx.translate(px(0), py(0));
            ctx.scale(scale, scale);
            ctx.fillStyle = palette.land;
            ctx.strokeStyle = palette.coast;
            ctx.lineWidth = 1 / scale;
            for (
                let world = Math.round((x - width / (2 * scale)) / 360);
                world <= Math.round((x + width / (2 * scale)) / 360);
                world++
            ) {
                ctx.save();
                ctx.translate(360 * world, 0);
                ctx.fill(continents(), "evenodd");
                ctx.stroke(continents());
                ctx.restore();
            }
            ctx.restore();
        }

        const lonStep = step(180 / scale);
        const latStep = step((130 * Math.cos((latitude(y) * Math.PI) / 180)) / scale);
        ctx.fillStyle = palette.text;
        ctx.font = "500 11px system-ui";
        ctx.strokeStyle = palette.text;
        ctx.lineWidth = 1;
        ctx.beginPath();
        const west = x - width / (2 * scale);
        for (let lon = Math.ceil(west / lonStep) * lonStep; px(lon) < width; lon += lonStep) {
            const dx = px(lon);
            const label = Number((((((lon + 180) % 360) + 360) % 360) - 180).toFixed(6));
            ctx.moveTo(dx, 0);
            ctx.lineTo(dx, height);
            if (dx > 6 && dx < width - 64) ctx.fillText(`${label}°`, dx + 4, 16);
        }
        const south = latitude(y - height / (2 * scale));
        const north = latitude(y + height / (2 * scale));
        for (let lat = Math.ceil(south / latStep) * latStep; lat <= north; lat += latStep) {
            if (Math.abs(lat) > 85.051129) continue;
            const dy = py(lat);
            ctx.moveTo(0, dy);
            ctx.lineTo(width, dy);
            if (dy > 32 && dy < height - 26) ctx.fillText(`${Number(lat.toFixed(6))}°`, 8, dy - 4);
        }
        ctx.globalAlpha = 0.16;
        ctx.stroke();
        ctx.globalAlpha = 1;

        ctx.lineJoin = "round";
        ctx.lineCap = "round";
        for (const item of shapes) {
            if (features[item.index]?.hidden) continue;
            const active = selected === item.index;
            const color = active ? palette.route : palette.inactive;
            const path = new Path2D();
            item.path = path;
            for (const line of item.shape.paths) {
                line.forEach(({ lon, lat }, i) => {
                    const dx = px(longitude(lon, extent.wrap));
                    const dy = py(lat);
                    if (item.shape.kind === "Point") {
                        const radius = active ? 6.5 : 5;
                        path.moveTo(dx + radius, dy);
                        path.arc(dx, dy, radius, 0, 2 * Math.PI);
                    } else if (i === 0) path.moveTo(dx, dy);
                    else path.lineTo(dx, dy);
                });
                if (item.shape.kind === "Polygon") path.closePath();
            }
            ctx.lineWidth = active ? 6 : 4;
            ctx.strokeStyle = palette.halo;
            ctx.stroke(path);
            ctx.lineWidth = active ? 3 : 2;
            ctx.strokeStyle = color;
            ctx.stroke(path);
            if (item.shape.kind !== "LineString") {
                ctx.fillStyle = color;
                ctx.globalAlpha = item.shape.kind === "Point" ? 1 : 0.25;
                ctx.fill(path, item.shape.kind === "Polygon" ? "evenodd" : "nonzero");
                ctx.globalAlpha = 1;
            }
        }

        // Label individual waypoints on small maps without covering nearby names.
        if (features.length <= 24) {
            ctx.save();
            ctx.font = "600 12px system-ui";
            ctx.lineWidth = 3;
            ctx.strokeStyle = palette.halo;
            ctx.fillStyle = palette.text;
            const labels: { left: number; right: number; top: number }[] = [];
            for (const { shapes, name, hidden } of features) {
                if (hidden) continue;
                const shape = shapes[0];
                if (shapes.length !== 1 || shape?.kind !== "Point") continue;
                const path = shape.paths[0];
                const pin = path?.[0];
                if (!pin || path?.length !== 1) continue;
                const dx = px(longitude(pin.lon, extent.wrap));
                const dy = py(pin.lat);
                if (dx < 0 || dx > width || dy < 0 || dy > height) continue;
                const length = ctx.measureText(name).width;
                if (length > width / 2) continue;
                const left = dx + length + 15 < width ? dx + 11 : dx - length - 11;
                const right = left + length;
                if (
                    labels.some(
                        (l) => Math.abs(l.top - dy) < 16 && l.left < right && l.right > left,
                    )
                )
                    continue;
                labels.push({ left, right, top: dy });
                ctx.strokeText(name, left, dy + 4);
                ctx.fillText(name, left, dy + 4);
            }
            ctx.restore();
        }

        const units = metresPerDegree(latitude(y)) / scale;
        const metres = step(90 * units);
        const bar = metres / units;
        ctx.fillStyle = palette.halo;
        ctx.globalAlpha = 0.88;
        ctx.fillRect(7, height - 32, Math.max(64, bar + 12), 26);
        ctx.globalAlpha = 1;
        ctx.fillStyle = palette.text;
        ctx.fillText(formatDistance(metres), 13, height - 17);
        ctx.fillRect(13, height - 13, bar, 2);
        ctx.fillRect(13, height - 16, 2, 4);
        ctx.fillRect(11 + bar, height - 16, 2, 4);
    }

    function fit(feature?: MapFeature) {
        if (!width || !height) return;
        fitted = !feature;
        const visible = feature ? [feature] : features.filter((item) => !item.hidden);
        const box = visible.length && visible.length < features.length ? bounds(visible) : extent;
        x = longitude(box.x, extent.wrap);
        y = box.y;
        const size = Math.min(
            Math.max(width - 60, width / 2) / box.width,
            (height - 70) / box.height,
        );
        const pointScale = feature ? Math.max(scale, width / 8) : width / 8;
        scale = Math.max(width / 720, Math.min(1e6, Number.isFinite(size) ? size : pointScale));
        paint();
    }
    function zoom(factor: number, dx = width / 2, dy = height / 2) {
        const next = Math.max(width / 720, Math.min(1e6, scale * factor));
        x += (dx - width / 2) * (1 / scale - 1 / next);
        y += (height / 2 - dy) * (1 / scale - 1 / next);
        scale = next;
        boundView();
    }
    function boundView() {
        fitted = false;
        x = Math.max(-180, Math.min(extent.wrap ? 360 : 180, x));
        y = Math.max(-180, Math.min(180, y));
        paint();
    }
    function hit(shape: Shape, path: Path2D, dx: number, dy: number) {
        if (!ctx) return false;
        ctx.lineWidth = 12;
        return (
            ctx.isPointInStroke(path, dx, dy) ||
            (shape.kind !== "LineString" && ctx.isPointInPath(path, dx, dy, "evenodd"))
        );
    }

    let drag: { left: number; top: number; x: number; y: number; id: number } | undefined;
    canvas.onpointerdown = (event) => {
        if (!event.isPrimary || event.button !== 0) return;
        canvas.setPointerCapture(event.pointerId);
        drag = { left: event.clientX, top: event.clientY, x, y, id: event.pointerId };
    };
    canvas.onpointermove = (event) => {
        if (!drag || drag.id !== event.pointerId) return;
        x = drag.x - (event.clientX - drag.left) / scale;
        y = drag.y + (event.clientY - drag.top) / scale;
        boundView();
    };
    canvas.onpointerup = (event) => {
        if (!drag || drag.id !== event.pointerId) return;
        const moved = Math.hypot(event.clientX - drag.left, event.clientY - drag.top);
        drag = undefined;
        if (moved > 4) return;
        const picked = shapes.findLast(
            (item) =>
                !features[item.index]?.hidden &&
                hit(item.shape, item.path, event.offsetX * ratio, event.offsetY * ratio),
        );
        if (picked) choose(picked.index);
    };
    canvas.onlostpointercapture = () => {
        drag = undefined;
    };
    canvas.onwheel = (event) => {
        event.preventDefault();
        zoom(event.deltaY > 0 ? 0.8 : 1.25, event.offsetX, event.offsetY);
    };
    canvas.onkeydown = (event) => {
        switch (event.key) {
            case "+":
            case "=":
                zoom(2);
                break;
            case "-":
                zoom(0.5);
                break;
            case "Home":
                fit();
                break;
            case "ArrowLeft":
                x -= 44 / scale;
                break;
            case "ArrowRight":
                x += 44 / scale;
                break;
            case "ArrowUp":
                y += 44 / scale;
                break;
            case "ArrowDown":
                y -= 44 / scale;
                break;
            default:
                return;
        }
        event.preventDefault();
        event.stopPropagation();
        if (event.key.startsWith("Arrow")) boundView();
    };
    const observer = new ResizeObserver(() => {
        if (!canvas.clientWidth || !canvas.clientHeight) return;
        width = canvas.clientWidth;
        height = canvas.clientHeight;
        ratio = Math.min(window.devicePixelRatio, 2);
        canvas.width = width * ratio;
        canvas.height = height * ratio;
        if (fitted) fit();
        else paint();
    });
    observer.observe(canvas);
    signal.addEventListener("abort", () => observer.disconnect());

    return {
        fit,
        paint,
        theme,
        zoom,
        select(index: number, focus: boolean) {
            selected = index;
            if (focus) fit(features[index]);
            else paint();
        },
    };
}
