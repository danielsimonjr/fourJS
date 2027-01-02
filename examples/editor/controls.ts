const paths = {
  clips: "M3 4h18v16H3ZM3 12h18M10 4v8m5 0v8",
  split: "M12 2v4m0 4v4m0 4v4M8 6H3v12h5M16 6h5v12h-5",
  up: "m6 15 6-6 6 6",
  tracks: "M3 6h18M3 12h18M3 18h18M7 4v4m9 2v4m-6 2v4",
  play: "M6 3 21 12 6 21Z",
  pause: "M7 4v16M17 4v16",
  stop: "M5 5h14v14H5Z",
  key: "m12 2 10 10-10 10L2 12Z",
  light: "M9 18c0-4-4-4-4-9a7 7 0 1 1 14 0c0 5-4 5-4 9Zm0 4h6",
  camera: "M2 6h13v12H2Zm13 4 7-4v12l-7-4Z",
  folder: "M2 5h7l2 2h11v13H2Z",
  search: "M16 16l6 6M2 10a8 8 0 1 0 16 0 8 8 0 1 0-16 0",
  settings:
    "M3 6h7m4 0h7M3 18h3m4 0h11M3 12h12m4 0h2M10 4h4v4h-4ZM6 16h4v4H6ZM15 10h4v4h-4Z",
  close: "M5 5l14 14M19 5 5 19",
  palette:
    "M20 13a9 9 0 1 0-9 8h2c2 0-1-4 2-5h2q3 0 3-3ZM7 10h1m2-4h1m4 1h1m0 4h1",
  down: "m6 9 6 6 6-6",
  menu: "M3 5H21M3 12H21M3 19H21",
  undo: "M9 4 3 10 9 16M3 10h12a5 5 0 0 1 0 10h-3",
  redo: "m15 4 6 6-6 6m6-6H9a5 5 0 0 0 0 10h3",
  edit: "m16 3 5 5M4 15 16 3q1-1 2 0l3 3q1 1 0 2L9 20l-6 1Z",
  saved: "M6 19a5 5 0 0 1-1-9 7 7 0 0 1 14-1 5 5 0 0 1-1 10ZM8 13l3 3 5-6",
  download: "M12 2v13m-5-5 5 5 5-5M3 15v5a1 1 0 0 0 1 1h16a1 1 0 0 0 1-1v-5",
  cube: "M12 1 22 6.5V17.5L12 23 2 17.5V6.5Z M2 6.5 12 12 22 6.5M12 12V23",
  select: "m5 2 15 12h-7l4 6-3 2-4-7-5 5Z",
  translate:
    "M12 1v22M1 12h22M9 4l3-3 3 3M9 20l3 3 3-3M4 9l-3 3 3 3m16-6 3 3-3 3",
  rotate: "M21 10a9 9 0 1 0-1 7M21 4v6h-6",
  scale: "M3 9V3h6m6 0h6v6m0 6v6h-6M3 15v6h6",
  grid: "M3 3h18v18H3ZM9 3v18M15 3v18M3 9h18M3 15h18",
  focus: "M3 9V3h6m6 0h6v6m0 6v6h-6M3 15v6h6M9 12a3 3 0 1 0 6 0 3 3 0 0 0-6 0",
  layers: "m12 2 10 5-10 5L2 7ZM2 12l10 5 10-5M2 17l10 5 10-5",
  plus: "M12 4v16M4 12h16",
  eye: "M1 12Q12-4 23 12 12 28 1 12ZM9 12a3 3 0 1 0 6 0 3 3 0 0 0-6 0",
  hide: "M2 2l20 20M9 5q7-2 14 7l-3 4M5 7l-4 5q7 9 15 7M10 10a3 3 0 0 0 4 4",
  trash: "M3 6h18M5 6l1 15h12l1-15M9 6V3h6v3M10 10v7m4-7v7",
  copy: "M9 9h12v12H9ZM15 6V3H3v12h3",
  reset: "M3 10a9 9 0 1 1 1 7M3 4v6h6",
  mouse: "M4 10h16m-8 0V2M4 10a8 8 0 0 1 16 0v4a8 8 0 0 1-16 0Z",
  check: "m4 12 5 5 11-11",
};

/** Names of the SVG glyphs used by editor controls. */
export type Icon = keyof typeof paths;

/** Create a decorative SVG for a control that supplies its own label. */
export function icon(key: Icon, size = 18): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const el = document.createElementNS(ns, "svg");
  el.setAttribute("viewBox", "0 0 24 24");
  el.setAttribute("width", String(size));
  el.setAttribute("height", String(size));
  el.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", paths[key]);
  el.append(path);
  return el;
}

