import {
  buildPropagationPath,
  dispatchKeyEvent,
  dispatchPointerEvent,
  SceneKeyEvent,
  ScenePointerEvent,
  type ScenePointerEventType,
} from "@fourjs/input";
import { Button } from "./button.js";
import { Checkbox, Toggle } from "./checkable.js";
import { ScrollView, TextInput, Tooltip } from "./controls.js";
import { KeyframeDopeSheet } from "./dope-sheet.js";
import { DataTableWidget } from "./data-table.js";
import { ChoiceDialog, Modal } from "./dialogs.js";
import { Await, Banner, BoardMessage, MessageBoard } from "./feedback.js";
import { FlameGraphWidget } from "./flame-graph.js";
import { FloatingWindow } from "./floating-window.js";
import { NodeGraphWidget } from "./node-graph.js";
import { LogConsoleWidget } from "./log-console.js";
import { HotkeyCheatsheetWidget } from "./hotkey-cheatsheet.js";
import { Label } from "./label.js";
import { LayerMatrixWidget } from "./layer-matrix.js";
import { Panel } from "./panel.js";
import { RadioButton } from "./radio.js";
import { OptionGroup, Tabs } from "./selection.js";
import { Slider } from "./slider.js";
import { uiTheme } from "./theme.js";
import {
  TransformInspectorWidget,
  type TransformChannel,
} from "./transform-inspector.js";
import { ViewportHudWidget } from "./viewport-hud.js";
import { focusedWidget, singleDirtyUiChild, UIWidget } from "./widget.js";

/** Pass a host HTMLElement. The package does not require global DOM types. */
export interface BrowserHost {
  readonly ownerDocument: { createElement(tag: string): unknown };
}

/** Portable part of the mounted HTMLElement, including class and ARIA hooks. */
export interface BrowserElement {
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
}

/** Optional browser presentation settings. */
export interface BrowserOptions {
  /** Schedule display frames automatically when available. Default true. */
  auto?: boolean;
  /** Install the default theme. Set false to supply your own stylesheet. */
  styles?: boolean;
  /** Called once per created element, after its initial attributes are set. */
  decorate?: (widget: UIWidget, element: BrowserElement) => void;
}

/** A mounted browser view. The application retains ownership of its widgets. */
export interface BrowserView {
  /** Advance timers, reconcile the hierarchy and reflect current state. */
  update(seconds?: number): void;
  /** Return a mounted element, or null after removal. */
  element(widget: UIWidget): BrowserElement | null;
  /** Stop the clock, release event handlers and remove only this view. */
  dispose(): void;
}

interface DisplayClock {
  requestAnimationFrame(frame: (now: number) => void): number;
  cancelAnimationFrame(id: number): void;
}

interface HostEvent {
  target: unknown;
  pointerId: number;
  button: number;
  clientX: number;
  clientY: number;
  key: string;
  code: string;
  shiftKey: boolean;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  repeat: boolean;
  isComposing?: boolean;
  preventDefault(): void;
}

interface Surface extends BrowserElement {
  textContent: string;
  hidden: boolean;
  disabled: boolean;
  tabIndex: number;
  value: string;
  scrollTop: number;
  readonly scrollHeight?: number;
  style: Record<string, string>;
  children: ArrayLike<Surface>;
  ownerDocument: {
    defaultView?: DisplayClock | null;
    activeElement: unknown;
    createElement(tag: string): Surface;
  };
  focus(): void;
  remove(): void;
  appendChild(child: Surface): void;
  insertBefore(child: Surface, next: Surface | null): void;
  addEventListener(
    type: string,
    handle: (event: HostEvent) => void,
    options: { signal: AbortSignal },
  ): void;
  setPointerCapture(id: number): void;
}

// Widget class bitflags computed once per Binding (avoiding ~25 instanceof checks per widget per frame).
const F_PANEL = 1 << 0;
const F_BUTTON = 1 << 1;
const F_LABEL = 1 << 2;
const F_TEXT_INPUT = 1 << 3;
const F_SLIDER = 1 << 4;
const F_SCROLL_VIEW = 1 << 5;
const F_FLOATING_WINDOW = 1 << 6;
const F_MODAL = 1 << 7;
const F_BANNER = 1 << 8;
const F_MESSAGE_BOARD = 1 << 9;
const F_TOOLTIP = 1 << 10;
const F_BOARD_MESSAGE = 1 << 11;
const F_TOGGLE = 1 << 12;
const F_CHECKBOX = 1 << 13;
const F_RADIO = 1 << 14;
const F_TABS = 1 << 15;
const F_OPTION_GROUP = 1 << 16;
const F_AWAIT = 1 << 17;
const F_AUTHORING = 1 << 18;

const protoFlagsCache = new WeakMap<object, number>();

function classifyFlags(w: UIWidget): number {
  const proto = Object.getPrototypeOf(w) as object | null;
  if (proto !== null) {
    const cached = protoFlagsCache.get(proto);
    if (cached !== undefined) return cached;
  }
  let f = 0;
  if (w instanceof Panel) f |= F_PANEL;
  if (w instanceof Button) f |= F_BUTTON;
  if (w instanceof Label) f |= F_LABEL;
  if (w instanceof TextInput) f |= F_TEXT_INPUT;
  if (w instanceof Slider) f |= F_SLIDER;
  if (w instanceof ScrollView) f |= F_SCROLL_VIEW;
  if (w instanceof FloatingWindow) f |= F_FLOATING_WINDOW;
  if (w instanceof Modal) f |= F_MODAL;
  if (w instanceof Banner) f |= F_BANNER;
  if (w instanceof MessageBoard) f |= F_MESSAGE_BOARD;
  if (w instanceof Tooltip) f |= F_TOOLTIP;
  if (w instanceof BoardMessage) f |= F_BOARD_MESSAGE;
  if (w instanceof Toggle) f |= F_TOGGLE;
  if (w instanceof Checkbox) f |= F_CHECKBOX;
  if (w instanceof RadioButton) f |= F_RADIO;
  if (w instanceof Tabs) f |= F_TABS;
  if (w instanceof OptionGroup) f |= F_OPTION_GROUP;
  if (w instanceof Await) f |= F_AWAIT;
  if (
    w instanceof NodeGraphWidget ||
    w instanceof KeyframeDopeSheet ||
    w instanceof LogConsoleWidget
  )
    f |= F_AUTHORING;
  if (proto !== null) {
    protoFlagsCache.set(proto, f);
  }
  return f;
}

function partFromFlags(w: UIWidget, f: number): string {
  const p = w.parent;
  if (p instanceof FloatingWindow) {
    if (w === p.header) return "title";
    if (w === p.content) return "body";
    if (w === p.closeButton) return "close";
    return "grip";
  }
  if (p instanceof Modal && w === p.content) return "dialog";
  if (f & F_FLOATING_WINDOW) return "window";
  if (f & F_MODAL) return "modal";
  if (f & F_MESSAGE_BOARD) return "messages";
  if (f & F_BOARD_MESSAGE) return "message";
  if (f & F_BANNER) return "banner";
  if (f & F_TOOLTIP) return "tooltip";
  if (f & F_AWAIT) return "await";
  if (f & F_TABS) return "tabs";
  if (f & F_OPTION_GROUP) return "group";
  if (f & F_TOGGLE) return "toggle";
  if (f & F_BUTTON) return "button";
  if (f & F_LABEL) return "label";
  if (f & (F_TEXT_INPUT | F_SLIDER)) return "input";
  if (w.role === "tabpanel") return "pane";
  return "panel";
}

function defaultRoleFromFlags(f: number): string | undefined {
  if (f & F_TOGGLE) return "switch";
  if (f & F_CHECKBOX) return "checkbox";
  if (f & F_RADIO) return "radio";
  if (f & F_BUTTON) return "button";
  return undefined;
}

function syncAttr(
  el: Surface,
  prev: string | undefined,
  key: string,
  next: string | undefined,
): string | undefined {
  if (prev === next) return prev;
  if (next === undefined) {
    el.removeAttribute(key);
  } else {
    el.setAttribute(key, next);
  }
  return next;
}

function size(value: number): string {
  return String(value) + "px";
}

function positionGrip(el: Surface, binding: Binding, edge: string): void {
  if (binding.edge === edge) return;
  binding.edge = edge;
  const x = edge.includes("left") ? "w" : edge.includes("right") ? "e" : "";
  const y = edge.includes("top") ? "n" : edge.includes("bottom") ? "s" : "";
  Object.assign(el.style, {
    position: "absolute",
    left: x === "e" ? "auto" : x ? "-4px" : "6px",
    right: x === "w" ? "auto" : x ? "-4px" : "6px",
    top: y === "s" ? "auto" : y ? "-4px" : "6px",
    bottom: y === "n" ? "auto" : y ? "-4px" : "6px",
    width: x ? "10px" : "auto",
    height: y ? "10px" : "auto",
    cursor: y + x + "-resize",
    touchAction: "none",
  });
  el.setAttribute("data-edge", edge);
}

interface AuthoringBinding {
  readonly frame: Surface;
  readonly rows: Surface;
  control?: Surface;
  rowEvents?: AbortController;
  output?: { nodeId: string; portId: string };
  outputButton?: Surface;
}

function authoringElement(parent: Surface, tag: string, part: string): Surface {
  const el = parent.ownerDocument.createElement(tag);
  el.setAttribute("data-four", part);
  parent.appendChild(el);
  return el;
}

