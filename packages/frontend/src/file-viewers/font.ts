import { hasVariations } from "./font-variations.js";
import { viewerTheme } from "./theme.js";

const layout = `
<style>
  ${viewerTheme}
  :host{display:block;min-width:0}
  section{--accent:var(--doc-accent,LinkText);--rule:var(--doc-border,color-mix(in srgb,currentColor 16%,transparent));
    --soft:var(--doc-bg-2,color-mix(in srgb,currentColor 4%,transparent));
    color:var(--doc-fg,CanvasText);background:var(--doc-panel,Canvas);border:1px solid var(--rule);border-radius:12px;
    overflow:hidden;font:13px/1.5 system-ui,sans-serif;font-variant-numeric:tabular-nums}
  *{box-sizing:border-box}
  [hidden],output:empty{display:none}
  output{display:block;padding:14px;overflow-wrap:anywhere;color:var(--doc-fg-2,inherit)}
  output.error{color:var(--doc-danger,inherit)}
  header,nav,label,.axis{display:flex;align-items:center;gap:10px}
  header,nav,details{padding:10px 14px}
  header,nav{background:var(--soft)}
  header{border-bottom:1px solid var(--rule)}
  strong{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;margin-inline-end:auto}
  textarea{display:block;width:100%;padding:12px 16px;height:clamp(150px,24vh,240px);min-height:108px;max-height:55vh;
    resize:vertical;border:none;font-size:36px;line-height:1.35;background:transparent;color:inherit;caret-color:var(--doc-accent,auto)}
  textarea::placeholder{color:var(--doc-fg-2,GrayText);opacity:1}
  textarea,.glyphs button,.specimen{font-family:var(--sample),sans-serif;font-variation-settings:var(--variations,normal);
    font-synthesis:none;font-variant-numeric:normal}
  button,select{background:var(--doc-panel,Canvas);color:inherit;border-radius:6px;border:1px solid var(--rule);
    padding:5px 9px;font:inherit}
  button,select,input,summary{cursor:pointer}
  button:hover,select:hover{border-color:var(--accent)}
  button:hover{background:var(--soft)}
  :focus-visible{outline:2px solid var(--accent);outline-offset:-2px}
  nav{flex-wrap:wrap;column-gap:22px;border-block:1px solid var(--rule)}
  label,.axis{flex:1 1 205px;min-width:0}
  input{margin:0;flex:1;min-width:36px}
  nav span{min-width:6ch;text-align:end;white-space:nowrap}
  .characters{container-type:inline-size;height:clamp(192px,26vh,224px);overflow:auto;overscroll-behavior:contain;scrollbar-gutter:stable}
  .specimen{font-size:clamp(18px,5cqw,32px);overflow-wrap:anywhere;line-height:1.4;padding:0 14px 12px}
  details[open] + .specimen{display:none}
  summary{font-weight:600}
  details select{margin-top:10px;max-width:100%}
  .glyphs{display:grid;grid-template-columns:repeat(auto-fill,minmax(40px,1fr));gap:4px;margin:10px 0}
  .glyphs button{font-size:22px;line-height:42px;height:44px;padding:0;overflow:hidden}
  p{margin:0;font-size:12px;color:var(--doc-fg-2,inherit)}
  @media (forced-colors: active) {
    button:hover,select:hover{border-color:Highlight}
  }
</style>
<section>
  <output role="status" data-preview-loading="font"><span>Loading font…</span></output>
  <div hidden>
    <header><strong></strong><button type="button">Reset</button></header>
    <textarea dir="auto" aria-label="Sample text" spellcheck="false" placeholder="Type to try this font">The quick brown fox jumps over the lazy dog. 0123456789</textarea>
    <nav aria-label="Font settings">
      <label>Size <input type="range" min="12" max="144" value="36" aria-label="Font size"><span></span></label>
      <div class="axis" hidden>
        <select aria-label="Variation axis"></select>
        <input type="range" aria-label="Axis value"><span></span>
      </div>
      <p hidden>Only axes supported by this font affect the sample.</p>
    </nav>
    <div class="characters">
      <details>
        <summary>Character samples</summary>
        <select aria-label="Character set"></select>
        <p>Select a character to insert it. Missing glyphs use the browser's fallback fonts.</p>
        <div class="glyphs" role="group" aria-label="Insert character"></div>
      </details>
      <div class="specimen">ABCDEFGHIJKLMNOPQRSTUVWXYZ<br>abcdefghijklmnopqrstuvwxyz<br>0123456789 &amp;!?@#%</div>
    </div>
  </div>
</section>`;

