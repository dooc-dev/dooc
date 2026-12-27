// The reader reserves the same space before a module arrives and while it decodes the file.
// A status replaced by error text no longer has the inner span and returns to normal flow.
export const PREVIEW_LOADING_CSS = `
[data-preview-loading]:has(> span) {
  display: block; container: preview-loading / inline-size; box-sizing: border-box;
  width: 100%; min-width: 0; padding: 0; overflow: hidden; border-radius: 12px;
  color: var(--doc-fg-2, CanvasText); background: var(--doc-bg-2, Canvas);
  border: 1px solid var(--doc-border, ButtonBorder);
  font: 500 13px/1.5 var(--font-sans, system-ui, sans-serif); text-align: center;
}
[data-preview-loading] > span {
  box-sizing: border-box; display: flex; justify-content: center; align-items: center;
  min-height: 192px; padding: 16px; gap: 10px; overflow-wrap: anywhere;
}
[data-preview-loading] > span::before {
  content: ""; box-sizing: border-box; width: 17px; height: 17px; flex: none; border-radius: 50%;
  border: 2px solid var(--doc-border-2, GrayText); border-top-color: var(--doc-accent, Highlight);
}
@media (prefers-reduced-motion: no-preference) {
  [data-preview-loading] > span::before { animation: preview-loading-turn 850ms linear infinite; }
}
@keyframes preview-loading-turn { to { transform: rotate(1turn); } }
@media (forced-colors: active) {
  [data-preview-loading] > span::before { border-color: GrayText; border-top-color: Highlight; }
}
/* The animation reserves a stage, a playback row and the two-column layer inspector. */
[data-preview-loading="lottie"] > span { --tools: 45px; --layers: 228px;
  min-height: calc(clamp(200px, 54cqw, 65vh) + var(--tools) + var(--layers)); }
[data-preview-loading="psd"] > span { min-height: calc(clamp(200px, 54cqw, 65vh) + 53px); }
[data-preview-loading="map"] > span { min-height: calc(clamp(220px, 50cqw, 55vh) + 47px + clamp(128px, 16vh, 152px)); }
[data-preview-loading="dooc-model-viewer"] > span { min-height: calc(clamp(228px, 55cqw, 70vh) + 55px); }
[data-preview-loading="calendar"] > span, [data-preview-loading="font"] > span { min-height: clamp(320px, 50vh, 490px); }
@container preview-loading (max-width: 580px) {
  [data-preview-loading="lottie"] > span { --tools: 85px; }
  [data-preview-loading="psd"] > span { min-height: calc(clamp(200px, 54cqw, 65vh) + clamp(220px, 32vh, 280px) + 105px); }
}
@container preview-loading (max-width: 480px) {
  [data-preview-loading="lottie"] > span { --layers: calc(36px + 2 * clamp(126px, 18vh, 155px)); }
}
@container preview-loading (max-width: 260px) {
  [data-preview-loading="lottie"] > span { --tools: 113px; }
}
@container preview-loading (width < 244px) {
  [data-preview-loading="lottie"] > span { --tools: 149px; }
}
@container inline-preview (height > 0px) {
  [data-preview-loading]:has(> span) { height: 100%; }
  [data-preview-loading] > span { min-height: 100%; }
}
`;