function authoringButton(
  parent: Surface,
  part: string,
  text: string,
  pressed: boolean,
  disabled: boolean,
  signal: AbortSignal,
  onClick: (event: HostEvent) => void,
): Surface {
  const el = authoringElement(parent, "button", part);
  el.setAttribute("type", "button");
  el.setAttribute("aria-pressed", String(pressed));
  el.textContent = text;
  el.disabled = disabled;
  Object.assign(el.style, {
    color: "inherit",
    font: "inherit",
    border: "1px solid var(--four-border, #a2adb4)",
    borderRadius: "4px",
    background: pressed
      ? "var(--four-tint, #c8ebe8)"
      : "var(--four-surface, Canvas)",
  });
  el.addEventListener(
    "click",
    (event) => {
      if (!el.disabled && !signal.aborted) onClick(event);
    },
    { signal },
  );
  return el;
}

function graphViewport(
  graph: NodeGraphWidget,
  view: AuthoringBinding,
  host: Surface,
  signal: AbortSignal,
): void {
  const viewport = graph.viewport;
  const scale = viewport.zoom;
  const header = 26 * scale;
  const portHeight = 23 * scale;
  const selected = new Set(graph.selectedNodeIds);
  const place = (
    el: Surface,
    x: number,
    y: number,
    width: number,
    height: number,
  ) => {
    const point = graph.graphToScreen(x, y);
    Object.assign(el.style, {
      position: "absolute",
      left: size(point.x),
      top: size(point.y),
      width: size(width * scale),
      height: size(height * scale),
    });
  };
  for (const group of graph.groups) {
    const el = authoringElement(view.rows, "div", "graph-group");
    place(el, group.x, group.y, group.width, group.height);
    el.textContent = group.title;
    Object.assign(el.style, {
      border: "1px dashed var(--four-border, #a2adb4)",
      background: "var(--four-wash, #80808016)",
      pointerEvents: "none",
    });
  }

  const nodes = new Map(graph.nodes.map((node) => [node.id, node]));
  for (const edge of graph.edges) {
    const from = nodes.get(edge.fromNodeId);
    const to = nodes.get(edge.toNodeId);
    if (!from || !to) continue;
    const a = graph.graphToScreen(from.x + from.width, from.y);
    const b = graph.graphToScreen(to.x, to.y);
    const portY = (y: number, collapsed: boolean, index: number) =>
      y + (collapsed ? header / 2 : header + (index + 0.5) * portHeight);
    const start = portY(
      a.y,
      from.collapsed,
      from.outputs.findIndex((port) => port.id === edge.fromPortId),
    );
    const end = portY(
      b.y,
      to.collapsed,
      to.inputs.findIndex((port) => port.id === edge.toPortId),
    );
    const el = authoringElement(view.rows, "div", "graph-edge");
    const dx = b.x - a.x;
    const dy = end - start;
    Object.assign(el.style, {
      position: "absolute",
      left: size(a.x),
      top: size(start),
      width: size(Math.hypot(dx, dy)),
      height: "2px",
      background: "var(--four-accent, #086c65)",
      transform: "rotate(" + Math.atan2(dy, dx) + "rad)",
      transformOrigin: "left center",
      pointerEvents: "none",
    });
  }

  view.outputButton = undefined;
  for (const node of graph.nodes) {
    const card = authoringElement(view.rows, "div", "graph-node");
    const rows = Math.max(node.inputs.length, node.outputs.length);
    place(
      card,
      node.x,
      node.y,
      node.width,
      node.collapsed ? 26 : Math.max(node.height, 26 + rows * 23),
    );
    Object.assign(card.style, {
      background: "var(--four-surface, Canvas)",
      border: "1px solid var(--four-border, #a2adb4)",
      borderRadius: "5px",
      overflow: "hidden",
      fontSize: size(13 * scale),
    });
    let moved = false;
    const title = authoringButton(
      card,
      "graph-node-title",
      node.title,
      selected.has(node.id),
      host.disabled,
      signal,
      (event) => {
        if (moved) return;
        graph.selectNode(
          node.id,
          event.shiftKey || event.ctrlKey || event.metaKey,
        );
        host.focus();
      },
    );
    Object.assign(title.style, {
      width: "100%",
      height: size(header),
      cursor: "move",
      touchAction: "none",
    });
    let drag: { x: number; y: number; id: number } | undefined;
    title.addEventListener(
      "pointerdown",
      (event) => {
        if (title.disabled || event.button !== 0) return;
        moved = false;
        drag = { x: event.clientX, y: event.clientY, id: event.pointerId };
        title.setPointerCapture(event.pointerId);
      },
      { signal },
    );
    title.addEventListener(
      "pointermove",
      (event) => {
        if (!drag || drag.id !== event.pointerId) return;
        const dx = event.clientX - drag.x;
        const dy = event.clientY - drag.y;
        if (!moved && Math.hypot(dx, dy) < 3) return;
        moved = true;
        const origin = graph.graphToScreen(node.x, node.y);
        card.style.left = size(origin.x + dx);
        card.style.top = size(origin.y + dy);
      },
      { signal },
    );
    title.addEventListener(
      "pointerup",
      (event) => {
        if (!drag || drag.id !== event.pointerId) return;
        if (moved && !title.disabled) {
          graph.moveNode(
            node.id,
            node.x + (event.clientX - drag.x) / scale,
            node.y + (event.clientY - drag.y) / scale,
          );
          host.focus();
        }
        drag = undefined;
      },
      { signal },
    );
    title.addEventListener(
      "pointercancel",
      () => {
        if (drag)
          place(
            card,
            node.x,
            node.y,
            node.width,
            node.collapsed ? 26 : Math.max(node.height, 26 + rows * 23),
          );
        drag = undefined;
        // No click follows a cancel; the next one (keyboard) must count.
        moved = false;
      },
      { signal },
    );
    if (node.collapsed) continue;
    const ports = authoringElement(card, "div", "graph-ports");
    Object.assign(ports.style, {
      display: "grid",
      gridTemplateColumns: "1fr 1fr",
    });
    const inputs = authoringElement(ports, "div", "graph-inputs");
    const outputs = authoringElement(ports, "div", "graph-outputs");
    for (const port of node.inputs) {
      const button = authoringButton(
        inputs,
        "graph-input",
        port.label,
        false,
        host.disabled || port.direction !== "input",
        signal,
        () => {
          const from = view.output;
          if (!from) return;
          if (graph.connect(from.nodeId, from.portId, node.id, port.id)) {
            view.output = undefined;
            view.outputButton = undefined;
            host.focus();
          }
        },
      );
      Object.assign(button.style, {
        display: "block",
        width: "100%",
        height: size(portHeight),
      });
    }
    for (const port of node.outputs) {
      const pending =
        view.output?.nodeId === node.id && view.output.portId === port.id;
      const button = authoringButton(
        outputs,
        "graph-output",
        port.label,
        pending,
        host.disabled || port.direction !== "output",
        signal,
        () => {
          view.outputButton?.setAttribute("aria-pressed", "false");
          if (view.outputButton)
            view.outputButton.style.background = "var(--four-surface, Canvas)";
          view.output = { nodeId: node.id, portId: port.id };
          view.outputButton = button;
          button.setAttribute("aria-pressed", "true");
          button.style.background = "var(--four-tint, #c8ebe8)";
        },
      );
      if (pending) view.outputButton = button;
      Object.assign(button.style, {
        display: "block",
        width: "100%",
        height: size(portHeight),
      });
    }
  }
}

function dopeTrackRows(
  sheet: KeyframeDopeSheet,
  rows: Surface,
  host: Surface,
  signal: AbortSignal,
): void {
  const selected = new Map<string, Set<string>>();
  for (const { trackId, keyframeId } of sheet.selectedKeyframes) {
    let keys = selected.get(trackId);
    if (!keys) selected.set(trackId, (keys = new Set()));
    keys.add(keyframeId);
  }
  const seenGroups = new Set<string>();
  rows.setAttribute("role", "rowgroup");
  for (const track of sheet.tracks) {
    if (track.group !== null) {
      const group = track.group;
      if (!seenGroups.has(group)) {
        seenGroups.add(group);
        const expanded = !sheet.isGroupCollapsed(group);
        const button = authoringButton(
          rows,
          "dope-group",
          group,
          expanded,
          host.disabled,
          signal,
          () => {
            sheet.toggleGroupCollapsed(group);
            host.focus();
          },
        );
        button.setAttribute("aria-expanded", String(expanded));
      }
      if (sheet.isGroupCollapsed(group)) continue;
    }
    const row = authoringElement(rows, "div", "dope-track");
    row.setAttribute("role", "row");
    Object.assign(row.style, {
      display: "grid",
      gridTemplateColumns: "minmax(140px, 1fr) 2fr",
      borderBottom: "1px solid var(--four-border, #a2adb4)",
    });
    const controls = authoringElement(row, "div", "dope-track-controls");
    controls.setAttribute("role", "gridcell");
    const name = authoringElement(controls, "span", "dope-track-name");
    name.textContent = track.name + " ";
    authoringButton(
      controls,
      "dope-mute",
      "Mute",
      track.muted,
      host.disabled,
      signal,
      () => {
        sheet.setTrackMuted(track.id, !track.muted);
        host.focus();
      },
    );
    authoringButton(
      controls,
      "dope-solo",
      "Solo",
      track.solo,
      host.disabled,
      signal,
      () => {
        sheet.setTrackSolo(track.id, !track.solo);
        host.focus();
      },
    );
    authoringButton(
      controls,
      "dope-lock",
      "Lock",
      track.locked,
      host.disabled,
      signal,
      () => {
        sheet.setTrackLocked(track.id, !track.locked);
        host.focus();
      },
    );
    const timeline = authoringElement(row, "div", "dope-timeline");
    timeline.setAttribute("role", "gridcell");
    Object.assign(timeline.style, {
      position: "relative",
      minHeight: "25px",
      margin: "0 12px",
    });
    for (const key of track.keyframes) {
      if (key.time > sheet.duration) break;
      const button = authoringButton(
        timeline,
        "dope-keyframe",
        "◆",
        selected.get(track.id)?.has(key.id) ?? false,
        host.disabled,
        signal,
        (event) => {
          sheet.selectKeyframe(
            track.id,
            key.id,
            event.shiftKey || event.ctrlKey || event.metaKey,
          );
          host.focus();
        },
      );
      button.setAttribute(
        "aria-label",
        track.name + " at " + key.time + " seconds",
      );
      Object.assign(button.style, {
        position: "absolute",
        left: (100 * key.time) / sheet.duration + "%",
        transform: "translateX(-50%)",
        top: "2px",
        padding: "0 2px",
      });
    }
  }
}