const ranges: Record<string, [number, number]> = {
    "Basic Latin": [0x21, 0x7e],
    "Latin-1": [0xa1, 0xff],
    Greek: [0x391, 0x3c9],
    Cyrillic: [0x410, 0x44f],
    Hiragana: [0x3041, 0x3096],
    Katakana: [0x30a1, 0x30fa],
    "CJK ideographs": [0x4e00, 0x4e5f],
    "Private use": [0xe000, 0xe05f],
};

const axes: Record<string, [string, number, number, number]> = {
    wght: ["Weight", 1, 1000, 400],
    wdth: ["Width", 50, 200, 100],
    slnt: ["Slant", -30, 30, 0],
    opsz: ["Optical size", 6, 144, 36],
    ital: ["Italic", 0, 1, 0],
};

function variations(section: HTMLElement) {
    const field = section.querySelector(".axis");
    const select = field?.querySelector("select");
    const slider = field?.querySelector("input");
    const value = field?.querySelector("span");
    const note = section.querySelector("nav p");
    if (!field || !select || !slider || !value || !note) return;
    const settings = new Map<string, number>();
    for (const [tag, [label]] of Object.entries(axes)) select.add(new Option(label, tag));
    const showAxis = () => {
        const axis = axes[select.value];
        if (!axis) return;
        slider.min = String(axis[1]);
        slider.max = String(axis[2]);
        slider.valueAsNumber = settings.get(select.value) ?? axis[3];
        value.textContent = slider.value;
    };
    slider.oninput = () => {
        settings.set(select.value, slider.valueAsNumber);
        value.textContent = slider.value;
        const css = [...settings].map(([tag, val]) => `"${tag}" ${val}`).join(",");
        section.style.setProperty("--variations", css);
    };
    select.onchange = showAxis;
    field.removeAttribute("hidden");
    note.removeAttribute("hidden");
    showAxis();
    return () => {
        settings.clear();
        section.style.removeProperty("--variations");
        select.selectedIndex = 0;
        showAxis();
    };
}

function characterSamples(section: HTMLElement, sample: HTMLTextAreaElement) {
    const select = section.querySelector<HTMLSelectElement>("details select");
    const grid = section.querySelector<HTMLElement>(".glyphs");
    if (!select || !grid) return;
    for (const label of Object.keys(ranges)) select.add(new Option(label, label));
    const render = () => {
        const range = ranges[select.value];
        if (!range) return;
        grid.replaceChildren();
        for (let code = range[0]; code <= range[1]; code++) {
            const button = document.createElement("button");
            button.type = "button";
            button.textContent = String.fromCodePoint(code);
            button.title = `U+${code.toString(16).toUpperCase().padStart(4, "0")}`;
            grid.append(button);
        }
    };
    grid.onclick = (event) => {
        if (!(event.target instanceof HTMLButtonElement)) return;
        sample.setRangeText(
            event.target.textContent ?? "",
            sample.selectionStart,
            sample.selectionEnd,
            "end",
        );
        sample.focus();
    };
    select.onchange = render;
    render();
}

export default class FontViewer extends HTMLElement {
    declare file: File;
    private face?: FontFace;

    async connectedCallback() {
        const root = this.shadowRoot || this.attachShadow({ mode: "open" });
        root.innerHTML = layout;
        const status = root.querySelector("output");
        const section = root.querySelector("div");
        const name = root.querySelector("strong");
        const reset = root.querySelector("button");
        const sample = root.querySelector("textarea");
        const size = root.querySelector("input");
        const value = section?.querySelector("span");
        if (!status || !section || !name || !reset || !sample || !size || !value) return;
        try {
            const bytes = await this.file.arrayBuffer();
            if (!status.isConnected) return;
            const family = `DoocPreview-${crypto.getRandomValues(new Uint32Array(2)).join("-")}`;
            const face = await new FontFace(family, bytes).load();
            if (!status.isConnected) return;
            this.face = face;
            document.fonts.add(face);
            section.style.setProperty("--sample", family);
            const resize = () => {
                sample.style.fontSize = `${size.value}px`;
                value.textContent = `${size.value} px`;
            };
            name.textContent = this.file.name;
            size.oninput = resize;
            resize();
            const resetAxes = hasVariations(bytes) ? variations(section) : undefined;
            characterSamples(section, sample);
            reset.onclick = () => {
                sample.value = sample.defaultValue;
                size.value = size.defaultValue;
                resize();
                resetAxes?.();
            };
            section.hidden = false;
            status.textContent = "";
        } catch {
            status.className = "error";
            status.textContent = "This font is invalid or unsupported by the browser.";
        }
    }

    disconnectedCallback() {
        if (this.face) document.fonts.delete(this.face);
        this.face = undefined;
    }
    connectedMoveCallback() {}
}
