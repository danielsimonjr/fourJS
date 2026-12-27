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
import { ChoiceDialog, Modal } from "./dialogs.js";
import { Await, Banner, BoardMessage, MessageBoard } from "./feedback.js";
import { FloatingWindow } from "./floating-window.js";
import { Label } from "./label.js";
import { Panel } from "./panel.js";
import { RadioButton } from "./radio.js";
import { OptionGroup, Tabs } from "./selection.js";
import { Slider } from "./slider.js";
import { uiTheme } from "./theme.js";
import { focusedWidget, UIWidget } from "./widget.js";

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

function part(w: UIWidget): string {
  const p = w.parent;
  if (p instanceof FloatingWindow) {
    if (w === p.header) return "title";
    if (w === p.content) return "body";
    if (w === p.closeButton) return "close";
    return "grip";
  }
  if (p instanceof Modal && w === p.content) return "dialog";
  if (w instanceof FloatingWindow) return "window";
  if (w instanceof Modal) return "modal";
  if (w instanceof MessageBoard) return "messages";
  if (w instanceof BoardMessage) return "message";
  if (w instanceof Banner) return "banner";
  if (w instanceof Tooltip) return "tooltip";
  if (w instanceof Await) return "await";
  if (w instanceof Tabs) return "tabs";
  if (w instanceof OptionGroup) return "group";
  if (w instanceof Toggle) return "toggle";
  if (w instanceof Button) return "button";
  if (w instanceof Label) return "label";
  if (w instanceof TextInput || w instanceof Slider) return "input";
  if (w.role === "tabpanel") return "pane";
  return "panel";
}

function roleOf(w: UIWidget): string | undefined {
  if (w.role) return w.role;
  if (w instanceof Toggle) return "switch";
  if (w instanceof Checkbox) return "checkbox";
  if (w instanceof RadioButton) return "radio";
  if (w instanceof Button) return "button";
  return undefined;
}

function attribute(el: Surface, key: string, value?: string): void {
  if (value === undefined) {
    if (el.getAttribute(key) !== null) el.removeAttribute(key);
  } else if (el.getAttribute(key) !== value) el.setAttribute(key, value);
}

function size(value: number): string {
  return String(value) + "px";
}

function positionGrip(el: Surface, edge: string): void {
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
  attribute(el, "data-edge", edge);
}

function paint(w: UIWidget, el: Surface): void {
  const kind = part(w);
  const role = roleOf(w);
  const parent = w.parent;
  const style = el.style;
  attribute(el, "data-four", kind);
  attribute(el, "role", role);
  attribute(el, "aria-label", w.label);
  attribute(el, "aria-description", w.accessibility?.description);
  const disabled =
    w.disabled || (parent instanceof OptionGroup && parent.disabled);
  attribute(el, "aria-disabled", disabled ? "true" : undefined);
  const hidden = !w.visible || !w.enabled;
  if (el.hidden !== hidden) el.hidden = hidden;
  if (el.disabled !== disabled) el.disabled = disabled;
  const tabIndex = w.focusable ? (w.accessibility?.tabIndex ?? 0) : -1;
  if (el.tabIndex !== tabIndex) el.tabIndex = tabIndex;
  if (w.checked !== null) {
    const select = role === "tab" || role === "option";
    attribute(el, select ? "aria-selected" : "aria-checked", String(w.checked));
  }
  if (w instanceof TextInput) {
    if (el.value !== w.text) el.value = w.text;
  } else if (w instanceof Slider) {
    attribute(el, "min", String(w.min));
    attribute(el, "max", String(w.max));
    attribute(el, "step", w.step ? String(w.step) : "any");
    if (el.value !== String(w.value)) el.value = String(w.value);
  } else if (!w.children.length) {
    let text = "";
    if (w instanceof Label || w instanceof Tooltip) text = w.text;
    else if (kind === "close" && parent instanceof FloatingWindow)
      text = typeof parent.closeCross === "string" ? parent.closeCross : "";
    else if (w instanceof Button || kind === "title") text = w.label ?? "";
    if (el.textContent !== text) el.textContent = text;
  }
  if (w instanceof Panel && w.layoutType !== "absolute") {
    style.flexDirection = w.direction;
    style.gap = w.gap ? size(w.gap) : "";
  }
  if (w instanceof Banner) attribute(el, "data-sticky", String(w.sticky));
  if (w instanceof MessageBoard) {
    attribute(el, "data-placement", w.anchor.y ? "bottom" : "top");
  }
  if (w instanceof Tooltip || w instanceof BoardMessage) {
    style.opacity = String(w.opacity);
  }
  if (w instanceof Modal) {
    attribute(el, "aria-modal", "true");
    style.backgroundColor = w.backgroundColor;
    style.backdropFilter = w.blurBackground ? "blur(6px)" : "";
    style.zIndex = String(Math.round(w.position.z * 100));
  }
  const dialog = parent?.parent;
  if (dialog instanceof ChoiceDialog && w === dialog.optionsContainer) {
    style.maxHeight = "50vh";
    style.overflowY = "auto";
  }
  if (dialog?.parent instanceof ChoiceDialog && role === "option") {
    const color = dialog.parent.selectedColor;
    style.backgroundColor = w.checked && color !== "#f5f5f5" ? color : "";
  }
  if (w instanceof ScrollView) {
    style.overflow = "auto";
    if (w.scrollExtent && w.scrollTop !== el.scrollTop) {
      el.scrollTop = w.scrollTop;
    }
    if (w.height !== null) style.height = size(w.height);
  }
  if (w instanceof FloatingWindow) {
    style.left = size(w.x);
    style.top = size(w.y);
    style.width = size(w.measuredWidth);
    style.height = size(w.measuredHeight);
    style.zIndex = String(w.zIndex);
  }
  if (parent instanceof FloatingWindow && kind === "title") {
    if (parent.headerColor !== "lightgray") {
      style.backgroundColor = parent.headerColor;
    }
    style.cursor = parent.disableMove ? "default" : "move";
    style.touchAction = parent.disableMove ? "auto" : "none";
  }
  if (kind === "grip") positionGrip(el, w.name);
}