function paintAuthoring(
  widget: NodeGraphWidget | KeyframeDopeSheet | LogConsoleWidget,
  binding: Binding,
): void {
  const host = binding.el;
  let view = binding.authoring;
  if (!view) {
    const frame = authoringElement(host, "div", "authoring");
    Object.assign(frame.style, {
      display: "flex",
      flexDirection: "column",
      overflow: "hidden",
    });
    const rows = authoringElement(frame, "div", "authoring-rows");
    Object.assign(rows.style, {
      position: "relative",
      flex: "1",
      overflow: "auto",
    });
    view = { frame, rows };
    binding.authoring = view;
    if (!(widget instanceof NodeGraphWidget)) {
      const isSheet = widget instanceof KeyframeDopeSheet;
      const input = authoringElement(
        frame,
        "input",
        isSheet ? "dope-playhead" : "log-command",
      );
      input.setAttribute("type", isSheet ? "range" : "text");
      input.setAttribute(
        "aria-label",
        isSheet ? "Playhead time (seconds)" : "Console command",
      );
      Object.assign(input.style, { font: "inherit", margin: "4px" });
      view.control = input;
      const opts = { signal: binding.controller.signal };
      if (isSheet) {
        frame.insertBefore(input, rows);
        input.setAttribute("min", "0");
        input.setAttribute("step", "any");
        input.addEventListener(
          "input",
          () => {
            if (!input.disabled && !widget.disposed)
              widget.setCurrentTime(widget.snapTime(Number(input.value)));
          },
          opts,
        );
      } else {
        input.addEventListener(
          "keydown",
          (event) => {
            if (input.disabled || event.isComposing || widget.disposed) return;
            if (event.key === "Enter") {
              if (widget.submitCommand(input.value)) input.value = "";
            } else if (event.key === "ArrowUp") {
              input.value = widget.previousCommand();
            } else if (event.key === "ArrowDown") {
              input.value = widget.nextCommand();
            } else {
              return;
            }
            event.preventDefault();
          },
          opts,
        );
      }
    }
  }

  const { frame, rows, control } = view;
  frame.style.width = size(widget.measuredWidth);
  frame.style.maxWidth = "100%";
  frame.style.height = size(widget.measuredHeight);
  if (control) control.disabled = host.disabled;
  view.rowEvents?.abort();
  const rowEvents = new AbortController();
  view.rowEvents = rowEvents;
  const signal = rowEvents.signal;
  const scrollTop = rows.scrollTop;
  rows.textContent = "";

  if (widget instanceof NodeGraphWidget) {
    rows.style.overflow = "hidden";
    graphViewport(widget, view, host, signal);
  } else if (widget instanceof KeyframeDopeSheet) {
    control?.setAttribute("max", String(widget.duration));
    if (control) control.value = String(widget.currentTime);
    dopeTrackRows(widget, rows, host, signal);
  } else {
    for (const entry of widget.filteredEntries()) {
      const label =
        "[" +
        entry.level.toUpperCase() +
        "] [" +
        entry.channel +
        "] " +
        entry.message +
        (entry.count > 1 ? " (×" + entry.count + ")" : "") +
        (entry.details ? " | " + entry.details : "");
      const row = authoringButton(
        rows,
        "log-entry",
        label,
        entry.id === widget.selectedEntryId,
        host.disabled,
        signal,
        () => {
          widget.selectEntry(entry.id);
          host.focus();
        },
      );
      Object.assign(row.style, {
        display: "block",
        width: "100%",
        textAlign: "start",
        whiteSpace: "pre-wrap",
      });
    }
  }
  rows.scrollTop =
    widget instanceof LogConsoleWidget && widget.pinnedToBottom
      ? (rows.scrollHeight ?? scrollTop)
      : scrollTop;
}

function paint(w: UIWidget, binding: Binding): void {
  const el = binding.el;
  const f = binding.flags;
  const parent = w.parent;
  const rawRole = w.role;
  if (binding.parent !== parent || binding.rawRole !== rawRole) {
    binding.parent = parent;
    binding.rawRole = rawRole;
    binding.parentIsOptionGroup = parent instanceof OptionGroup;
    binding.parentIsFloatingWindow = parent instanceof FloatingWindow;
    binding.kind = partFromFlags(w, f);
  }
  const kind = binding.kind;
  const role = rawRole ?? binding.defaultRole;
  const style = el.style;

  binding.aFour = syncAttr(el, binding.aFour, "data-four", kind);
  binding.aRole = syncAttr(el, binding.aRole, "role", role);
  binding.aLabel = syncAttr(el, binding.aLabel, "aria-label", w.label);
  binding.aDesc = syncAttr(
    el,
    binding.aDesc,
    "aria-description",
    w.accessibility?.description,
  );
  const disabled =
    w.disabled ||
    (binding.parentIsOptionGroup && (parent as OptionGroup).disabled);
  binding.aDisabled = syncAttr(
    el,
    binding.aDisabled,
    "aria-disabled",
    disabled ? "true" : undefined,
  );
  const hidden = !w.visible || !w.enabled;
  if (el.hidden !== hidden) el.hidden = hidden;
  if (el.disabled !== disabled) el.disabled = disabled;
  const tabIndex = w.focusable ? (w.accessibility?.tabIndex ?? 0) : -1;
  if (el.tabIndex !== tabIndex) el.tabIndex = tabIndex;
  const checked = w.checked;
  if (checked !== null) {
    const select = role === "tab" || role === "option";
    const key = select ? "aria-selected" : "aria-checked";
    const val = checked ? "true" : "false";
    if (binding.aCheckedKey !== key || binding.aCheckedVal !== val) {
      binding.aCheckedKey = key;
      binding.aCheckedVal = val;
      el.setAttribute(key, val);
    }
  }
  if (f & F_TEXT_INPUT) {
    const text = (w as TextInput).text;
    if (el.value !== text) el.value = text;
  } else if (f & F_SLIDER) {
    const slider = w as Slider;
    if (binding.sliderMin !== slider.min) {
      binding.sliderMin = slider.min;
      el.setAttribute("min", String(slider.min));
    }
    if (binding.sliderMax !== slider.max) {
      binding.sliderMax = slider.max;
      el.setAttribute("max", String(slider.max));
    }
    if (binding.sliderStep !== slider.step) {
      binding.sliderStep = slider.step;
      el.setAttribute("step", slider.step ? String(slider.step) : "any");
    }
    if (
      binding.sliderVal !== slider.value ||
      el.value !== binding.sliderValStr
    ) {
      binding.sliderVal = slider.value;
      const valStr = String(slider.value);
      binding.sliderValStr = valStr;
      if (el.value !== valStr) el.value = valStr;
    }
  } else if (f & F_AUTHORING) {
    paintAuthoring(
      w as NodeGraphWidget | KeyframeDopeSheet | LogConsoleWidget,
      binding,
    );
  } else if (binding.paintControls) {
    binding.paintControls();
  } else if (w.children.length === 0) {
    let text = "";
    if (f & (F_LABEL | F_TOOLTIP)) text = (w as Label | Tooltip).text;
    else if (kind === "close" && binding.parentIsFloatingWindow) {
      const cross = (parent as FloatingWindow).closeCross;
      text = typeof cross === "string" ? cross : "";
    } else if (f & F_BUTTON || kind === "title") text = w.label ?? "";
    if (binding.text !== text) {
      binding.text = text;
      if (el.textContent !== text) el.textContent = text;
    }
  }
  if (f & F_PANEL && (w as Panel).layoutType !== "absolute") {
    const panel = w as Panel;
    if (binding.flexDir !== panel.direction) {
      binding.flexDir = panel.direction;
      style.flexDirection = panel.direction;
    }
    if (binding.gap !== panel.gap) {
      binding.gap = panel.gap;
      style.gap = panel.gap ? size(panel.gap) : "";
    }
  }
  if (f & F_BANNER) {
    const sticky = (w as Banner).sticky ? "true" : "false";
    binding.aExtra = syncAttr(el, binding.aExtra, "data-sticky", sticky);
  }
  if (f & F_MESSAGE_BOARD) {
    const place = (w as MessageBoard).anchor.y ? "bottom" : "top";
    binding.aExtra = syncAttr(el, binding.aExtra, "data-placement", place);
  }
  if (f & (F_TOOLTIP | F_BOARD_MESSAGE)) {
    if (binding.opacity !== w.opacity) {
      binding.opacity = w.opacity;
      style.opacity = String(w.opacity);
    }
  }
  if (f & F_MODAL) {
    const modal = w as Modal;
    binding.aExtra = syncAttr(el, binding.aExtra, "aria-modal", "true");
    if (binding.bgColor !== modal.backgroundColor) {
      binding.bgColor = modal.backgroundColor;
      style.backgroundColor = modal.backgroundColor;
    }
    const filter = modal.blurBackground ? "blur(6px)" : "";
    if (binding.backdrop !== filter) {
      binding.backdrop = filter;
      style.backdropFilter = filter;
    }
    const z = Math.round(modal.position.z * 100);
    if (binding.zIndex !== z) {
      binding.zIndex = z;
      style.zIndex = String(z);
    }
  }
  const dialog = parent?.parent;
  if (dialog !== null && dialog !== undefined) {
    if (dialog instanceof ChoiceDialog && w === dialog.optionsContainer) {
      if (!binding.dialogOptions) {
        binding.dialogOptions = true;
        style.maxHeight = "50vh";
        style.overflowY = "auto";
      }
    } else if (dialog.parent instanceof ChoiceDialog && role === "option") {
      const color = dialog.parent.selectedColor;
      const bg = checked && color !== "#f5f5f5" ? color : "";
      if (binding.bgColor !== bg) {
        binding.bgColor = bg;
        style.backgroundColor = bg;
      }
    }
  }
  if (f & F_SCROLL_VIEW) {
    const scroll = w as ScrollView;
    if (!binding.scrollStyled) {
      binding.scrollStyled = true;
      style.overflow = "auto";
    }
    if (scroll.scrollExtent && scroll.scrollTop !== el.scrollTop) {
      el.scrollTop = scroll.scrollTop;
    }
    if (scroll.height !== null && binding.height !== scroll.height) {
      binding.height = scroll.height;
      style.height = size(scroll.height);
    }
  }
  if (f & F_FLOATING_WINDOW) {
    const win = w as FloatingWindow;
    if (binding.left !== win.x) {
      binding.left = win.x;
      style.left = size(win.x);
    }
    if (binding.top !== win.y) {
      binding.top = win.y;
      style.top = size(win.y);
    }
    if (binding.width !== win.measuredWidth) {
      binding.width = win.measuredWidth;
      style.width = size(win.measuredWidth);
    }
    if (binding.height !== win.measuredHeight) {
      binding.height = win.measuredHeight;
      style.height = size(win.measuredHeight);
    }
    if (binding.zIndex !== win.zIndex) {
      binding.zIndex = win.zIndex;
      style.zIndex = String(win.zIndex);
    }
  }
  if (binding.parentIsFloatingWindow && kind === "title") {
    const win = parent as FloatingWindow;
    if (
      win.headerColor !== "lightgray" &&
      binding.bgColor !== win.headerColor
    ) {
      binding.bgColor = win.headerColor;
      style.backgroundColor = win.headerColor;
    }
    const cursor = win.disableMove ? "default" : "move";
    if (binding.cursor !== cursor) {
      binding.cursor = cursor;
      style.cursor = cursor;
      style.touchAction = win.disableMove ? "auto" : "none";
    }
  }
  if (kind === "grip") positionGrip(el, binding, w.name);
}

