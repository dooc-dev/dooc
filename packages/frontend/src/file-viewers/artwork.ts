import { viewerTheme } from "./theme.js";

// Canvas viewers share a local checkerboard, with solid alternatives for light or dark artwork.
export const artworkStyle = `
  ${viewerTheme}
  :host{display:block;min-width:0}
  *{box-sizing:border-box}
  section{--edge:var(--doc-border,color-mix(in srgb,currentColor 16%,transparent));--accent:var(--doc-accent,Highlight);
    --muted:var(--doc-fg-2,color-mix(in srgb,CanvasText 78%,Canvas));
    --tint:var(--doc-bg-2,color-mix(in srgb,currentColor 6%,transparent));
    --hover:var(--doc-panel-2,color-mix(in srgb,currentColor 12%,transparent));
    color:var(--doc-fg,CanvasText);background:var(--doc-panel,Canvas);text-align:left;
    font:500 13px/1.4 system-ui,sans-serif;
    border:1px solid var(--edge);border-radius:12px;overflow:hidden;container-type:inline-size}
  nav{display:flex;align-items:center;gap:6px;padding:7px 10px;flex-wrap:wrap;border-top:1px solid var(--edge)}
  button,select{border:1px solid transparent;cursor:pointer;color:inherit;background:none;
    border-radius:6px;padding:5px 8px;min-height:32px;font:inherit}
  select{background:var(--tint);border-color:var(--edge);min-width:0;max-width:100%;text-overflow:ellipsis}
  :is(button:enabled,select:enabled,summary):hover{background:var(--hover)}
  button[aria-pressed=true],details:not([open]):has([aria-pressed=true])>summary{
    background:color-mix(in srgb,var(--accent) 16%,transparent);font-weight:650;box-shadow:inset 3px 0 var(--accent)}
  button[aria-pressed=true] small{color:inherit}
  button:disabled{color:var(--doc-fg-3,GrayText);cursor:default}
  :focus-visible{outline:2px solid var(--accent);outline-offset:-2px}
  input:focus-visible{outline-offset:2px}
  output{display:block;text-align:center;padding:16px;overflow-wrap:anywhere;font:500 13px/1.5 system-ui,sans-serif;
    color:var(--doc-fg,CanvasText);background:var(--doc-panel,Canvas)}
  output.error{color:var(--doc-danger,CanvasText)}
  output:empty,[hidden]{display:none}
  .stage{height:clamp(200px,54cqw,65vh);background:var(--doc-bg,Canvas) repeating-conic-gradient(
    color-mix(in srgb,currentColor 8%,transparent) 0 25%,transparent 0 50%) 0 0 / 20px 20px}
  .stage[data-background=light]{background:#fff}
  .stage[data-background=dark]{background:#191e25}
  canvas{display:block}
  .meta{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-variant-numeric:tabular-nums}
  @media (forced-colors:active){
    :is(button:enabled,select:enabled,summary):hover{text-decoration:underline}
    :where(button[aria-pressed=true],details:not([open]):has([aria-pressed=true])>summary){
      outline:1px solid Highlight;outline-offset:-1px;text-decoration:underline}
    :is(button,summary,input,select):focus-visible{outline:2px dashed Highlight;outline-offset:-3px}
    /* Only explicit artwork backgrounds keep their colors. */
    .stage:is([data-background=light],[data-background=dark]){forced-color-adjust:none}
    .stage output{forced-color-adjust:auto}
  }
`;

export const backgrounds = `<select aria-label="Preview background">
    <option value="grid">Checkerboard</option><option value="light">White</option><option value="dark">Dark</option>
</select>`;

export function part<T extends HTMLElement = HTMLElement>(root: ShadowRoot, selector: string) {
    const element = root.querySelector<T>(selector);
    if (!element) throw new Error(`Missing control ${selector}.`);
    return element;
}

function showStatus(root: ShadowRoot, kind: string, failure?: string) {
    root.innerHTML = `<style>${artworkStyle}</style><output role="status"></output>`;
    const output = part(root, "output");
    output.classList.toggle("error", failure !== undefined);
    if (failure !== undefined) output.textContent = failure;
    else {
        output.dataset.previewLoading = kind;
        const message = document.createElement("span");
        message.textContent = "Loading preview…";
        output.append(message);
    }
}

export abstract class ArtworkViewer extends HTMLElement {
    declare file: File;
    #controller?: AbortController;

    abstract readonly kind: "lottie" | "psd";
    abstract mount(root: ShadowRoot, signal: AbortSignal): Promise<void>;

    async connectedCallback() {
        const root = this.shadowRoot ?? this.attachShadow({ mode: "open" });
        const controller = new AbortController();
        this.#controller = controller;
        showStatus(root, this.kind);
        try {
            await this.mount(root, controller.signal);
            if (controller.signal.aborted) return;
            const background = part<HTMLSelectElement>(root, '[aria-label="Preview background"]');
            const stage = part(root, ".stage");
            background.onchange = () => {
                stage.dataset.background = background.value;
            };
        } catch (error) {
            if (controller.signal.aborted) return;
            controller.abort();
            showStatus(
                root,
                this.kind,
                error instanceof Error ? error.message : "Could not load this file.",
            );
        }
    }

    disconnectedCallback() {
        this.#controller?.abort();
        this.shadowRoot?.replaceChildren();
    }

    connectedMoveCallback() {}
}
