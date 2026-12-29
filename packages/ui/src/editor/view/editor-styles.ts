/**
 * Scoped base stylesheet for `@fourjs/ui` DOM-hosted code editors.
 *
 * Original native TypeScript implementation for fourJS.
 */

/**
 * Self-contained scoped base stylesheet for `@fourjs/ui` DOM-hosted code
 * editors, driven by `--four-editor-*` CSS custom properties.
 */
export const EDITOR_BASE_CSS = `
[data-four-editor="root"] {
  --four-editor-bg: #1e1e1e;
  --four-editor-fg: #d4d4d4;
  --four-editor-gutter-bg: #1e1e1e;
  --four-editor-gutter-fg: #858585;
  --four-editor-gutter-active-fg: #c6c6c6;
  --four-editor-line-highlight: rgba(255, 255, 255, 0.06);
  --four-editor-selection: rgba(38, 79, 120, 0.75);
  --four-editor-selection-secondary: rgba(38, 79, 120, 0.45);
  --four-editor-cursor: #aeafad;
  --four-editor-ruler: rgba(90, 90, 90, 0.6);
  --four-editor-indent-guide: rgba(128, 128, 128, 0.35);
  --four-editor-indent-guide-active: rgba(180, 180, 180, 0.7);
  --four-editor-whitespace: rgba(180, 180, 180, 0.35);
  --four-editor-control-char: #f48771;
  --four-editor-sticky-bg: #252526;
  --four-editor-minimap-bg: rgba(0, 0, 0, 0.12);
  --four-editor-minimap-slider: rgba(121, 121, 121, 0.3);
  position: relative;
  overflow: hidden;
  background-color: var(--four-editor-bg);
  color: var(--four-editor-fg);
  font-family: Consolas, "Courier New", monospace;
  user-select: none;
  box-sizing: border-box;
}
[data-four-editor="root"] [data-four-editor="gutter"] {
  position: absolute;
  top: 0;
  overflow: hidden;
  background-color: var(--four-editor-gutter-bg);
  color: var(--four-editor-gutter-fg);
}
[data-four-editor="root"] [data-four-editor="gutter-line"] {
  position: absolute;
  left: 0;
  right: 0;
  display: flex;
  align-items: center;
  box-sizing: border-box;
}
[data-four-editor="root"] .four-editor-gutter-active {
  background-color: var(--four-editor-line-highlight);
  color: var(--four-editor-gutter-active-fg);
}
[data-four-editor="root"] [data-four-editor="content"] {
  position: absolute;
  top: 0;
  overflow: hidden;
}
[data-four-editor="root"] [data-four-editor="lines"] {
  position: absolute;
  top: 0;
  left: 0;
  height: 100%;
}
[data-four-editor="root"] [data-four-editor="line"] {
  position: absolute;
  left: 0;
  right: 0;
  white-space: pre;
  box-sizing: border-box;
}
[data-four-editor="root"] .four-editor-line-active {
  background-color: var(--four-editor-line-highlight);
}
[data-four-editor="root"] [data-four-editor="selection"] {
  position: absolute;
  top: 0;
  bottom: 0;
  pointer-events: none;
  background-color: var(--four-editor-selection);
}
[data-four-editor="root"] .four-editor-selection-secondary {
  background-color: var(--four-editor-selection-secondary);
}
[data-four-editor="root"] [data-four-editor="cursor"] {
  position: absolute;
  top: 0;
  pointer-events: none;
  background-color: var(--four-editor-cursor);
}
[data-four-editor="root"] [data-four-editor="cursor"][data-cursor-style="block-outline"] {
  background-color: transparent;
  outline: 1px solid var(--four-editor-cursor);
}
[data-four-editor="root"] [data-four-editor="cursor"][data-cursor-style="underline"],
[data-four-editor="root"] [data-four-editor="cursor"][data-cursor-style="underline-thin"] {
  top: auto;
  bottom: 0;
}
[data-four-editor="root"] [data-four-editor="indent-guide"] {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 1px;
  pointer-events: none;
  background-color: var(--four-editor-indent-guide);
}
[data-four-editor="root"] .four-editor-indent-guide-active {
  background-color: var(--four-editor-indent-guide-active);
}
[data-four-editor="root"] [data-four-editor="whitespace"] {
  position: absolute;
  top: 0;
  bottom: 0;
  pointer-events: none;
  color: var(--four-editor-whitespace);
}
[data-four-editor="root"] [data-four-editor="control-char"] {
  position: absolute;
  top: 0;
  bottom: 0;
  pointer-events: none;
  color: var(--four-editor-control-char);
}
[data-four-editor="root"] [data-four-editor="rulers"] {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  pointer-events: none;
}
[data-four-editor="root"] [data-four-editor="ruler"] {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 1px;
  background-color: var(--four-editor-ruler);
}
[data-four-editor="root"] [data-four-editor="sticky"] {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  background-color: var(--four-editor-sticky-bg);
  z-index: 4;
}
[data-four-editor="root"] [data-four-editor="sticky-line"] {
  position: absolute;
  left: 0;
  right: 0;
  white-space: pre;
}
[data-four-editor="root"] [data-four-editor="minimap"] {
  position: absolute;
  top: 0;
  overflow: hidden;
  background-color: var(--four-editor-minimap-bg);
}
[data-four-editor="root"] [data-four-editor="minimap-slider"] {
  position: absolute;
  left: 0;
  right: 0;
  background-color: var(--four-editor-minimap-slider);
}
[data-four-editor="root"] [data-four-editor="minimap-strip"] {
  position: absolute;
  left: 0;
  right: 0;
}
[data-four-editor="root"] [data-four-editor="overview"] {
  position: absolute;
  top: 0;
  overflow: hidden;
  pointer-events: none;
}
[data-four-editor="root"] [data-four-editor="overview-marker"] {
  position: absolute;
  left: 0;
  right: 0;
}
[data-four-editor="root"] [data-four-editor="input"] {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  border: 0;
  opacity: 0;
  resize: none;
}
`.trim();