const POINTER_EVENT_TYPES: readonly ScenePointerEventType[] = [
  "pointerenter",
  "pointerleave",
  "pointerdown",
  "pointermove",
  "pointerup",
  "pointercancel",
  "click",
];

function connect(
  w: UIWidget,
  el: Surface,
  signal: AbortSignal,
  flags: number,
): void {
  const opts = { signal };
  el.addEventListener(
    "focus",
    (e) => {
      if (e.target === el && !signal.aborted && !w.disposed) {
        if (w.visible && w.enabled) w.focus();
      }
    },
    opts,
  );
  el.addEventListener(
    "blur",
    (e) => {
      if (e.target === el && !signal.aborted && !w.disposed) w.blur();
    },
    opts,
  );
  if (flags & F_TEXT_INPUT) {
    const input = w as TextInput;
    el.addEventListener(
      "input",
      (e) => {
        if (e.target === el && !signal.aborted && !w.disposed) {
          input.select(0, input.text.length);
          input.insert(el.value);
        }
      },
      opts,
    );
  }
  if (flags & F_SLIDER) {
    const slider = w as Slider;
    el.addEventListener(
      "input",
      (e) => {
        if (e.target === el && !signal.aborted && !w.disposed) {
          slider.value = Number(el.value);
        }
      },
      opts,
    );
  }
  if (flags & F_SCROLL_VIEW) {
    const scroll = w as ScrollView;
    el.addEventListener(
      "scroll",
      (e) => {
        if (e.target === el && !signal.aborted && !w.disposed) {
          scroll.scrollBy(el.scrollTop - scroll.scrollTop);
        }
      },
      opts,
    );
  }
  el.addEventListener(
    "keydown",
    (e) => {
      if (e.target !== el || signal.aborted || w.disposed || e.isComposing) {
        return;
      }
      // A held activation key must not synthesize extra native clicks.
      if (
        flags & F_BUTTON &&
        e.repeat &&
        (e.key === "Enter" || e.key === " ")
      ) {
        e.preventDefault();
        return;
      }
      // The native editor handles composition, selection and clipboard edits.
      if (
        flags & F_TEXT_INPUT &&
        e.key !== "Enter" &&
        e.key !== "Escape" &&
        e.key !== "Tab" &&
        e.key !== "ArrowUp" &&
        e.key !== "ArrowDown"
      ) {
        return;
      }
      const key = new SceneKeyEvent({
        type: "keydown",
        target: w,
        key: e.key,
        code: e.code,
        repeat: e.repeat,
        modifiers: {
          alt: e.altKey,
          ctrl: e.ctrlKey,
          meta: e.metaKey,
          shift: e.shiftKey,
        },
      });
      dispatchKeyEvent(key, buildPropagationPath(w));
      if (key.defaultPrevented) e.preventDefault();
    },
    opts,
  );
  const isModal = (flags & F_MODAL) !== 0;
  for (let i = 0; i < POINTER_EVENT_TYPES.length; i += 1) {
    const type = POINTER_EVENT_TYPES[i];
    el.addEventListener(
      type,
      (e) => {
        if (e.target !== el || signal.aborted || w.disposed) return;
        if (type === "pointerdown" && isModal) e.preventDefault();
        let frame: FloatingWindow | null = null;
        for (let node = w.parent; node; node = node.parent) {
          if (node instanceof FloatingWindow) {
            frame = node;
            break;
          }
        }
        const parent = frame?.parent;
        const area = parent instanceof UIWidget ? parent : frame;
        const pointer = new ScenePointerEvent({
          type,
          target: w,
          pointerId: e.pointerId,
          button: e.button,
          ndcX: (2 * e.clientX) / (area?.measuredWidth || 1) - 1,
          ndcY: 1 - (2 * e.clientY) / (area?.measuredHeight || 1),
        });
        dispatchPointerEvent(pointer, buildPropagationPath(w));
        if (type === "pointerdown" && frame?.gesture) {
          el.setPointerCapture(e.pointerId);
        }
      },
      opts,
    );
  }
}

function workbenchElement(
  parent: Surface,
  tag: string,
  label?: string,
  text?: string,
): Surface {
  const element = parent.ownerDocument.createElement(tag);
  if (label) element.setAttribute("aria-label", label);
  if (text) element.textContent = text;
  parent.appendChild(element);
  return element;
}

