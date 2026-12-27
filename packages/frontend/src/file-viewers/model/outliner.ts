import * as THREE from "three";
import { control } from "./controls.js";
import {
    type Branch,
    bounds,
    type Hierarchy,
    type Item,
    itemsUnder,
    type Surface,
    Visibility,
} from "./hierarchy.js";

const folder =
    '<svg class="folder" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6V4h7l3 3h8v13H3Zm0 4h18"/></svg>';
const cube =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 2 9 5v10l-9 5-9-5V7Zm0 20V12l9-5M3 7l9 5"/></svg>';
const arrow = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg>';
const eye =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12q10-14 20 0-10 14-20 0Z"/><circle cx="12" cy="12" r="3"/><path class="slash" d="M3 3l18 18"/></svg>';

function describe(item: Item) {
    const materials = new Set<string>();
    for (const part of item.surfaces) {
        for (const material of [part.material].flat())
            if (material?.name) materials.add(material.name);
    }
    return [item.kind, item.note, ...materials].filter(Boolean).join(" · ");
}

function button(label: string, icon: string, className: string) {
    const element = document.createElement("button");
    element.title = label;
    element.setAttribute("aria-label", label);
    element.className = className;
    element.innerHTML = icon;
    return element;
}

export function attachOutliner(
    root: ShadowRoot,
    tree: Hierarchy,
    scene: THREE.Scene,
    camera: THREE.Camera,
    draw: () => void,
    signal: AbortSignal,
) {
    const aside = control(root, "aside");
    const toggle = control(root, ".hierarchy");
    const modes = control(aside, ".modes");
    const collections = control(modes, "button");
    const parents = control(modes, "button:last-child");
    const outline = control(aside, ".outline");
    const info = control(aside, ".info");
    const counter = control(aside, "small");
    const isolate = control<HTMLButtonElement>(aside, ".isolate");
    const state = new Visibility(tree);
    const expanded = new Set<Branch>();
    const rows = new Map<Branch, HTMLElement>();
    let roots = tree.roots;
    let selected: Branch | undefined;
    let highlighted: Surface[] = [];
    const box = new THREE.Box3();
    const helper = new THREE.Box3Helper(box);
    helper.visible = false;
    helper.renderOrder = 10;
    scene.add(helper);
    if (tree.parents && tree.roots[0]) {
        expanded.add(tree.roots[0]);
        const first = tree.roots[0].children[0];
        if (first?.children.length) expanded.add(first);
    } else {
        modes.hidden = true;
        if (roots.length === 1 && roots[0]) expanded.add(roots[0]);
    }
    const title = control(aside, "header span");
    title.textContent = title.title = tree.name;
    aside.hidden = toggle.hidden = false;
    toggle.onclick = () => {
        aside.hidden = !aside.hidden;
        toggle.setAttribute("aria-expanded", String(!aside.hidden));
    };

    function refresh() {
        const paths = roots === tree.roots ? state.paths : undefined;
        for (const [branch, row] of rows) {
            const { item } = branch;
            const active = selected?.item === item;
            row.classList.toggle("selected", active);
            row.classList.toggle(
                "dim",
                !state.visible.has(item) || !!(paths && !paths.has(branch)),
            );
            control(row, ".pick").setAttribute("aria-pressed", String(active));
            row.querySelector(".eye")?.setAttribute(
                "aria-pressed",
                String(!state.hidden.has(item)),
            );
        }
        let visible = 0;
        for (const item of state.visible) visible += item.surfaces.length;
        counter.textContent = `${visible} / ${state.owners.size}${tree.truncated ? " …" : ""}`;
        counter.title = tree.truncated ? "Partial hierarchy" : "Visible surfaces";
        highlighted = [];
        const heading = document.createElement("strong");
        if (selected) {
            for (const item of itemsUnder([selected], paths)) {
                if (state.visible.has(item)) highlighted.push(...item.surfaces);
            }
            heading.textContent = selected.item.name;
            const description = describe(selected.item);
            info.replaceChildren(heading, description);
            info.title = `${selected.item.name} · ${description}`;
        } else {
            heading.textContent = state.owners.size ? "Select a part" : "No mesh preview";
            info.replaceChildren(heading, tree.truncated ? "Partial hierarchy" : "Scene hierarchy");
            info.title = "";
        }
        isolate.disabled = !highlighted.length && !state.isolated;
        isolate.setAttribute("aria-pressed", String(Boolean(state.isolated)));
        draw();
    }
    function select(branch?: Branch) {
        selected = branch;
        if (state.isolated) {
            state.isolated = undefined;
            state.apply();
        }
        refresh();
    }
    function render(branches: Branch[], target: HTMLElement, level: number) {
        const list = document.createElement("ul");
        target.append(list);
        for (const branch of branches) {
            const { item, children } = branch;
            const entry = document.createElement("li");
            const row = document.createElement("div");
            row.className = "row";
            rows.set(branch, row);
            entry.append(row);
            list.append(entry);
            const open = expanded.has(branch);
            if (children.length) {
                const fold = button(`${open ? "Collapse" : "Expand"} ${item.name}`, arrow, "fold");
                fold.setAttribute("aria-expanded", String(open));
                fold.onclick = () => {
                    if (open) expanded.delete(branch);
                    else expanded.add(branch);
                    rebuild();
                    rows.get(branch)
                        ?.querySelector<HTMLButtonElement>(".fold")
                        ?.focus({ preventScroll: true });
                };
                row.append(fold);
            } else {
                const spacer = document.createElement("span");
                spacer.className = "fold";
                row.append(spacer);
            }
            const pick = button(
                item.name,
                item.kind === "Collection" || (children.length && !tree.parents) ? folder : cube,
                "pick",
            );
            const name = document.createElement("span");
            name.textContent = item.name;
            pick.append(name);
            pick.title = `${item.name} · ${describe(item)}`;
            pick.onclick = () => select(branch === selected ? undefined : branch);
            row.append(pick);
            if (
                !item.disabled &&
                (item.surfaces.length || (children.length && roots === tree.roots))
            ) {
                const visibility = button(`Show ${item.name}`, eye, "eye");
                visibility.onclick = () => {
                    state.isolated = undefined;
                    if (state.hidden.has(item)) state.hidden.delete(item);
                    else state.hidden.add(item);
                    state.apply();
                    refresh();
                };
                row.append(visibility);
            }
            if (open && children.length) {
                if (level >= 6) entry.className = "deep";
                render(children, entry, level + 1);
            }
        }
    }
    function rebuild(reveal?: Item) {
        const path = reveal && state.pathTo(roots, reveal);
        if (path) {
            selected = path.pop();
            for (const parent of path) expanded.add(parent);
        } else if (reveal) selected = undefined;
        const scroll = outline.scrollTop;
        outline.replaceChildren();
        rows.clear();
        render(roots, outline, 0);
        outline.scrollTop = scroll;
        if (path && selected) {
            const row = rows.get(selected);
            if (row)
                outline.scrollTop +=
                    row.getBoundingClientRect().top -
                    outline.getBoundingClientRect().top -
                    outline.clientHeight / 2;
        }
        refresh();
    }
    function changeView(branches: Branch[]) {
        roots = branches;
        collections.setAttribute("aria-pressed", String(roots === tree.roots));
        parents.setAttribute("aria-pressed", String(roots === tree.parents));
        state.isolated = undefined;
        state.apply();
        rebuild(selected?.item);
    }
    collections.onclick = () => changeView(tree.roots);
    parents.onclick = () => tree.parents && changeView(tree.parents);
    isolate.onclick = () => {
        state.isolated = state.isolated ? undefined : selected;
        state.apply();
        refresh();
    };
    control(aside, ".restore").onclick = () => {
        state.restore();
        select();
    };

    const canvas = control<HTMLCanvasElement>(root, "canvas");
    const ray = new THREE.Raycaster();
    let start: PointerEvent | undefined;
    canvas.addEventListener(
        "pointerdown",
        (event) => {
            start = event.isPrimary && event.button === 0 ? event : undefined;
        },
        { signal },
    );
    canvas.addEventListener(
        "pointerup",
        (event) => {
            if (
                !start ||
                event.pointerId !== start.pointerId ||
                Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) > 4 ||
                aside.hidden
            )
                return;
            const rect = canvas.getBoundingClientRect();
            ray.setFromCamera(
                new THREE.Vector2(
                    (2 * (event.clientX - rect.left)) / rect.width - 1,
                    1 - (2 * (event.clientY - rect.top)) / rect.height,
                ),
                camera,
            );
            const parts: Surface[] = [];
            for (const item of state.visible) parts.push(...item.surfaces);
            const hit = ray.intersectObjects(parts, false)[0];
            const item = hit && state.owners.get(hit.object as Surface);
            if (item) rebuild(item);
            else select();
        },
        { signal },
    );
    rebuild();
    return {
        setColor(value: string) {
            if (helper.material instanceof THREE.LineBasicMaterial) {
                helper.material.toneMapped = false;
                helper.material.color.setStyle(value);
            }
        },
        update() {
            helper.visible = highlighted.length > 0 && !aside.hidden;
            if (!helper.visible) return;
            for (const part of highlighted) part.updateWorldMatrix(true, false);
            bounds(highlighted, box);
            if (box.isEmpty()) helper.visible = false;
        },
    };
}