function connect(w: UIWidget, el: Surface, signal: AbortSignal): void {
  const listen = (type: string, fn: (e: HostEvent) => void) => {
    el.addEventListener(
      type,
      (e) => {
        if (e.target === el && !signal.aborted && !w.disposed) fn(e);
      },
      { signal },
    );
  };
  listen("focus", () => {
    if (w.visible && w.enabled) w.focus();
  });
  listen("blur", () => w.blur());
  if (w instanceof TextInput) {
    listen("input", () => {
      w.select(0, w.text.length);
      w.insert(el.value);
    });
  }
  if (w instanceof Slider) {
    listen("input", () => {
      w.value = Number(el.value);
    });
  }
  if (w instanceof ScrollView) {
    listen("scroll", () => w.scrollBy(el.scrollTop - w.scrollTop));
  }
  listen("keydown", (e) => {
    if (e.isComposing) return;
    // A held activation key must not synthesize extra native clicks.
    if (w instanceof Button && e.repeat && ["Enter", " "].includes(e.key)) {
      e.preventDefault();
      return;
    }
    // The native editor handles composition, selection and clipboard edits.
    if (
      w instanceof TextInput &&
      !["Enter", "Escape", "Tab", "ArrowUp", "ArrowDown"].includes(e.key)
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
  });
  const types: ScenePointerEventType[] = [
    "pointerenter",
    "pointerleave",
    "pointerdown",
    "pointermove",
    "pointerup",
    "pointercancel",
    "click",
  ];
  for (const type of types) {
    listen(type, (e) => {
      if (type === "pointerdown" && w instanceof Modal) e.preventDefault();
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
    });
  }
}

interface Binding {
  el: Surface;
  controller: AbortController;
  seen: number;
}

function release(binding: Binding): void {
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
  let generation = 0;
  let disposed = false;
  let request = 0;
  let previous: number | undefined;

  function render(w: UIWidget, parent: Surface, index: number, dt: number) {
    if (w instanceof MessageBoard || w instanceof Tooltip) w.advance(dt);
    let binding = bindings.get(w);
    const fresh = !binding;
    if (!binding) {
      const input = w instanceof TextInput || w instanceof Slider;
      const tag = input ? "input" : w instanceof Button ? "button" : "div";
      const el = doc.createElement(tag);
      if (w instanceof Button) el.setAttribute("type", "button");
      if (w instanceof Slider) el.setAttribute("type", "range");
      const controller = new AbortController();
      connect(w, el, controller.signal);
      binding = { el, controller, seen: generation };
      bindings.set(w, binding);
    }
    binding.seen = generation;
    const { el } = binding;
    const current = parent.children[index];
    if (current !== el) parent.insertBefore(el, current ?? null);
    paint(w, el);
    if (fresh) options.decorate?.(w, el);
    let i = 0;
    for (const child of w.children) {
      if (!(child instanceof UIWidget) || child.disposed) continue;
      if (w instanceof Modal && child !== w.content) continue;
      render(child, el, i++, dt);
    }
  }

  function update(seconds = 0): void {
    if (disposed) return;
    generation++;
    if (!root.disposed) {
      root.layout();
      render(root, wrapper, 0, seconds);
    }
    for (const [widget, binding] of bindings) {
      if (binding.seen !== generation) {
        release(binding);
        bindings.delete(widget);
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
      sheet?.remove();
      wrapper.remove();
    },
  };
}