function mountWorkbenchControls(
  w: UIWidget,
  el: Surface,
  signal: AbortSignal,
): (() => void) | undefined {
  if (!(
    w instanceof TransformInspectorWidget ||
    w instanceof LayerMatrixWidget ||
    w instanceof ViewportHudWidget
  ))
    return;
  const refresh: Array<() => void> = [];
  const enabled = () => w.interactive && !w.disposed && w.enabled && w.visible;
  function button(
    parent: Surface,
    label: string,
    text: string,
    activate: () => void,
    pressed?: () => boolean,
    locked = false,
  ): Surface {
    const control = workbenchElement(parent, "button", label, text);
    control.setAttribute("type", "button");
    control.setAttribute("title", label);
    control.addEventListener(
      "click",
      () => {
        if (enabled() && !locked) activate();
      },
      { signal },
    );
    refresh.push(() => {
      control.disabled = !enabled() || locked;
      if (pressed) control.setAttribute("aria-pressed", String(pressed()));
    });
    return control;
  }

  function select<T extends string>(
    parent: Surface,
    label: string,
    values: readonly T[],
    read: () => T,
    write: (value: T) => void,
  ): void {
    const control = workbenchElement(parent, "select", label);
    control.setAttribute("title", label);
    for (const value of values) {
      const option = workbenchElement(control, "option", undefined, value);
      option.setAttribute("value", value);
    }
    control.addEventListener(
      "change",
      () => {
        const value = values.find((item) => item === control.value);
        if (value && enabled()) write(value);
      },
      { signal },
    );
    refresh.push(() => {
      if (control.value !== read()) control.value = read();
      control.disabled = !enabled();
    });
  }

  function numeric(
    parent: Surface,
    label: string,
    read: () => number,
    write: (value: number) => void,
  ): Surface {
    const field = workbenchElement(
      parent,
      "label",
      undefined,
      label.split(" ").at(-1),
    );
    const control = workbenchElement(field, "input", label);
    control.setAttribute("type", "number");
    control.setAttribute("step", "any");
    control.addEventListener(
      "change",
      () => {
        const value = Number(control.value);
        if (control.value !== "" && Number.isFinite(value) && enabled()) {
          try {
            write(value);
          } catch (error) {
            if (!(error instanceof RangeError)) throw error;
          }
        }
        control.value = String(read());
      },
      { signal },
    );
    refresh.push(() => {
      const value = String(read());
      if (control.value !== value) control.value = value;
      control.disabled = !enabled();
    });
    return control;
  }

  if (w instanceof TransformInspectorWidget) {
    const body = workbenchElement(el, "div", "Transform controls");
    body.setAttribute("data-four", "transform-fields");
    const settings = workbenchElement(body, "div");
    select(
      settings,
      "Coordinate space",
      ["local", "world"],
      () => w.space,
      (mode) => w.setSpace(mode),
    );
    select(
      settings,
      "Rotation representation",
      ["euler", "quaternion"],
      () => w.rotationMode,
      (mode) => w.setRotationMode(mode),
    );
    select(
      settings,
      "Angle unit",
      ["degrees", "radians"],
      () => w.rotationUnit,
      (unit) => w.setRotationUnit(unit),
    );
    button(
      settings,
      "Uniform scale",
      "Uniform scale",
      () => w.setUniformScale(!w.uniformScale),
      () => w.uniformScale,
    );
    const groups: ReadonlyArray<
      readonly [TransformChannel, string, () => readonly number[]]
    > = [
      ["position", "Position", () => w.inspectedPosition],
      ["rotation", "Rotation", () => w.inspectedRotationEuler],
      ["scale", "Scale", () => w.inspectedScale],
    ];
    for (const [channel, label, values] of groups) {
      const row = workbenchElement(body, "fieldset");
      workbenchElement(row, "legend", undefined, label);
      for (const [index, axis] of (["x", "y", "z"] as const).entries()) {
        numeric(
          row,
          `${label} ${axis.toUpperCase()}`,
          () => values()[index],
          (value) => w.setAxis(channel, axis, value),
        );
      }
      if (channel === "rotation")
        refresh.push(() => {
          row.hidden = w.rotationMode !== "euler";
        });
    }
    const quaternion = workbenchElement(body, "fieldset");
    workbenchElement(quaternion, "legend", undefined, "Quaternion");
    for (const [index, axis] of ["X", "Y", "Z", "W"].entries()) {
      numeric(
        quaternion,
        `Quaternion ${axis}`,
        () => w.inspectedQuaternion[index],
        (value) => {
          const values = [...w.inspectedQuaternion] as [
            number,
            number,
            number,
            number,
          ];
          values[index] = value;
          w.setRotationQuaternion(...values);
        },
      );
    }
    refresh.push(() => {
      quaternion.hidden = w.rotationMode !== "quaternion";
    });
  } else if (w instanceof LayerMatrixWidget) {
    const body = workbenchElement(el, "div", "Layer and collision controls");
    body.setAttribute("data-four", "layer-matrix");
    body.style.overflow = "auto";
    const mask = workbenchElement(body, "div", "Visible layers");
    for (const layer of w.layerDefinitions) {
      button(
        mask,
        `Toggle ${layer.name} layer`,
        layer.name,
        () => w.toggleLayer(layer.index),
        () => w.isLayerEnabled(layer.index),
        layer.locked,
      );
    }
    const table = workbenchElement(body, "table", "Collision matrix");
    const header = workbenchElement(workbenchElement(table, "thead"), "tr");
    workbenchElement(header, "td");
    for (const layer of w.layerDefinitions)
      workbenchElement(header, "th", undefined, layer.name).setAttribute(
        "scope",
        "col",
      );
    const tbody = workbenchElement(table, "tbody");
    const cells: Surface[][] = [];
    for (const [row, a] of w.layerDefinitions.entries()) {
      const tr = workbenchElement(tbody, "tr");
      workbenchElement(tr, "th", undefined, a.name).setAttribute(
        "scope",
        "row",
      );
      const rowCells: Surface[] = [];
      cells.push(rowCells);
      for (const [col, b] of w.layerDefinitions.entries()) {
        const cell = button(
          workbenchElement(tr, "td"),
          `${a.name} × ${b.name}`,
          "",
          () => {
            w.setFocusedCell(row, col);
            w.toggleCollision(a.index, b.index);
          },
          () => w.canCollide(a.index, b.index),
        );
        rowCells.push(cell);
        cell.addEventListener("focus", () => w.setFocusedCell(row, col), {
          signal,
        });
        cell.addEventListener(
          "keydown",
          (event) => {
            if (!enabled() || !event.key.startsWith("Arrow")) return;
            const key = new SceneKeyEvent({
              type: "keydown",
              target: w,
              key: event.key,
              code: event.code,
              repeat: event.repeat,
              modifiers: {
                alt: event.altKey,
                ctrl: event.ctrlKey,
                meta: event.metaKey,
                shift: event.shiftKey,
              },
            });
            dispatchKeyEvent(key, buildPropagationPath(w));
            if (key.defaultPrevented) {
              event.preventDefault();
              const next = w.focusedCell;
              cells[next.row]?.[next.col]?.focus();
            }
          },
          { signal },
        );
        refresh.push(() => {
          const focused =
            w.focusedCell.row === row && w.focusedCell.col === col;
          cell.tabIndex = focused ? 0 : -1;
          cell.setAttribute("aria-current", String(focused));
          cell.textContent = w.canCollide(a.index, b.index) ? "✓" : "—";
        });
      }
    }
  } else {
    const containers = {
      "gizmo-bar": workbenchElement(el, "div", "Viewport tools"),
      "camera-cube": workbenchElement(el, "div", "Camera views"),
      "stats-panel": workbenchElement(el, "div", "Viewport statistics"),
    };
    el.style.position = "relative";
    for (const [id, region] of Object.entries(containers)) {
      region.setAttribute("data-four", id);
      region.style.position = "absolute";
    }
    const tools = containers["gizmo-bar"];
    select(
      tools,
      "Transform tool",
      ["select", "translate", "rotate", "scale"],
      () => w.gizmoMode,
      (mode) => w.setGizmoMode(mode),
    );
    select(
      tools,
      "Shading",
      ["shaded", "wireframe", "normals", "uv", "clay", "path-traced"],
      () => w.shadingMode,
      (mode) => w.setShadingMode(mode),
    );
    select(
      tools,
      "Gizmo space",
      ["world", "local"],
      () => w.gizmoSpace,
      (space) => w.setGizmoSpace(space),
    );
    for (const [flag, label] of [
      ["showGrid", "Grid"],
      ["showAxes", "Axes"],
      ["showStats", "Stats"],
      ["snapEnabled", "Snap"],
    ] as const) {
      button(
        tools,
        label,
        label,
        () => w.setOverlayFlags({ [flag]: !w[flag] }),
        () => w[flag],
      );
    }
    numeric(
      tools,
      "Snap grid size",
      () => w.snapGridSize,
      (value) => w.setSnapSettings(value, w.snapAngleDegrees),
    );
    numeric(
      tools,
      "Snap angle",
      () => w.snapAngleDegrees,
      (value) => w.setSnapSettings(w.snapGridSize, value),
    );
    const cube = containers["camera-cube"];
    for (const [preset, label, abbreviation] of [
      ["perspective", "Perspective", "P"],
      ["top", "Top", "T"],
      ["orthographic", "Orthographic", "O"],
      ["left", "Left", "L"],
      ["front", "Front", "F"],
      ["right", "Right", "R"],
      ["back", "Back", "B"],
      ["bottom", "Bottom", "D"],
      ["iso", "Isometric", "I"],
    ] as const) {
      button(
        cube,
        label,
        abbreviation,
        () => w.setCameraPreset(preset),
        () => w.cameraPreset === preset,
      );
    }
    refresh.push(() => {
      el.style.width = size(w.measuredWidth);
      el.style.height = size(w.measuredHeight);
      const regions = w.getOverlayRegions();
      for (const [id, element] of Object.entries(containers)) {
        const region = regions.find((entry) => entry.id === id);
        element.hidden = !region;
        if (region) {
          Object.assign(element.style, {
            left: size(region.x),
            top: size(region.y),
            width: size(region.width),
            height: size(region.height),
          });
        }
      }
      const {
        fps,
        frameTimeMs,
        drawCalls,
        triangles,
        textures,
        geometries,
        backend,
      } = w.telemetry;
      containers["stats-panel"].textContent =
        `${fps.toFixed(0)} fps · ${frameTimeMs.toFixed(1)} ms\n${drawCalls} draws · ${triangles} triangles\n${textures} textures · ${geometries} meshes · ${backend}`;
    });
  }

  return () => {
    for (const paint of refresh) paint();
  };
}