/** Build an element and optionally set its class and plain text content. */
export function ui<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls = "",
  text = "",
) {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text) el.textContent = text;
  return el;
}

/** Look up a required element in the editor page. */
export function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

/** Create a labelled button with a tooltip and an optional icon. */
export function action(
  label: string,
  fn: () => void,
  key?: Icon,
  text = false,
) {
  const el = ui("button");
  el.type = "button";
  el.title = label;
  el.setAttribute("aria-label", label);
  if (key) el.append(icon(key));
  if (!key || text) el.append(label);
  el.onclick = fn;
  return el;
}

/** Create a labelled input that commits its value on change. */
export function input(
  label: string,
  type: string,
  value: string,
  change: (value: string) => void,
) {
  const el = ui("input");
  el.setAttribute("aria-label", label);
  el.type = type;
  el.value = value;
  let committed = value;
  el.addEventListener("focus", () => {
    committed = el.value;
  });
  el.onchange = () => {
    change(el.value);
    committed = el.value;
  };
  el.onkeydown = (event) => {
    if (event.key === "Enter") el.blur();
    if (event.key === "Escape") {
      el.value = committed;
      el.blur();
    }
  };
  return el;
}

/** Pair a property label with its controls in an inspector row. */
export function row(label: string, ...children: HTMLElement[]) {
  const el = ui("div", "row");
  el.append(ui("span", "", label), ...children);
  return el;
}

/** A menu label, action, optional shortcut and disabled flag. Null separates groups. */
export type Entry = [string, () => void, string?, boolean?, boolean?] | null;
let closeMenu: (() => void) | undefined;
function showMenu(anchor: HTMLElement, entries: Entry[]) {
  closeMenu?.();
  const panel = ui("div", "menu");
  panel.dataset.menu =
    anchor.dataset.menu ?? anchor.ariaLabel ?? anchor.textContent ?? "";
  panel.setAttribute("role", "menu");
  const events = new AbortController();
  const close = () => {
    events.abort();
    panel.remove();
    anchor.setAttribute("aria-expanded", "false");
    closeMenu = undefined;
  };
  closeMenu = close;
  for (const entry of entries) {
    if (!entry) {
      panel.append(ui("hr"));
      continue;
    }
    const [label, run, shortcut, disabled, userLabel] = entry;
    const button = action(label, () => {
      close();
      anchor.focus();
      run();
    });
    button.setAttribute("role", "menuitem");
    if (userLabel) button.translate = false;
    if (shortcut) button.append(ui("kbd", "", shortcut));
    button.disabled = !!disabled;
    panel.append(button);
  }
  anchor.setAttribute("aria-expanded", "true");
  document.body.append(panel);
  const rect = anchor.getBoundingClientRect();
  panel.style.left =
    Math.max(6, Math.min(rect.left, innerWidth - panel.offsetWidth - 6)) + "px";
  panel.style.top =
    Math.min(rect.bottom + 5, innerHeight - panel.offsetHeight - 6) + "px";
  const buttons = Array.from(
    panel.querySelectorAll<HTMLButtonElement>("button:enabled"),
  );
  buttons[0]?.focus({ preventScroll: true });
  const options = { signal: events.signal };
  document.addEventListener(
    "pointerdown",
    (e) => {
      if (
        e.target instanceof Node &&
        !panel.contains(e.target) &&
        !anchor.contains(e.target)
      )
        close();
    },
    options,
  );
  window.addEventListener("resize", close, options);
  panel.addEventListener("keydown", (e) => {
    if (e.key === "Escape" || e.key === "Tab") {
      if (e.key === "Escape") e.preventDefault();
      close();
      anchor.focus();
      return;
    }
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (step) {
      e.preventDefault();
      buttons[
        (buttons.findIndex((b) => b === document.activeElement) +
          step +
          buttons.length) %
          buttons.length
      ]?.focus();
    }
  });
}

/** Create a menu button that reads the latest available actions each time it opens. */
export function dropdown(
  label: string,
  entries: () => Entry[],
  key?: Icon,
  showText = true,
  chevron = true,
) {
  const button = action(
    label,
    () => {
      if (button.getAttribute("aria-expanded") === "true") closeMenu?.();
      else showMenu(button, entries());
    },
    key,
    showText,
  );
  button.dataset.menu = label;
  button.setAttribute("aria-haspopup", "menu");
  button.setAttribute("aria-expanded", "false");
  if (chevron) button.append(icon("down", 14));
  return button;
}

let timer: number;

/** Announce a temporary status message, replacing any previous message. */
export function notify(message: string) {
  const toast = byId("toast");
  toast.textContent = message;
  toast.hidden = false;
  window.clearTimeout(timer);
  timer = window.setTimeout(() => {
    toast.hidden = true;
  }, 4200);
}
