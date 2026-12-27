import { MEDIA_CONTROLS_CSS } from "../../media-controls.js";
import { viewerTheme } from "../theme.js";
import dmSans from "./dm-sans-latin-standard-normal.woff2";

// Share the embedded face between viewers without changing the host's typography.
const typeface = new FontFace("DoocModelSans", dmSans, { weight: "100 1000" });
let instances = 0;
export function useControlFont(dispose: Array<() => void>) {
    if (++instances === 1) document.fonts.add(typeface);
    dispose.push(() => {
        if (--instances === 0) document.fonts.delete(typeface);
    });
}

export function control<T extends Element = HTMLElement>(root: ParentNode, selector: string): T {
    const node = root.querySelector<T>(selector);
    if (!node) throw new Error(`Missing viewer control ${selector}`);
    return node;
}

export const controls = `
<style>
  ${viewerTheme}
  :host{display:block;min-width:0;isolation:isolate}
  *{box-sizing:border-box}
  section{--accent:var(--doc-accent,LinkText);--ink:var(--doc-fg,CanvasText);--quiet:var(--doc-fg-2,GrayText);
    --bar:var(--doc-panel,Canvas);--edge:var(--doc-border-2,color-mix(in srgb,var(--ink) 16%,transparent));
    --back:var(--doc-bg-2,Canvas);--hover:color-mix(in srgb,var(--ink) 8%,transparent);
    --raised:var(--doc-panel-2,ButtonFace);--active:color-mix(in srgb,var(--accent) 68%,var(--ink));
    position:relative;overflow:hidden;border-radius:12px;border:1px solid var(--edge);color:var(--ink);
    font:600 13px/1 DoocModelSans,system-ui,sans-serif;font-variant-numeric:tabular-nums;
    background:var(--back);container-type:inline-size}
  canvas{display:block;width:100%;outline-color:var(--accent);outline-offset:-3px;cursor:grab;touch-action:none;
    background:radial-gradient(ellipse at 50% 33%,var(--bar),var(--back) 62%,var(--raised))}
  canvas:active{cursor:grabbing}
  .stage{display:flex;--height:clamp(228px,55cqw,70vh)}
  .stage canvas{flex:1;min-width:0;height:var(--height)}
  aside{display:flex;flex-direction:column;flex:none;width:clamp(232px,32%,320px);height:var(--height);
    background:var(--bar);border-left:1px solid var(--edge);font-size:12px;line-height:1.35}
  aside button{width:auto;height:27px;padding-inline:7px;min-width:0}
  aside header,aside footer,.modes,.row{display:flex;align-items:center;gap:3px}
  aside header,aside footer{flex:none;padding:7px 10px;color:var(--quiet);gap:6px}
  aside header{color:var(--ink);min-height:34px}
  aside header span,.pick span,.info{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  aside header span{flex:1}
  .modes{margin:0 9px 6px;background:var(--back);padding:3px;border-radius:7px;color:var(--quiet)}
  .modes button{flex:1}
  .modes [aria-pressed=true]{background:var(--raised);color:var(--ink)}
  .outline{flex:1;overflow:auto;overscroll-behavior:contain;padding:4px 6px 6px}
  .outline ul{padding:0;margin:0;list-style:none}
  .outline ul ul{margin-left:10px;padding-left:3px;border-left:1px solid var(--edge)}
  .outline .deep ul{margin-left:0;padding-left:0;border-left:0}
  .row{border-radius:5px;color:var(--ink)}
  .row.selected{background:color-mix(in srgb,var(--accent) 13%,transparent);color:var(--active)}
  .row.dim .pick,.row.dim .pick svg{color:var(--quiet)}
  .row button{padding:0}
  .row svg,aside header svg{width:15px;height:15px;flex:none}
  aside .fold{width:19px;flex:none;color:var(--quiet)}
  .fold svg{width:13px}
  .fold[aria-expanded=true] svg{transform:rotate(90deg)}
  .pick{display:flex;gap:6px;flex:1;text-align:left}
  .pick svg{color:var(--doc-info,var(--quiet))}
  .pick .folder{color:var(--doc-warn,var(--quiet))}
  .eye{width:25px;color:var(--quiet)}
  .eye[aria-pressed=true]{color:var(--ink)}
  .eye[aria-pressed=true] .slash{display:none}
  .eye[aria-pressed=false]{color:var(--quiet)}
  aside footer{border-top:1px solid var(--edge);padding:7px 9px}
  .info{flex:1;font-size:11px}
  .info strong{display:block;overflow:hidden;text-overflow:ellipsis;color:var(--ink);font-size:12px}
  aside footer button{color:var(--ink);background:var(--back);border:1px solid var(--edge)}
  aside button:disabled{opacity:.45;cursor:default}
  [hidden]{display:none!important}
  @container (max-width:570px){
    .stage{flex-direction:column}.stage canvas{flex:none}aside{width:100%;height:240px;border-left:0;border-top:1px solid var(--edge)}
  }
  nav{display:flex;border-top:1px solid var(--edge);gap:6px;align-items:center;padding:5px 12px 9px;background:var(--bar);min-height:54px}
  button{display:grid;place-items:center;width:36px;height:36px;flex:none;border:0;padding:0;background:none;
    border-radius:6px;color:inherit;cursor:pointer;font:inherit}
  button:enabled:hover{background:var(--hover)}
  button[aria-pressed=true]{color:var(--active)}
  :focus-visible{outline:2px solid var(--accent)}
  svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}
  .axes{position:relative;flex:none;width:40px;height:40px;touch-action:none;isolation:isolate;
    user-select:none;-webkit-touch-callout:none;cursor:grab;margin-inline:4px}
  .triad{position:absolute;inset:0;transition:transform 100ms ease-out}
  .axes.pressed .triad{transform:scale(1.24)}
  .axes.pressed,.axes.pressed button{cursor:grabbing}
  .triad svg{width:100%;height:100%;pointer-events:none;stroke-width:3;stroke:var(--ink)}
  .triad line.back{stroke:var(--quiet)}
  .triad line.active{stroke:var(--accent)}
  .triad button{position:absolute;transform:translate(-50%,-50%);border-radius:50%;width:12px;height:12px;
    background:var(--bar);color:var(--ink);font-size:10px;font-weight:700}
  .triad button.back{width:5px;height:5px;box-shadow:inset 0 0 0 1px var(--quiet)}
  .triad button::after{position:absolute;inset:-2px;content:"";border-radius:50%}
  .triad button.back::after{inset:-3px}
  .axes:not(.pressed) button:hover,.triad button.active{color:var(--accent);box-shadow:0 0 0 1px var(--accent)}
  .angle{position:absolute;border:1px solid var(--edge);left:50%;transform:translateX(-50%);bottom:calc(100% + 12px);white-space:nowrap;
    background:var(--bar);padding:5px 8px;border-radius:5px;font-size:12px}
  .angle:empty{display:none}
  output{position:absolute;inset:0;display:grid;place-items:center;font-size:14px;text-align:center;padding:22px}
  output:empty{display:none}
  @media (forced-colors:active){
    .row.selected,.modes [aria-pressed=true],button[aria-pressed=true]:not(.eye){outline:1px solid Highlight;outline-offset:-1px}
    button:focus-visible,input:focus-visible{outline:2px dashed Highlight;outline-offset:-3px}
    aside button:disabled{opacity:1;color:GrayText}
  }
  @media (prefers-reduced-motion:reduce){.triad{transition:none}}
  @container (max-width:420px){
    nav{padding-inline:4px;gap:0}button{width:33px}.axes{margin-inline:7px}
  }
  @container (max-width:300px){
    nav{flex-wrap:wrap;justify-content:center}
    .video-player{flex-basis:100%}
  }
  ${MEDIA_CONTROLS_CSS}
</style>
<section>
  <div class="stage">
    <canvas tabindex="0" aria-label="3D model. Drag to orbit, scroll to zoom. Space to play. Double-click or Home to reset."></canvas>
    <aside id="scene-tree" aria-label="Scene hierarchy" hidden>
      <header>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 10 5-10 5L2 8Zm-10 9 10 5 10-5M2 16l10 5 10-5"/></svg>
        <span></span><small></small>
      </header>
      <div class="modes" role="group" aria-label="Hierarchy">
        <button aria-pressed="true">Collections</button>
        <button aria-pressed="false">Parents</button>
      </div>
      <div class="outline"></div>
      <footer>
        <div class="info" role="status"></div>
        <button class="isolate" aria-pressed="false">Isolate</button>
        <button class="restore" title="Restore saved visibility">Reset</button>
      </footer>
    </aside>
  </div>
  <nav aria-label="3D controls">
    <div class="video-player"></div>
    <div class="axes" role="group" aria-label="View axes. Click to align, drag to rotate. Home to reset.">
      <div class="triad"><svg viewBox="-50 -50 100 100" aria-hidden="true"></svg></div>
      <span class="angle"></span>
    </div>
    <button class="grid" aria-pressed="true" aria-label="Grid" title="Grid"><svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3V21M15 3V21M3 9H21M3 15H21"/></svg></button>
    <button class="hierarchy" hidden aria-expanded="true" aria-controls="scene-tree" aria-label="Scene hierarchy" title="Scene hierarchy">
      <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="7" height="5" rx="1"/><path d="M6 8v12h6M6 13h6M15 13h6M15 20h6"/></svg>
    </button>
  </nav>
  <output role="status">Loading model…</output>
</section>`;