function inspectionElement(
  parent: Surface,
  tag: string,
  text?: string,
): Surface {
  const element = parent.ownerDocument.createElement(tag);
  if (text !== undefined) element.textContent = text;
  parent.appendChild(element);
  return element;
}

function inspectionButton(
  parent: Surface,
  text: string,
  action: () => void,
  signal: AbortSignal,
): Surface {
  const button = inspectionElement(parent, "button", text);
  button.setAttribute("type", "button");
  button.addEventListener("click", action, { signal });
  return button;
}

function inspectionSearch(
  parent: Surface,
  label: string,
  change: (value: string) => void,
  signal: AbortSignal,
): Surface {
  const input = inspectionElement(parent, "input");
  input.setAttribute("type", "search");
  input.setAttribute("aria-label", label);
  input.setAttribute("placeholder", label);
  input.addEventListener("input", () => change(input.value), { signal });
  return input;
}

function canUseInspectionControls(widget: UIWidget): boolean {
  return (
    !widget.disposed && widget.visible && widget.enabled && widget.interactive
  );
}

function mountInspectorControls(
  widget: UIWidget,
  el: Surface,
  signal: AbortSignal,
): (() => void) | undefined {
  if (widget instanceof DataTableWidget)
    return mountDataTableControls(widget, el, signal);
  if (widget instanceof FlameGraphWidget)
    return mountFlameGraphControls(widget, el, signal);
  if (widget instanceof HotkeyCheatsheetWidget)
    return mountHotkeyControls(widget, el, signal);
  return undefined;
}

function mountDataTableControls<T>(
  widget: DataTableWidget<T>,
  el: Surface,
  signal: AbortSignal,
): () => void {
  const body = inspectionElement(el, "div");
  body.setAttribute("data-four", "data-table");
  const enabled = () => canUseInspectionControls(widget);
  const search = inspectionSearch(
    body,
    "Filter rows",
    (value) => {
      if (enabled()) widget.setFilter(value);
    },
    signal,
  );
  const scroll = inspectionElement(body, "div");
  scroll.setAttribute("data-four", "data-table-scroll");
  scroll.style.overflow = "auto";
  const table = inspectionElement(scroll, "table");
  table.setAttribute("aria-label", widget.label ?? "Data table");
  const colgroup = inspectionElement(table, "colgroup");
  const headings = inspectionElement(inspectionElement(table, "thead"), "tr");
  const columnViews = widget.columns.map((column, index) => {
    const col = inspectionElement(colgroup, "col");
    const heading = inspectionElement(headings, "th");
    heading.setAttribute("scope", "col");
    const sort = column.sortable
      ? inspectionButton(
          heading,
          column.label,
          () => {
            if (enabled()) widget.toggleSort(column.id);
          },
          signal,
        )
      : null;
    if (!sort) inspectionElement(heading, "span", column.label);
    const grip = inspectionElement(heading, "button", "↔");
    grip.setAttribute("type", "button");
    grip.setAttribute("data-four", "column-resize");
    grip.setAttribute("aria-label", "Resize " + column.label);
    let drag: { pointerId: number; x: number; width: number } | null = null;
    grip.addEventListener(
      "pointerdown",
      (event) => {
        if (event.button !== 0 || !enabled()) return;
        drag = {
          pointerId: event.pointerId,
          x: event.clientX,
          width: widget.columns[index].width,
        };
        grip.setPointerCapture(event.pointerId);
      },
      { signal },
    );
    grip.addEventListener(
      "pointermove",
      (event) => {
        if (drag?.pointerId === event.pointerId && enabled()) {
          widget.resizeColumn(column.id, drag.width + event.clientX - drag.x);
        }
      },
      { signal },
    );
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
      grip.addEventListener(
        type,
        (event) => {
          if (drag?.pointerId === event.pointerId) drag = null;
        },
        { signal },
      );
    }
    grip.addEventListener(
      "keydown",
      (event) => {
        if (
          !enabled() ||
          (event.key !== "ArrowLeft" && event.key !== "ArrowRight")
        )
          return;
        widget.resizeColumn(
          column.id,
          widget.columns[index].width + (event.key === "ArrowLeft" ? -8 : 8),
        );
        event.preventDefault();
      },
      { signal },
    );
    return { col, heading, sort, grip };
  });
  const rows = inspectionElement(table, "tbody");
  let rowListeners = new AbortController();
  signal.addEventListener("abort", () => rowListeners.abort(), { once: true });
  let lastFocus = -1;
  let viewportHeight = widget.rowHeight;
  let renderedStart = -1;
  let renderedHeight = -1;
  let renderedRows: Array<{ id: string; row: Surface; cells: Surface[] }> = [];
  const paintRows = (): void => {
    const rowHeight = widget.rowHeight;
    const visible = widget.getVisibleRows(scroll.scrollTop, viewportHeight);
    const columns = widget.columns;
    const selected = new Set(widget.selectedRowIds);
    const ids = visible.rows.map((item) => widget.getRowId(item));
    if (
      visible.startIndex !== renderedStart ||
      visible.totalHeight !== renderedHeight ||
      ids.length !== renderedRows.length ||
      ids.some((id, index) => id !== renderedRows[index].id)
    ) {
      rowListeners.abort();
      rowListeners = new AbortController();
      const rowSignal = rowListeners.signal;
      rows.textContent = "";
      const spacer = (height: number): void => {
        if (height <= 0) return;
        const tr = inspectionElement(rows, "tr");
        tr.setAttribute("aria-hidden", "true");
        const cell = inspectionElement(tr, "td");
        cell.setAttribute("colspan", String(Math.max(1, columns.length)));
        cell.style.height = size(height);
        cell.style.padding = "0";
        cell.style.border = "0";
      };
      spacer(visible.startIndex * rowHeight);
      renderedRows = ids.map((id, offset) => {
        const row = inspectionElement(rows, "tr");
        row.setAttribute("data-row-id", id);
        row.setAttribute(
          "aria-rowindex",
          String(visible.startIndex + offset + 2),
        );
        row.style.height = size(rowHeight);
        const cells = columns.map((column) => {
          const cell = inspectionElement(row, "td");
          cell.style.textAlign = column.align ?? "left";
          return cell;
        });
        row.addEventListener(
          "click",
          (event) => {
            if (!enabled()) return;
            el.focus();
            const focused = widget.focusedRowIndex;
            if (event.shiftKey && focused >= 0) {
              widget.selectRange(
                widget.getRowId(widget.getProcessedRows()[focused]),
                id,
              );
            } else {
              widget.selectRow(id, event.ctrlKey || event.metaKey);
            }
          },
          { signal: rowSignal },
        );
        row.addEventListener(
          "dblclick",
          () => {
            if (enabled()) widget.activateRow(id);
          },
          { signal: rowSignal },
        );
        return { id, row, cells };
      });
      spacer(visible.totalHeight - visible.endIndex * rowHeight);
      renderedStart = visible.startIndex;
      renderedHeight = visible.totalHeight;
    }
    for (const [index, { id, row, cells }] of renderedRows.entries()) {
      row.setAttribute("aria-selected", String(selected.has(id)));
      for (const [col, column] of columns.entries()) {
        const value = String(
          widget.getCellValue(visible.rows[index], column.id),
        );
        if (cells[col].textContent !== value) cells[col].textContent = value;
      }
    }
  };
  scroll.addEventListener("scroll", paintRows, { signal });
  return () => {
    const width = widget.columns.reduce((sum, column) => sum + column.width, 0);
    table.style.width = size(width);
    table.setAttribute("aria-rowcount", String(widget.filteredRowCount + 1));
    if (search.ownerDocument.activeElement !== search)
      search.value = widget.filter;
    search.disabled = !enabled();
    const state = widget.sortState;
    for (const [index, column] of widget.columns.entries()) {
      const { col, heading, sort, grip } = columnViews[index];
      col.style.width = size(column.width);
      heading.setAttribute(
        "aria-sort",
        state?.columnId === column.id
          ? state.direction === "asc"
            ? "ascending"
            : "descending"
          : "none",
      );
      if (sort) sort.disabled = !enabled();
      grip.disabled = !enabled();
    }
    viewportHeight = Math.max(
      widget.rowHeight,
      widget.measuredHeight - 2 * widget.rowHeight,
    );
    scroll.style.maxHeight = size(viewportHeight + widget.rowHeight);
    const focus = widget.focusedRowIndex;
    if (
      focus !== lastFocus &&
      focus >= 0 &&
      el.ownerDocument.activeElement === el
    ) {
      const top = focus * widget.rowHeight;
      if (top < scroll.scrollTop) scroll.scrollTop = top;
      else if (top + widget.rowHeight > scroll.scrollTop + viewportHeight) {
        scroll.scrollTop = top + widget.rowHeight - viewportHeight;
      }
    }
    lastFocus = focus;
    paintRows();
  };
}

