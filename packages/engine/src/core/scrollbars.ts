export const SCROLLBAR_CSS = `
@media (forced-colors: none) {
  * { scrollbar-width: thin; scrollbar-color: color-mix(in srgb, var(--doc-fg-2, currentColor) 55%, transparent) transparent; }
  ::-webkit-scrollbar { width: 8px; height: 8px; }
  ::-webkit-scrollbar-track, ::-webkit-scrollbar-corner { background: transparent; }
  ::-webkit-scrollbar-thumb { background: color-mix(in srgb, var(--doc-fg-2, currentColor) 55%, transparent); border: 2px solid transparent; border-radius: 8px; background-clip: padding-box; }
  @media (hover: hover) { ::-webkit-scrollbar-thumb:hover { background-color: color-mix(in srgb, var(--doc-fg-2, currentColor) 80%, transparent); } }
  @supports selector(::-webkit-scrollbar) { * { scrollbar-width: auto; scrollbar-color: auto; } }
}`;
