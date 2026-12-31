/**
 * Self-contained scoped base stylesheet for `@fourjs/ui/editor` DOM-hosted code
 * and diff editors, including default interactive widgets (suggest, hover,
 * signature help, find/replace, command palette, peek, context menu, rename,
 * and quick-fix actions), driven by `--four-editor-*` CSS custom properties.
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
  --four-editor-widget-bg: #252526;
  --four-editor-widget-border: #454545;
  --four-editor-suggest-bg: #252526;
  --four-editor-suggest-selected-bg: #04395e;
  --four-editor-hover-bg: #252526;
  --four-editor-find-match: rgba(234, 92, 0, 0.45);
  --four-editor-find-match-highlight: rgba(234, 92, 0, 0.25);
  --four-editor-error: #f14c4c;
  --four-editor-warning: #cca700;
  --four-editor-info: #3794ff;
  --four-editor-hint: #9cdcfe;
  --four-editor-focus-border: #007fd4;
  --four-editor-diff-inserted-line: rgba(155, 185, 85, 0.2);
  --four-editor-diff-removed-line: rgba(255, 0, 0, 0.2);
  --four-editor-diff-inserted-text: rgba(155, 185, 85, 0.35);
  --four-editor-diff-removed-text: rgba(255, 0, 0, 0.35);
  position: relative;
  overflow: hidden;
  background-color: var(--four-editor-bg);
  color: var(--four-editor-fg);
  font-family: Consolas, "Courier New", monospace;
  font-size: 14px;
  line-height: 20px;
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
  cursor: text;
}
[data-four-editor="root"] [data-four-editor="lines"] {
  position: absolute;
  top: 0;
  left: 0;
  height: 100%;
}
[data-four-editor="root"] [data-four-editor="view-zones"] {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  z-index: 3;
  pointer-events: auto;
}
[data-four-editor="root"] [data-four-editor="view-zone"] {
  position: absolute;
  left: 0;
  right: 0;
  box-sizing: border-box;
  overflow: hidden;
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
  cursor: pointer;
}
[data-four-editor="root"] [data-four-editor="fold"][data-fold-state="expanded"],
[data-four-editor="root"] [data-four-editor="fold"][data-fold-state="collapsed"] {
  cursor: pointer;
}
[data-four-editor="root"] [data-four-editor="lightbulb"] {
  position: absolute;
  left: 2px;
  width: 16px;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  z-index: 5;
  color: var(--four-editor-warning);
  font-size: 12px;
}
[data-four-editor="root"] [data-four-editor="minimap"] {
  position: absolute;
  top: 0;
  overflow: hidden;
  cursor: pointer;
  background-color: var(--four-editor-minimap-bg);
}
[data-four-editor="root"] [data-four-editor="minimap-slider"] {
  position: absolute;
  left: 0;
  right: 0;
  cursor: grab;
  background-color: var(--four-editor-minimap-slider);
}
[data-four-editor="root"] [data-four-editor="v-scrollbar"] {
  position: absolute;
  top: 0;
  right: 0;
  width: 10px;
  z-index: 6;
  cursor: pointer;
}
[data-four-editor="root"] [data-four-editor="v-scrollbar-thumb"] {
  position: absolute;
  left: 1px;
  right: 1px;
  border-radius: 4px;
  background-color: var(--four-editor-minimap-slider);
}
[data-four-editor="root"] [data-four-editor="h-scrollbar"] {
  position: absolute;
  bottom: 0;
  height: 10px;
  z-index: 6;
  cursor: pointer;
}
[data-four-editor="root"] [data-four-editor="h-scrollbar-thumb"] {
  position: absolute;
  top: 1px;
  bottom: 1px;
  border-radius: 4px;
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
[data-four-editor="root"] .four-editor-find-match {
  background-color: var(--four-editor-find-match-highlight);
}
[data-four-editor="root"] .four-editor-find-match-current {
  background-color: var(--four-editor-find-match);
  outline: 1px solid var(--four-editor-focus-border);
}
[data-four-editor="root"] .four-editor-marker-error {
  text-decoration: underline wavy var(--four-editor-error);
}
[data-four-editor="root"] .four-editor-marker-warning {
  text-decoration: underline wavy var(--four-editor-warning);
}
[data-four-editor="root"] .four-editor-marker-info {
  text-decoration: underline wavy var(--four-editor-info);
}
[data-four-editor="root"] .four-editor-marker-hint {
  text-decoration: underline dotted var(--four-editor-hint);
}
[data-four-editor="root"] .four-editor-diff-removed-line {
  background-color: var(--four-editor-diff-removed-line);
}
[data-four-editor="root"] .four-editor-diff-inserted-line {
  background-color: var(--four-editor-diff-inserted-line);
}
[data-four-editor="root"] .four-editor-diff-removed-char {
  background-color: var(--four-editor-diff-removed-text);
}
[data-four-editor="root"] .four-editor-diff-inserted-char {
  background-color: var(--four-editor-diff-inserted-text);
}
[data-four-editor="root"] .four-editor-diff-spacer {
  width: 100%;
  height: 100%;
  background: repeating-linear-gradient(
    -45deg,
    transparent,
    transparent 6px,
    rgba(128, 128, 128, 0.1) 6px,
    rgba(128, 128, 128, 0.1) 12px
  );
}
[data-four-editor="root"] .four-editor-diff-inline-deleted {
  width: 100%;
  height: 100%;
  white-space: pre;
  background-color: var(--four-editor-diff-removed-line);
  color: var(--four-editor-fg);
  opacity: 0.85;
  padding-left: 4px;
  box-sizing: border-box;
}
[data-four-diff-editor="sash"] {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 4px;
  cursor: col-resize;
  z-index: 6;
  background-color: var(--four-editor-widget-border, #454545);
}
[data-four-editor="root"] [data-four-editor="content-widgets"],
[data-four-editor="root"] [data-four-editor="overlay-widgets"],
[data-four-editor="root"] [data-four-editor="widgets"] {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  pointer-events: none;
  z-index: 10;
}
[data-four-editor="root"] [data-four-editor="widgets"] {
  z-index: 20;
}
[data-four-editor="root"] [data-four-editor-widget] {
  position: absolute;
  pointer-events: auto;
  background-color: var(--four-editor-widget-bg);
  color: var(--four-editor-fg);
  border: 1px solid var(--four-editor-widget-border);
  border-radius: 4px;
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.35);
  font-family: system-ui, -apple-system, Segoe UI, sans-serif;
  font-size: 12px;
  line-height: 1.4;
  box-sizing: border-box;
  user-select: text;
}
[data-four-editor="root"] [data-four-editor-widget="suggest"] {
  background-color: var(--four-editor-suggest-bg);
  min-width: 220px;
  max-width: 480px;
  display: flex;
  flex-direction: row;
  overflow: hidden;
}
[data-four-editor="root"] .four-editor-suggest-list {
  list-style: none;
  margin: 0;
  padding: 2px 0;
  max-height: 220px;
  min-width: 200px;
  overflow-y: auto;
  flex: 1 1 auto;
}
[data-four-editor="root"] .four-editor-suggest-item {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 3px 8px;
  cursor: pointer;
  white-space: nowrap;
}
[data-four-editor="root"] .four-editor-suggest-item[aria-selected="true"] {
  background-color: var(--four-editor-suggest-selected-bg);
}
[data-four-editor="root"] .four-editor-suggest-kind {
  display: inline-block;
  min-width: 24px;
  font-size: 10px;
  opacity: 0.75;
  text-transform: uppercase;
  font-family: Consolas, monospace;
}
[data-four-editor="root"] .four-editor-suggest-match {
  font-weight: 700;
  color: var(--four-editor-focus-border);
}
[data-four-editor="root"] .four-editor-suggest-detail {
  margin-left: auto;
  opacity: 0.7;
  font-size: 11px;
}
[data-four-editor="root"] .four-editor-suggest-docs {
  max-width: 240px;
  max-height: 220px;
  overflow-y: auto;
  padding: 6px 8px;
  border-left: 1px solid var(--four-editor-widget-border);
}
[data-four-editor="root"] [data-four-editor-widget="hover"] {
  background-color: var(--four-editor-hover-bg);
  max-width: 460px;
  max-height: 240px;
  overflow-y: auto;
  padding: 6px 10px;
}
[data-four-editor="root"] [data-four-editor-widget="signature-help"] {
  background-color: var(--four-editor-hover-bg);
  max-width: 480px;
  padding: 6px 10px;
}
[data-four-editor="root"] .four-editor-sig-header {
  display: flex;
  align-items: center;
  gap: 6px;
  font-family: Consolas, monospace;
}
[data-four-editor="root"] .four-editor-sig-param-active {
  font-weight: 700;
  text-decoration: underline;
  color: var(--four-editor-focus-border);
}
[data-four-editor="root"] [data-four-editor-widget="find"] {
  top: 4px;
  right: 18px;
  padding: 6px 8px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 310px;
  z-index: 25;
}
[data-four-editor="root"] .four-editor-find-row {
  display: flex;
  align-items: center;
  gap: 4px;
}
[data-four-editor="root"] .four-editor-widget-input {
  flex: 1 1 auto;
  min-width: 120px;
  background-color: var(--four-editor-bg);
  color: var(--four-editor-fg);
  border: 1px solid var(--four-editor-widget-border);
  border-radius: 2px;
  padding: 2px 6px;
  font-size: 12px;
  font-family: Consolas, monospace;
  outline: none;
}
[data-four-editor="root"] .four-editor-widget-input:focus {
  border-color: var(--four-editor-focus-border);
}
[data-four-editor="root"] .four-editor-widget-btn {
  background: transparent;
  color: var(--four-editor-fg);
  border: 1px solid transparent;
  border-radius: 2px;
  padding: 2px 6px;
  cursor: pointer;
  font-size: 11px;
}
[data-four-editor="root"] .four-editor-widget-btn:hover {
  border-color: var(--four-editor-widget-border);
}
[data-four-editor="root"] .four-editor-widget-btn[aria-pressed="true"] {
  background-color: var(--four-editor-suggest-selected-bg);
  border-color: var(--four-editor-focus-border);
}
[data-four-editor="root"] .four-editor-find-count {
  min-width: 58px;
  text-align: center;
  font-size: 11px;
  opacity: 0.85;
}
[data-four-editor="root"] .four-editor-widget-error {
  color: var(--four-editor-error);
  font-size: 11px;
}
[data-four-editor="root"] [data-four-editor-widget="command-palette"] {
  top: 8px;
  left: 50%;
  transform: translateX(-50%);
  width: min(460px, calc(100% - 24px));
  padding: 6px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  z-index: 30;
}
[data-four-editor="root"] .four-editor-palette-list {
  max-height: 240px;
  overflow-y: auto;
}
[data-four-editor="root"] .four-editor-palette-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 4px 8px;
  cursor: pointer;
  border-radius: 2px;
}
[data-four-editor="root"] .four-editor-palette-item[aria-selected="true"] {
  background-color: var(--four-editor-suggest-selected-bg);
}
[data-four-editor="root"] .four-editor-kbd {
  font-family: Consolas, monospace;
  font-size: 11px;
  opacity: 0.8;
  padding: 0 4px;
  border: 1px solid var(--four-editor-widget-border);
  border-radius: 2px;
}
[data-four-editor="root"] [data-four-editor-widget="peek"] {
  left: 0;
  right: 0;
  display: flex;
  flex-direction: column;
  border-radius: 0;
  border-left: 0;
  border-right: 0;
  border-top: 2px solid var(--four-editor-focus-border);
  border-bottom: 2px solid var(--four-editor-focus-border);
  z-index: 18;
}
[data-four-editor="root"] .four-editor-peek-header {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 3px 8px;
  border-bottom: 1px solid var(--four-editor-widget-border);
  font-weight: 600;
}
[data-four-editor="root"] .four-editor-peek-body {
  display: flex;
  flex: 1 1 auto;
  min-height: 0;
  overflow: hidden;
}
[data-four-editor="root"] .four-editor-peek-preview {
  flex: 2 1 0;
  overflow: auto;
  padding: 4px 8px;
  margin: 0;
  font-family: Consolas, monospace;
  font-size: 12px;
  background-color: var(--four-editor-bg);
}
[data-four-editor="root"] .four-editor-peek-preview-line {
  white-space: pre;
}
[data-four-editor="root"] .four-editor-peek-preview-line[data-active="true"] {
  background-color: var(--four-editor-find-match-highlight);
}
[data-four-editor="root"] .four-editor-peek-results {
  flex: 1 1 0;
  min-width: 150px;
  overflow-y: auto;
  border-left: 1px solid var(--four-editor-widget-border);
}
[data-four-editor="root"] .four-editor-peek-item {
  padding: 3px 8px;
  cursor: pointer;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
[data-four-editor="root"] .four-editor-peek-item[aria-selected="true"] {
  background-color: var(--four-editor-suggest-selected-bg);
}
[data-four-editor="root"] [data-four-editor-widget="context-menu"],
[data-four-editor="root"] [data-four-editor-widget="code-actions"] {
  min-width: 190px;
  padding: 4px 0;
  z-index: 35;
}
[data-four-editor="root"] .four-editor-menu-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  width: 100%;
  padding: 4px 10px;
  background: transparent;
  color: var(--four-editor-fg);
  border: 0;
  text-align: left;
  cursor: pointer;
  font-size: 12px;
}
[data-four-editor="root"] .four-editor-menu-item[data-active="true"],
[data-four-editor="root"] .four-editor-menu-item:hover {
  background-color: var(--four-editor-suggest-selected-bg);
}
[data-four-editor="root"] .four-editor-menu-sep {
  height: 1px;
  margin: 3px 0;
  background-color: var(--four-editor-widget-border);
}
[data-four-editor="root"] [data-four-editor-widget="rename"] {
  padding: 4px 6px;
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 180px;
  z-index: 28;
}
[data-four-editor="root"] .four-editor-md-p {
  margin: 0 0 4px 0;
}
[data-four-editor="root"] .four-editor-md-p:last-child {
  margin-bottom: 0;
}
[data-four-editor="root"] .four-editor-md-pre {
  margin: 4px 0;
  padding: 4px 6px;
  background-color: var(--four-editor-bg);
  border-radius: 3px;
  overflow-x: auto;
  font-family: Consolas, monospace;
}
[data-four-editor="root"] .four-editor-md-code {
  font-family: Consolas, monospace;
  padding: 0 3px;
  background-color: var(--four-editor-bg);
  border-radius: 2px;
}
`.trim();