function mountFlameGraphControls(
  widget: FlameGraphWidget,
  el: Surface,
  signal: AbortSignal,
): () => void {
  const body = inspectionElement(el, "div");
  body.setAttribute("data-four", "flame-graph");
  const toolbar = inspectionElement(body, "div");
  toolbar.setAttribute("data-four", "inspection-toolbar");
  const enabled = () => canUseInspectionControls(widget);
  const search = inspectionSearch(
    toolbar,
    "Find frames",
    (value) => {
      if (enabled()) widget.setSearchQuery(value);
    },
    signal,
  );
  const zoom = inspectionButton(
    toolbar,
    "Zoom selection",
    () => {
      if (enabled() && widget.selectedFrameId !== null)
        widget.zoomTo(widget.selectedFrameId);
    },
    signal,
  );
  const reset = inspectionButton(
    toolbar,
    "Reset zoom",
    () => {
      if (enabled()) widget.resetZoom();
    },
    signal,
  );
  const detail = inspectionElement(body, "output");
  const scroll = inspectionElement(body, "div");
  scroll.style.overflow = "auto";
  const timeline = inspectionElement(scroll, "div");
  timeline.setAttribute("data-four", "flame-timeline");
  timeline.style.position = "relative";
  const bars = new Map<
    string,
    { element: Surface; controller: AbortController }
  >();
  signal.addEventListener(
    "abort",
    () => {
      for (const { controller } of bars.values()) controller.abort();
    },
    { once: true },
  );
  return () => {
    if (search.ownerDocument.activeElement !== search)
      search.value = widget.searchQuery;
    search.disabled = !enabled();
    zoom.disabled = !enabled() || widget.selectedFrameId === null;
    reset.disabled = !enabled() || widget.zoomedFrameId === null;
    const visible = widget.getVisibleFrames();
    const selected = visible.find((frame) => frame.selected);
    detail.textContent = selected
      ? `${selected.name} · ${selected.durationMs.toFixed(2)} ms total · ${selected.selfMs.toFixed(2)} ms self`
      : `${widget.totalDurationMs.toFixed(2)} ms elapsed`;
    const live = new Set<string>();
    const firstDepth = visible[0]?.depth ?? 0;
    let maxDepth = firstDepth;
    for (const frame of visible) {
      const { id } = frame;
      live.add(id);
      maxDepth = Math.max(maxDepth, frame.depth);
      let bar = bars.get(id);
      if (!bar) {
        const controller = new AbortController();
        const element = inspectionButton(
          timeline,
          frame.name,
          () => {
            if (enabled()) widget.selectFrame(id);
          },
          controller.signal,
        );
        element.setAttribute("data-four", "flame-bar");
        element.setAttribute("data-frame-id", id);
        element.addEventListener(
          "dblclick",
          () => {
            if (enabled()) widget.zoomTo(id);
          },
          { signal: controller.signal },
        );
        bar = { element, controller };
        bars.set(id, bar);
      }
      const { element } = bar;
      element.textContent = frame.name;
      element.disabled = !enabled();
      element.setAttribute(
        "title",
        `${frame.category} · ${frame.durationMs.toFixed(2)} ms total · ${frame.selfMs.toFixed(2)} ms self`,
      );
      element.setAttribute("aria-pressed", String(frame.selected));
      element.setAttribute("data-matched", String(frame.matched));
      Object.assign(element.style, {
        position: "absolute",
        top: size((frame.depth - firstDepth) * widget.rowHeight),
        height: size(widget.rowHeight),
        left: `${frame.x0 * 100}%`,
        width: `${(frame.x1 - frame.x0) * 100}%`,
      });
    }
    for (const [id, bar] of bars) {
      if (!live.has(id)) {
        bar.controller.abort();
        bar.element.remove();
        bars.delete(id);
      }
    }
    timeline.style.height = size(
      (maxDepth - firstDepth + 1) * widget.rowHeight,
    );
    scroll.style.maxHeight = size(
      Math.max(widget.rowHeight, widget.measuredHeight - 56),
    );
  };
}

function mountHotkeyControls(
  widget: HotkeyCheatsheetWidget,
  el: Surface,
  signal: AbortSignal,
): () => void {
  const body = inspectionElement(el, "div");
  body.setAttribute("data-four", "hotkey-cheatsheet");
  const toolbar = inspectionElement(body, "div");
  toolbar.setAttribute("data-four", "inspection-toolbar");
  const enabled = () => canUseInspectionControls(widget);
  const search = inspectionSearch(
    toolbar,
    "Find shortcuts",
    (value) => {
      if (enabled()) widget.setFilter(value);
    },
    signal,
  );
  const category = inspectionElement(toolbar, "select");
  category.setAttribute("aria-label", "Shortcut category");
  inspectionElement(category, "option", "All categories").setAttribute(
    "value",
    "",
  );
  const categories = widget.categories;
  for (const [index, label] of categories.entries()) {
    inspectionElement(category, "option", label).setAttribute(
      "value",
      String(index),
    );
  }
  category.addEventListener(
    "change",
    () => {
      if (enabled())
        widget.setCategory(
          category.value === ""
            ? null
            : (categories[Number(category.value)] ?? null),
        );
    },
    { signal },
  );
  const list = inspectionElement(body, "div");
  list.setAttribute("data-four", "hotkey-list");
  const status = inspectionElement(body, "output");
  status.setAttribute("role", "status");
  let rowListeners = new AbortController();
  signal.addEventListener("abort", () => rowListeners.abort(), { once: true });
  let rows: Array<{
    id: string;
    row: Surface;
    keys: Surface;
    reset?: Surface;
  }> = [];
  return () => {
    if (search.ownerDocument.activeElement !== search)
      search.value = widget.filter;
    search.disabled = !enabled();
    category.disabled = !enabled();
    const index =
      widget.activeCategory === null
        ? -1
        : categories.indexOf(widget.activeCategory);
    category.value = index < 0 ? "" : String(index);
    const bindings = widget.getFilteredBindings();
    if (
      bindings.length !== rows.length ||
      bindings.some((binding, i) => binding.id !== rows[i].id)
    ) {
      rowListeners.abort();
      rowListeners = new AbortController();
      const rowSignal = rowListeners.signal;
      list.textContent = "";
      rows = bindings.map((binding) => {
        const row = inspectionElement(list, "div");
        row.setAttribute("data-four", "hotkey-row");
        row.setAttribute(
          "title",
          binding.when
            ? `${binding.category} · ${binding.when}`
            : binding.category,
        );
        inspectionElement(row, "span", binding.label);
        if (!binding.editable)
          return {
            id: binding.id,
            row,
            keys: inspectionElement(row, "kbd", binding.keys),
          };
        const keys = inspectionElement(row, "input");
        keys.setAttribute("type", "text");
        keys.setAttribute("aria-label", `Shortcut for ${binding.label}`);
        const commit = (): void => {
          if (enabled()) widget.rebind(binding.id, keys.value);
          keys.value = widget.getBinding(binding.id)?.keys ?? "";
        };
        keys.addEventListener("change", commit, { signal: rowSignal });
        keys.addEventListener(
          "keydown",
          (event) => {
            if (event.key !== "Enter" || event.isComposing) return;
            event.preventDefault();
            commit();
          },
          { signal: rowSignal },
        );
        const reset = inspectionButton(
          row,
          "Reset",
          () => {
            if (enabled()) widget.resetBinding(binding.id);
          },
          rowSignal,
        );
        reset.setAttribute("aria-label", `Reset shortcut for ${binding.label}`);
        return { id: binding.id, row, keys, reset };
      });
    }
    const conflicts = widget.detectConflicts();
    const conflictingIds = new Set(
      conflicts.flatMap((conflict) => conflict.bindingIds),
    );
    status.textContent =
      conflicts.length > 0
        ? `${conflicts.length} shortcut conflict${conflicts.length === 1 ? "" : "s"}`
        : "";
    for (const [i, binding] of bindings.entries()) {
      const { row, keys, reset } = rows[i];
      row.setAttribute("data-conflict", String(conflictingIds.has(binding.id)));
      if (reset) {
        if (keys.ownerDocument.activeElement !== keys)
          keys.value = binding.keys;
        keys.disabled = !enabled();
        reset.disabled = !enabled() || !binding.customized;
      } else {
        keys.textContent = binding.keys;
      }
    }
  };
}

interface Binding {
  el: Surface;
  authoring?: AuthoringBinding;
  controller: AbortController;
  paintControls: (() => void) | undefined;
  seen: number;
  uiVersion: number;
  subtreeUiVersion: number;
  subtreeHierarchyVersion: number;
  flags: number;
  defaultRole: string | undefined;
  parent: unknown;
  parentIsOptionGroup: boolean;
  parentIsFloatingWindow: boolean;
  rawRole: string | undefined;
  kind: string;
  aFour: string | undefined;
  aRole: string | undefined;
  aLabel: string | undefined;
  aDesc: string | undefined;
  aDisabled: string | undefined;
  aCheckedKey: string | undefined;
  aCheckedVal: string | undefined;
  aExtra: string | undefined;
  text: string | undefined;
  sliderMin: number;
  sliderMax: number;
  sliderStep: number;
  sliderVal: number;
  sliderValStr: string;
  flexDir: string | undefined;
  gap: number;
  opacity: number;
  bgColor: string | undefined;
  backdrop: string | undefined;
  zIndex: number;
  left: number;
  top: number;
  width: number;
  height: number;
  cursor: string | undefined;
  edge: string | undefined;
  scrollStyled: boolean;
  dialogOptions: boolean;
}

function release(binding: Binding): void {
  binding.authoring?.rowEvents?.abort();
  binding.controller.abort();
  binding.el.remove();
}

