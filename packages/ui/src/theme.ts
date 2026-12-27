/**
 * Scoped stylesheet for the optional browser skin. Set --four-accent,
 * --four-surface, --four-ink and --four-border on the mounted root to
 * customize the palette. Each root follows the system color scheme.
 */
export const uiTheme = `
:where([data-four="root"]) {
  --four-accent: #086c65;
  --four-surface: #ffffff;
  --four-ink: #203039;
  --four-border: #c8d2d6;
  color-scheme: light;
}
@media (prefers-color-scheme: dark) {
  :where([data-four="root"]) {
    --four-accent: #65dac9;
    --four-surface: #1b252c;
    --four-ink: #e6edf1;
    --four-border: #42515a;
    color-scheme: dark;
  }
}
[data-four="root"] {
  --four-tint: color-mix(in srgb, var(--four-accent) 12%, var(--four-surface));
  --four-wash: color-mix(in srgb, var(--four-ink) 5%, var(--four-surface));
  --four-shadow: 0 2px 5px #07172012, 0 16px 48px #07172026;
  position: relative; color: var(--four-ink); background: var(--four-surface);
  font: 400 0.875rem/1.5 system-ui, sans-serif; accent-color: var(--four-accent);
  overflow-wrap: anywhere; text-align: start;
}
[data-four="root"], [data-four="root"] [data-four] {
  box-sizing: border-box; min-width: 0;
}
[data-four="root"][hidden], [data-four="root"] [data-four][hidden] { display: none !important; }
[data-four="root"], [data-four="root"] :is([data-four="panel"], [data-four="tabs"],
[data-four="pane"], [data-four="await"], [data-four="dialog"], [data-four="body"]) {
  display: flex; flex-direction: column; gap: 12px;
}
[data-four="root"] [data-four="label"] { white-space: pre-wrap; }
[data-four="root"] :is(button, [data-four="title"]) [data-four="label"] { pointer-events: none; }
[data-four="root"] :is([data-four="button"], [data-four="close"], [data-four="input"],
[data-four="toggle"]) {
  font: inherit; color: inherit; margin: 0; padding: 6px 12px; min-height: 36px;
  border: 1px solid var(--four-border); border-radius: 7px;
  background: var(--four-surface); cursor: pointer;
  transition: background-color 120ms, border-color 120ms;
}
[data-four="root"] [data-four="button"] {
  display: inline-flex; align-items: center; justify-content: center; gap: 8px;
  font-weight: 550; box-shadow: 0 1px 2px #0717200c;
}
[data-four="root"] [data-four="input"] {
  cursor: text; padding-inline: 10px; box-shadow: inset 0 1px 2px #0717200a;
}
[data-four="root"] [data-four="input"]:focus { border-color: var(--four-accent); }
[data-four="root"] [data-four]:focus-visible {
  outline: 2px solid var(--four-accent); outline-offset: 2px;
}
[data-four="root"] [data-four]:is(:disabled, [aria-disabled="true"]) {
  opacity: .5; cursor: not-allowed;
}
@media (hover: hover) {
  [data-four="root"] :is([data-four="button"], [data-four="close"]):hover:enabled {
    background: var(--four-wash); border-color: var(--four-accent);
  }
}
[data-four="root"] [data-four="group"] {
  display: flex; flex-wrap: wrap; align-items: center; gap: 6px;
}
[data-four="root"] [data-four="group"][role="tablist"] {
  flex-wrap: nowrap; overflow-x: auto; padding: 4px; border-radius: 10px;
  background: var(--four-wash); scrollbar-width: thin;
}
[data-four="root"] [data-four="button"][role="tab"] {
  flex: none; border-color: transparent; background: transparent; box-shadow: none;
}
[data-four="root"] [data-four="button"]:is([aria-selected="true"], [aria-checked="true"]) {
  background: var(--four-tint); border-color: var(--four-accent);
  color: var(--four-accent); font-weight: 650;
}
[data-four="root"] [data-four="button"][role="tab"][aria-selected="true"] {
  background: var(--four-surface); border-color: var(--four-border);
  box-shadow: 0 1px 3px #07172016, inset 0 -2px var(--four-accent);
}
[data-four="root"] [data-four="button"][role="radio"]::before {
  content: ""; box-sizing: content-box; flex: none; width: 8px; height: 8px; border-radius: 50%;
  border: 3px solid var(--four-surface); outline: 1px solid currentColor;
}
[data-four="root"] [data-four="button"][role="radio"][aria-checked="true"]::before { background: currentColor; }
[data-four="root"] [data-four="toggle"] {
  position: relative; display: inline-flex; align-items: center; gap: 10px;
  padding: 0; border: 0; background: transparent; text-align: start;
}
[data-four="root"] [data-four="toggle"]::before {
  content: ""; flex: none; width: 36px; height: 20px; border-radius: 20px;
  background: color-mix(in srgb, var(--four-ink) 55%, var(--four-surface));
}
[data-four="root"] [data-four="toggle"]::after {
  content: ""; position: absolute; inset-inline-start: 3px; top: calc(50% - 7px);
  width: 14px; height: 14px; border-radius: 50%; background: var(--four-surface);
  transition: inset-inline-start 140ms;
}
[data-four="root"] [data-four="toggle"][aria-checked="true"]::before { background: var(--four-accent); }
[data-four="root"] [data-four="toggle"][aria-checked="true"]::after { inset-inline-start: 19px; }
[data-four="root"] [data-four="banner"] {
  padding: 10px 14px; background: var(--four-tint); border-inline-start: 3px solid var(--four-accent);
}
[data-four="root"] [data-four="banner"][data-sticky="true"] { position: sticky; top: 0; z-index: 1; }
[data-four="root"] [data-four="messages"] {
  position: fixed; top: 16px; left: 50%; transform: translateX(-50%);
  display: flex; flex-direction: column; gap: 8px; z-index: 2;
  width: min(26rem, calc(100% - 32px)); pointer-events: none;
}
[data-four="root"] [data-four="messages"][data-placement="bottom"] { top: auto; bottom: 16px; }
[data-four="root"] :is([data-four="message"], [data-four="dialog"], [data-four="window"]) {
  border: 1px solid var(--four-border); border-radius: 12px;
  background: var(--four-surface); box-shadow: var(--four-shadow);
}
[data-four="root"] [data-four="message"] {
  display: flex; align-items: center; justify-content: space-between; gap: 12px;
  pointer-events: auto; padding: 10px 14px; border-inline-start: 3px solid var(--four-accent);
}
[data-four="root"] [data-four="tooltip"] {
  position: relative; display: inline-block; align-self: flex-start; padding: 5px 9px; max-width: min(100%, 32ch);
  color: var(--four-surface); background: var(--four-ink); border-radius: 6px; font-size: .875em;
}
[data-four="root"] [data-four="tooltip"]::before {
  content: ""; position: absolute; left: 14px; bottom: 100%; border: 5px solid transparent;
  border-bottom-color: var(--four-ink);
}
[data-four="root"] [data-four="modal"] {
  position: fixed; inset: 0; display: grid; place-items: center;
  grid-template-columns: minmax(0, 1fr);
  padding: clamp(12px, 4vw, 40px); overflow: auto; overscroll-behavior: contain;
}
[data-four="root"] [data-four="dialog"] {
  width: min(28rem, 100%); max-height: 100%; overflow: auto; padding: clamp(16px, 4vw, 28px);
}
[data-four="root"] [data-four="window"] {
  position: absolute; display: flex; flex-direction: column;
}
[data-four="root"] [data-four="title"] {
  display: flex; align-items: center; flex: 0 0 36px; height: 36px;
  padding-inline: 12px 40px; background: var(--four-wash); border-radius: 11px 11px 0 0;
  border-bottom: 1px solid var(--four-border); font-weight: 650;
  user-select: none; touch-action: none; cursor: grab; overflow: hidden;
}
[data-four="root"] [data-four="title"]:active { cursor: grabbing; }
[data-four="root"] [data-four="close"] {
  position: absolute; inset-inline-end: 5px; top: 4px; width: 28px;
  min-height: 28px; padding: 0; border-color: transparent; background: transparent;
}
[data-four="root"] [data-four="body"] {
  flex: 1; min-height: 0; overflow: auto; padding: 14px;
}
[data-four="root"] [data-four="grip"] { position: absolute; touch-action: none; }
@media (max-width: 30rem) {
  [data-four="root"] [data-four="body"] { padding: 10px; }
  [data-four="root"] :is([data-four="button"], [data-four="toggle"], [data-four="input"]) {
    min-height: 44px;
  }
}
@media (forced-colors: active) {
  [data-four="root"] [data-four="toggle"]::before { outline: 1px solid ButtonText; }
  [data-four="root"] [data-four="toggle"]::after,
  [data-four="root"] [data-four="button"][role="radio"][aria-checked="true"]::before {
    background: ButtonText; forced-color-adjust: none;
  }
  [data-four="root"] [data-four="button"][aria-selected="true"] { text-decoration: underline; }
}
@media (prefers-reduced-motion: reduce) {
  [data-four="root"] [data-four], [data-four="root"] [data-four]::after { transition: none; }
}
`;
