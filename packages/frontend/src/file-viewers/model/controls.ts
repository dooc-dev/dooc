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
  :host{display:block;min-width:0;isolation:isolate;color-scheme:dark}
  *{box-sizing:border-box}
  section{--accent:#ff8a4c;--bar:#12161b;position:relative;overflow:hidden;border-radius:12px;color:#edf0f4;
    font:600 13px/1 DoocModelSans,system-ui,sans-serif;font-variant-numeric:tabular-nums;
    background:radial-gradient(ellipse at 50% 33%,#29313b 0%,#191e25 57%,#12161b 100%);container-type:inline-size}
  canvas{display:block;width:100%;height:clamp(228px,55cqw,70vh);outline-offset:-3px;cursor:grab;touch-action:none}
  canvas:active{cursor:grabbing}
  nav{display:flex;gap:6px;align-items:center;padding:5px 12px 9px;background:var(--bar);height:54px}
  button{display:grid;place-items:center;width:36px;height:36px;flex:none;border:0;padding:0;background:none;
    border-radius:6px;color:inherit;cursor:pointer;font:inherit}
  button:hover{background:#ffffff12}
  button[aria-pressed=true]{color:var(--accent)}
  :focus-visible{outline:2px solid var(--accent)}
  svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}
  .play[aria-label=Play] .pause,.play[aria-label=Pause] .start{display:none}
  .axes{position:relative;flex:none;width:40px;height:40px;touch-action:none;isolation:isolate;
    user-select:none;-webkit-touch-callout:none;cursor:grab;margin-inline:4px}
  .triad{position:absolute;inset:0;transition:transform 100ms ease-out}
  .axes.pressed .triad{transform:scale(1.24)}
  .axes.pressed,.axes.pressed button{cursor:grabbing}
  .triad svg{width:100%;height:100%;pointer-events:none;stroke-width:3;stroke:#c9d1d6}
  .triad line.back{stroke:#65717e}
  .triad line.active{stroke:var(--accent)}
  .triad button{position:absolute;transform:translate(-50%,-50%);border-radius:50%;width:12px;height:12px;
    background:var(--bar);color:#edf0f4;font-size:10px;font-weight:700}
  .triad button.back{width:5px;height:5px;box-shadow:inset 0 0 0 1px #87939e}
  .triad button::after{position:absolute;inset:-2px;content:"";border-radius:50%}
  .triad button.back::after{inset:-3px}
  .axes:not(.pressed) button:hover,.triad button.active{color:var(--accent);box-shadow:0 0 0 1px var(--accent)}
  .angle{position:absolute;left:50%;transform:translateX(-50%);bottom:calc(100% + 12px);white-space:nowrap;
    background:var(--bar);padding:5px 8px;border-radius:5px;font-size:12px}
  .angle:empty{display:none}
  time{white-space:nowrap}
  .end{color:#9aa5b0}
  input{appearance:none;flex:1;min-width:0;margin:0 9px;height:28px;background:transparent;cursor:pointer;
    --line:linear-gradient(to right,var(--accent) 0 var(--progress,0%),#525c68 var(--progress,0%) 100%)}
  input::-webkit-slider-runnable-track{background:var(--line);height:3px;border-radius:2px}
  input::-moz-range-track{background:var(--line);height:3px;border-radius:2px}
  input::-webkit-slider-thumb{appearance:none;margin-top:-4px;width:11px;height:11px;border-radius:50%;background:var(--bar);border:2px solid var(--accent)}
  input::-moz-range-thumb{box-sizing:border-box;width:11px;height:11px;border-radius:50%;background:var(--bar);border:2px solid var(--accent)}
  output{position:absolute;inset:0;display:grid;place-items:center;font-size:14px;text-align:center;padding:22px}
  output:empty{display:none}
  @media (prefers-reduced-motion:reduce){.triad{transition:none}}
  @container (max-width:420px){
    nav{padding-inline:4px;gap:0}.end{display:none}time{font-size:12px}button{width:33px}.axes{margin-inline:7px}
  }
</style>
<section>
  <canvas tabindex="0" aria-label="3D model. Drag to orbit, scroll to zoom. Space to play. Double-click or Home to reset."></canvas>
  <nav aria-label="3D controls">
    <button class="play" aria-label="Play" title="Play">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path class="start" d="M6 3.5 20 12 6 20.5Z"/>
        <g class="pause"><rect x="5" y="4" width="4.5" height="16" rx="1"/><rect x="14.5" y="4" width="4.5" height="16" rx="1"/></g>
      </svg>
    </button>
    <time>0:00</time>
    <input type="range" min="0" max="1" value="0" step="any" aria-label="Animation time">
    <time class="end">0:00</time>
    <div class="axes" role="group" aria-label="View axes. Click to align, drag to rotate. Home to reset.">
      <div class="triad"><svg viewBox="-50 -50 100 100" aria-hidden="true"></svg></div>
      <span class="angle"></span>
    </div>
    <button class="grid" aria-pressed="true" aria-label="Grid" title="Grid"><svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3V21M15 3V21M3 9H21M3 15H21"/></svg></button>
  </nav>
  <output role="status">Loading model…</output>
</section>`;