/**
 * Project a retained tree into a browser host. Native text editing is left
 * with the browser, while activation, keyboard commands and window gestures
 * travel through the same scene event path as a canvas-backed UI.
 *
 * Pass auto: false to drive update(seconds) from an existing display loop.
 * This view owns only its elements and never replaces a widget's skin.
 */
export function mountUI(
  root: UIWidget,
  host: BrowserHost,
  options: BrowserOptions = {},
): BrowserView {
  const container = host as Surface;
  const doc = container.ownerDocument;
  const clock =
    options.auto !== false && doc.defaultView?.requestAnimationFrame
      ? doc.defaultView
      : null;
  const wrapper = doc.createElement("div");
  wrapper.setAttribute("data-four", "root");
  const sheet = options.styles === false ? null : doc.createElement("style");
  if (sheet) {
    sheet.textContent = uiTheme;
    container.appendChild(sheet);
  }
  container.appendChild(wrapper);
  const bindings = new Map<UIWidget, Binding>();
  const timedWidgets = new Set<MessageBoard | Tooltip>();
  const modalWidgets = new Set<Modal>();
  let generation = 0;
  let disposed = false;
  let request = 0;
  let previous: number | undefined;

  function render(
    w: UIWidget,
    parent: Surface,
    index: number,
    markSeen: boolean,
    forcePaintSelf: boolean,
    dt: number,
  ): void {
    let binding = bindings.get(w);
    const fresh = !binding;
    if (!binding) {
      const flags = classifyFlags(w);
      const input = (flags & (F_TEXT_INPUT | F_SLIDER)) !== 0;
      const tag = input ? "input" : flags & F_BUTTON ? "button" : "div";
      const el = doc.createElement(tag);
      if (flags & F_BUTTON) el.setAttribute("type", "button");
      if (flags & F_SLIDER) el.setAttribute("type", "range");
      const controller = new AbortController();
      connect(w, el, controller.signal, flags);
      binding = {
        el,
        controller,
        paintControls:
          mountWorkbenchControls(w, el, controller.signal) ??
          mountInspectorControls(w, el, controller.signal),
        seen: generation,
        uiVersion: -1,
        subtreeUiVersion: -1,
        subtreeHierarchyVersion: -1,
        flags,
        defaultRole: defaultRoleFromFlags(flags),
        parent: undefined,
        parentIsOptionGroup: false,
        parentIsFloatingWindow: false,
        rawRole: undefined,
        kind: "",
        aFour: undefined,
        aRole: undefined,
        aLabel: undefined,
        aDesc: undefined,
        aDisabled: undefined,
        aCheckedKey: undefined,
        aCheckedVal: undefined,
        aExtra: undefined,
        text: undefined,
        sliderMin: Number.NaN,
        sliderMax: Number.NaN,
        sliderStep: Number.NaN,
        sliderVal: Number.NaN,
        sliderValStr: "",
        flexDir: undefined,
        gap: Number.NaN,
        opacity: Number.NaN,
        bgColor: undefined,
        backdrop: undefined,
        zIndex: Number.NaN,
        left: Number.NaN,
        top: Number.NaN,
        width: Number.NaN,
        height: Number.NaN,
        cursor: undefined,
        edge: undefined,
        scrollStyled: false,
        dialogOptions: false,
      };
      bindings.set(w, binding);
      if (flags & (F_MESSAGE_BOARD | F_TOOLTIP)) {
        timedWidgets.add(w as MessageBoard | Tooltip);
        (w as MessageBoard | Tooltip).advance(dt);
      }
      if (flags & F_MODAL) {
        modalWidgets.add(w as Modal);
      }
    }
    binding.seen = generation;
    const el = binding.el;
    if (markSeen || fresh) {
      const current = parent.children[index];
      if (current !== el) parent.insertBefore(el, current ?? null);
    }

    // A move can change inherited disabled state and decoration without
    // changing any properties on the child itself.
    const reparented = binding.parent !== w.parent;
    const subtreeVersion = w.subtreeUiVersion;
    const hierarchyVersion = w.subtreeHierarchyVersion;
    const prevSubtreeVersion = binding.subtreeUiVersion;
    if (
      !fresh &&
      !forcePaintSelf &&
      !reparented &&
      prevSubtreeVersion === subtreeVersion
    ) {
      if (markSeen) {
        markSubtreeSeen(w);
      }
      return;
    }

    const selfVersion = w.uiVersion;
    const selfDirty =
      fresh ||
      forcePaintSelf ||
      reparented ||
      binding.uiVersion !== selfVersion;
    if (selfDirty) {
      paint(w, binding);
      binding.uiVersion = selfVersion;
      if (fresh) options.decorate?.(w, el);
    }

    const children = w.children;
    const len = children.length;
    if (len > 0) {
      const f = binding.flags;
      const isModal = (f & F_MODAL) !== 0;
      const modalContent = isModal ? (w as Modal).content : null;
      const propagatePaint =
        selfDirty && (f & (F_OPTION_GROUP | F_FLOATING_WINDOW)) !== 0;
      if (!markSeen && !fresh && !propagatePaint) {
        const singleChild = singleDirtyUiChild(w, prevSubtreeVersion);
        if (
          singleChild !== null &&
          singleChild.parent === w &&
          !singleChild.disposed &&
          (!isModal || singleChild === modalContent)
        ) {
          render(singleChild, el, 0, false, false, dt);
          binding.subtreeUiVersion = subtreeVersion;
          binding.subtreeHierarchyVersion = hierarchyVersion;
          return;
        }
      }
      let i = 0;
      for (let c = 0; c < len; c += 1) {
        const child = children[c];
        if (!(child instanceof UIWidget) || child.disposed) continue;
        if (isModal && child !== modalContent) continue;
        render(child, el, i++, markSeen, propagatePaint, dt);
      }
    }
    binding.subtreeUiVersion = subtreeVersion;
    binding.subtreeHierarchyVersion = hierarchyVersion;
  }

  function markSubtreeSeen(w: UIWidget): void {
    const children = w.children;
    const len = children.length;
    for (let c = 0; c < len; c += 1) {
      const child = children[c];
      if (!(child instanceof UIWidget) || child.disposed) continue;
      const childBinding = bindings.get(child);
      if (childBinding !== undefined) {
        childBinding.seen = generation;
        if (child.children.length > 0) {
          markSubtreeSeen(child);
        }
      }
    }
  }

  function update(seconds = 0): void {
    if (disposed) return;
    if (timedWidgets.size > 0) {
      for (const timed of timedWidgets) {
        if (!timed.disposed) timed.advance(seconds);
      }
    }
    let modalTransformMoved = false;
    if (modalWidgets.size > 0) {
      for (const modal of modalWidgets) {
        if (modal.disposed) continue;
        const mb = bindings.get(modal);
        if (mb !== undefined) {
          const z = Math.round(modal.position.z * 100);
          if (mb.zIndex !== z) {
            mb.uiVersion = -1;
            let anc: UIWidget | null = modal;
            while (anc !== null) {
              const ab = bindings.get(anc);
              if (ab !== undefined) ab.subtreeUiVersion = -1;
              anc = anc.parent instanceof UIWidget ? anc.parent : null;
            }
            modalTransformMoved = true;
          }
        }
      }
    }
    // Clean tracked trees exit layout in constant time. Custom layout
    // hooks and skins still need their pass when the DOM is unchanged.
    if (!root.disposed) root.layout();
    const rootBinding = bindings.get(root);
    if (
      !root.disposed &&
      !modalTransformMoved &&
      rootBinding !== undefined &&
      rootBinding.subtreeUiVersion === root.subtreeUiVersion
    ) {
      const focus = focusedWidget(root);
      const target = focus && bindings.get(focus)?.el;
      if (target && doc.activeElement !== target && !target.hidden) {
        target.focus();
      }
      return;
    }

    generation++;
    const hierarchyChanged =
      root.disposed ||
      rootBinding === undefined ||
      rootBinding.subtreeHierarchyVersion !== root.subtreeHierarchyVersion;
    if (!root.disposed) {
      render(root, wrapper, 0, hierarchyChanged, false, seconds);
    }
    if (hierarchyChanged) {
      for (const [widget, binding] of bindings) {
        if (binding.seen !== generation) {
          release(binding);
          bindings.delete(widget);
          if (binding.flags & (F_MESSAGE_BOARD | F_TOOLTIP)) {
            timedWidgets.delete(widget as MessageBoard | Tooltip);
          }
          if (binding.flags & F_MODAL) {
            modalWidgets.delete(widget as Modal);
          }
        }
      }
    }
    const focus = focusedWidget(root);
    const target = focus && bindings.get(focus)?.el;
    if (target && doc.activeElement !== target && !target.hidden) {
      target.focus();
    }
  }

  function tick(now: number): void {
    const elapsed = previous === undefined ? 0 : (now - previous) / 1000;
    previous = now;
    update(elapsed);
    if (!disposed) request = clock!.requestAnimationFrame(tick);
  }

  update();
  if (clock) request = clock.requestAnimationFrame(tick);
  return {
    update,
    element: (widget) => bindings.get(widget)?.el ?? null,
    dispose() {
      if (disposed) return;
      disposed = true;
      clock?.cancelAnimationFrame(request);
      for (const binding of bindings.values()) release(binding);
      bindings.clear();
      timedWidgets.clear();
      modalWidgets.clear();
      sheet?.remove();
      wrapper.remove();
    },
  };
}
