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

interface Binding {
  el: Surface;
  controller: AbortController;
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
