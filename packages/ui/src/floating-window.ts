import type {
  PointerInput,
  SceneKeyEvent,
  ScenePointerEvent,
} from "@fourjs/input";
import {
  beginOwnedTransformWrite,
  endOwnedTransformWrite,
  type Node,
} from "@fourjs/scene";
import { Button } from "./button.js";
import { requireFinite, requireNonNegative } from "./numbers.js";
import { Panel } from "./panel.js";
import { focusedWidget, UIWidget, type UIWidgetOptions } from "./widget.js";

/** Independent stacking order for one desktop. Holds no widget references. */
export class WindowStack {
  #highest = 0;

  /** Reserve an explicit layer so future automatic layers can clear it. */
  reserve(index: number): number {
    if (!Number.isSafeInteger(index))
      throw new RangeError("Expected an integer window layer.");
    this.#highest = Math.max(this.#highest, index);
    return index;
  }

  /** Allocate a fresh layer above every window on this desktop. */
  next(): number {
    return this.reserve(this.#highest + 1);
  }
}

const desktop = new WindowStack();

/** Allocate the next layer on the shared desktop or a supplied stack. */
export function topMostZIndex(stack = desktop): number {
  return stack.next();
}

const edges = [
  "left",
  "right",
  "top",
  "bottom",
  "top-left",
  "top-right",
  "bottom-left",
  "bottom-right",
] as const;

/** Direction of a resize handle, in screen coordinates. */
export type WindowGrip = (typeof edges)[number];

/** The window is hidden and any outstanding pointer capture has ended. */
export interface WindowCloseEvent {
  readonly widget: FloatingWindow;
}

declare module "@fourjs/scene" {
  interface NodeEventMap {
    /** A floating window closed. Emitted once per open-to-closed transition. */
    uiwindowclose: WindowCloseEvent;
  }
}

type Grab = Pick<PointerInput, "setPointerCapture" | "releasePointerCapture">;

/** Coordinates refer to the content box of an absolute-layout parent. */
export interface FloatingWindowOptions extends UIWidgetOptions {
  /** Text for a header skin, or a caller-owned widget. */
  title?: string | UIWidget;
  /** Color hint for the header skin. */
  headerColor?: string;
  /** Text or content for the close button. Pass null to omit it. */
  closeCross?: string | UIWidget | null;
  closed?: boolean;
  x?: number;
  y?: number;
  stack?: WindowStack;
  /** Disable automatic raising on open and pointer press. */
  customStacking?: boolean;
  /** Initial layer for a manually stacked window. */
  zIndex?: number;
  disableMove?: boolean;
  disableResize?: boolean;
  /** Route moves and release to the pressed handle even outside its box. */
  pointerInput?: Grab;
  /** Logical size of the input surface. Defaults to the parent widget size. */
  viewport?: { readonly width: number; readonly height: number };
}

interface Gesture {
  id: number;
  handle: UIWidget;
  part: WindowGrip | "move";
  startX: number;
  startY: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

// Keep the frame behind its children and the grips ahead of the content.
// One window layer spans 0.01 scene units toward a +Z camera.
function windowDepth(widget: UIWidget, z: number): void {
  beginOwnedTransformWrite();
  try {
    widget.position.z = z;
  } finally {
    endOwnedTransformWrite();
  }
}

/**
 * A retained floating panel. Add application widgets to `content` and attach
 * skins to the frame, header, close button and resize grips as desired.
 * The header takes arrow keys to move and Shift + arrows to resize.
 * Pass the host pointer input and viewport for drags across the desktop.
 */
export class FloatingWindow extends UIWidget {
  readonly header = new Panel({ focusable: true, role: "group" });
  readonly content = new Panel({ interactive: false });
  readonly closeButton = new Button({ label: "Close" });
  readonly title: string | UIWidget;
  readonly headerColor: string;
  readonly closeCross: string | UIWidget | null;
  readonly customStacking: boolean;
  readonly disableMove: boolean;
  readonly disableResize: boolean;
  readonly #stack: WindowStack;
  readonly #capture: Grab | undefined;
  readonly #viewport: FloatingWindowOptions["viewport"];
  readonly #grips = new Map<WindowGrip, Panel>();
  #gesture: Gesture | null = null;
  #layer = 0;

  constructor(options: FloatingWindowOptions = {}) {
    super({
      role: "dialog",
      width: 300,
      height: 200,
      minWidth: 64,
      minHeight: 32,
      ...options,
    });
    this.title = options.title ?? "";
    this.headerColor = options.headerColor ?? "lightgray";
    this.header.visible = this.header.enabled =
      !!this.title || !options.disableMove;
    const cross = options.closeCross;
    this.closeCross = cross === undefined ? "×" : cross;
    this.customStacking = options.customStacking ?? false;
    this.disableMove = options.disableMove ?? false;
    this.disableResize = options.disableResize ?? false;
    this.#stack = options.stack ?? desktop;
    this.#capture = options.pointerInput;
    this.#viewport = options.viewport;
    requireNonNegative("FloatingWindow", "minWidth", this.minWidth);
    requireNonNegative("FloatingWindow", "minHeight", this.minHeight);
    if (!(this.maxWidth >= this.minWidth && this.maxHeight >= this.minHeight))
      throw new RangeError("Inconsistent window bounds.");
    const [left, top] = options.offset ?? [100, 100];
    this.offset.set(
      requireFinite("FloatingWindow", "x", options.x ?? left),
      requireFinite("FloatingWindow", "y", options.y ?? top),
    );
    this.#size(this.width ?? 300, this.height ?? 200);
    if (options.closed) this.visible = false;
    if (this.title instanceof UIWidget) this.header.add(this.title);
    else this.header.label = this.title;
    if (this.closeCross instanceof UIWidget) {
      this.closeButton.add(this.closeCross);
    }
    this.closeButton.visible = !!this.title && this.closeCross !== null;
    this.closeButton.enabled = this.closeButton.visible;

    this.add(this.header, this.content, this.closeButton);
    windowDepth(this.content, 0.001);
    windowDepth(this.header, 0.002);
    windowDepth(this.closeButton, 0.003);
    if (!this.disableResize) {
      for (const edge of edges) {
        const grip = new Panel({ name: edge });
        windowDepth(grip, 0.004);
        this.#grips.set(edge, grip);
        this.add(grip);
      }
    }
    const initial = options.zIndex ?? 1;
    this.zIndex = this.customStacking ? initial : this.#stack.next();
    this.addSubscription(
      this.closeButton.on("uiactivate", () => {
        if (this.#active()) this.close();
      }),
    );
    this.addSubscription(this.on("pointerdown", (e) => this.#press(e)));
    this.addSubscription(this.on("pointermove", (e) => this.#drag(e)));
    this.addSubscription(this.on("pointerup", (e) => this.#end(e)));
    this.addSubscription(this.on("pointercancel", (e) => this.#end(e)));
    this.addSubscription(this.on("keydown", (e) => this.#key(e)));
    this.addSubscription(
      this.on("removed", ({ parent }) => {
        this.#release();
        this.#blurWithin(parent);
      }),
    );
    this.addSubscription(
      this.on("uistatechange", () => {
        if (this.disabled) this.#release();
      }),
    );
    if (!this.#capture) {
      for (const handle of [this.header, ...this.#grips.values()]) {
        this.addSubscription(handle.on("pointerleave", (e) => this.#end(e)));
      }
    }
  }

  /** Empty for a window with resizing disabled. */
  get grips(): ReadonlyMap<WindowGrip, Panel> {
    return this.#grips;
  }

  /** Active gesture for skins that draw a move or resize preview. */
  get gesture(): WindowGrip | "move" | null {
    return this.#gesture?.part ?? null;
  }

  /** Left edge in logical units. */
  get x(): number {
    return this.offset.x;
  }

  /** Top edge, increasing downward. */
  get y(): number {
    return this.offset.y;
  }

  /** Larger layers are closer to a camera facing down the negative Z axis. */
  get zIndex(): number {
    return this.#layer;
  }

  set zIndex(value: number) {
    this.#layer = this.#stack.reserve(value);
    windowDepth(this, value * 0.01);
    this.notifyContentChange();
  }

  /** Raise this window explicitly, including in manual stacking mode. */
  bringToFront(): void {
    if (!this.disposed) this.zIndex = this.#stack.next();
  }

  /** Whether the frame and its entire subtree are hidden. */
  get closed(): boolean {
    return !this.visible;
  }

  /** Show the window and reactivate its header. */
  open(): void {
    if (this.disposed || !this.closed) return;
    this.visible = true;
    if (!this.customStacking) this.bringToFront();
    if (this.#active()) this.header.focus();
    this.notifyContentChange();
  }

  /** Hide without destroying the caller's content. */
  close(): void {
    if (this.closed || this.disposed) return;
    this.#hide();
    this.emit("uiwindowclose", { widget: this });
  }

  #hide(): void {
    this.visible = false;
    this.#release();
    this.#blurWithin(this);
    this.notifyContentChange();
  }

  #blurWithin(scope: Node): void {
    const focus = focusedWidget(scope);
    if (focus) {
      for (let n: Node | null = focus; n; n = n.parent) {
        if (n === this) focus.blur();
      }
    }
  }

  /** Set the absolute offset. The next root layout preserves this position. */
  moveTo(x: number, y: number): void {
    if (this.disposed || this.disableMove) return;
    this.offset.set(
      requireFinite("FloatingWindow", "x", x),
      requireFinite("FloatingWindow", "y", y),
    );
    this.#place();
  }

  /** Resize from the lower right, constrained by this widget's size bounds. */
  resizeTo(width: number, height: number): void {
    if (this.disposed || this.disableResize) return;
    this.#size(width, height);
    this.#place();
  }

  #size(width: number, height: number): void {
    requireFinite("FloatingWindow", "width", width);
    requireFinite("FloatingWindow", "height", height);
    this.width = Math.min(this.maxWidth, Math.max(this.minWidth, width));
    this.height = Math.min(this.maxHeight, Math.max(this.minHeight, height));
  }

  #place(): void {
    this.measure();
    const parent = this.parent instanceof UIWidget ? this.parent : null;
    this.applyLayout(
      this.x +
        (parent?.padding.left ?? 0) +
        this.anchor.x * (parent?.contentWidth ?? 0) -
        this.pivot.x * this.measuredWidth,
      this.y +
        (parent?.padding.top ?? 0) +
        this.anchor.y * (parent?.contentHeight ?? 0) -
        this.pivot.y * this.measuredHeight,
    );
  }

  /** Place the header, client area and eight non-overlapping grip regions. */
  override arrange(): void {
    const w = this.measuredWidth;
    const h = this.measuredHeight;
    const g = this.disableResize ? 0 : Math.min(5, w / 4, h / 4);
    const height = this.title ? 24 : this.disableMove ? 0 : 8;
    const bar = Math.min(height, h - 2 * g);
    const cross = this.closeButton.enabled ? Math.min(bar, w - 2 * g) : 0;
    this.header.setMeasuredSize(w - 2 * g - cross, bar);
    this.header.applyLayout(g, g);
    this.closeButton.setMeasuredSize(cross, bar);
    this.closeButton.applyLayout(w - g - cross, g);
    this.content.setMeasuredSize(w - 2 * g, h - 2 * g - bar);
    this.content.applyLayout(g, g + bar);
    for (const [edge, grip] of this.#grips) {
      const x = edge.includes("left") ? 0 : edge.includes("right") ? w - g : g;
      const y = edge.includes("top") ? 0 : edge.includes("bottom") ? h - g : g;
      grip.setMeasuredSize(x === g ? w - 2 * g : g, y === g ? h - 2 * g : g);
      grip.applyLayout(x, y);
    }
  }

  #active(): boolean {
    return this.visible && this.enabled && !this.disabled && !this.disposed;
  }

  #press(e: ScenePointerEvent): void {
    if (!this.#active() || this.#gesture || (e.button ?? 0) !== 0) return;
    if (!this.customStacking) this.bringToFront();
    let part: Gesture["part"] | undefined;
    if (!this.disableMove) {
      for (let n: Node | null = e.target; n && n !== this; n = n.parent) {
        if (n === this.header) part = "move";
      }
    }
    for (const [edge, grip] of this.#grips) {
      if (e.target === grip) part = edge;
    }
    if (!part || !(e.target instanceof UIWidget)) return;
    this.#gesture = {
      id: e.pointerId,
      handle: part === "move" ? this.header : e.target,
      part,
      startX: e.ndcX,
      startY: e.ndcY,
      x: this.x,
      y: this.y,
      width: this.measuredWidth,
      height: this.measuredHeight,
    };
    this.#capture?.setPointerCapture(this.#gesture.handle, e.pointerId);
    this.notifyContentChange();
  }

  #drag(e: ScenePointerEvent): void {
    const drag = this.#gesture;
    if (!drag || e.pointerId !== drag.id) return;
    if (!this.#active()) return this.#release();
    // A captured move carries NDC but has no world-space pick point.
    const parent = this.parent instanceof UIWidget ? this.parent : null;
    const w = this.#viewport?.width ?? parent?.measuredWidth ?? drag.width;
    const h = this.#viewport?.height ?? parent?.measuredHeight ?? drag.height;
    const dx = ((e.ndcX - drag.startX) * w) / 2;
    const dy = ((drag.startY - e.ndcY) * h) / 2;
    const edge = drag.part;
    if (edge === "move") return this.moveTo(drag.x + dx, drag.y + dy);
    const left = edge.includes("left");
    const top = edge.includes("top");
    this.#size(
      drag.width + (left ? -dx : edge.includes("right") ? dx : 0),
      drag.height + (top ? -dy : edge.includes("bottom") ? dy : 0),
    );
    this.offset.set(
      left ? drag.x + drag.width - this.width! : drag.x,
      top ? drag.y + drag.height - this.height! : drag.y,
    );
    this.#place();
  }

  #end(e: ScenePointerEvent): void {
    const drag = this.#gesture;
    if (!drag || e.pointerId !== drag.id) return;
    if (e.type === "pointercancel") {
      this.offset.set(drag.x, drag.y);
      this.#size(drag.width, drag.height);
      this.#place();
    }
    this.#release();
  }

  #release(): void {
    const drag = this.#gesture;
    if (!drag) return;
    this.#gesture = null;
    this.#capture?.releasePointerCapture(drag.id);
    // A cancelled gesture gets no pointerup to clear the pressed state.
    if (drag.handle.pressed) {
      drag.handle.interactive = false;
      drag.handle.interactive = true;
    }
    this.notifyContentChange();
  }

  #key(e: SceneKeyEvent): void {
    const { alt, ctrl, meta } = e.modifiers;
    if (!this.#active() || e.defaultPrevented || alt || ctrl || meta) return;
    if (e.key === "Escape") {
      this.close();
    } else {
      if (e.target !== this.header) return;
      const dx = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
      const dy = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0;
      if (!dx && !dy) return;
      if (e.modifiers.shift) {
        if (this.disableResize) return;
        this.resizeTo(this.measuredWidth + dx, this.measuredHeight + dy);
      } else {
        if (this.disableMove) return;
        this.moveTo(this.x + dx, this.y + dy);
      }
    }
    e.preventDefault();
  }

  /** Release capture and owned controls. Application widgets remain usable. */
  override dispose(): void {
    if (this.disposed) return;
    this.#hide();
    for (const grip of this.#grips.values()) grip.dispose();
    this.header.dispose();
    this.closeButton.dispose();
    this.content.dispose();
    super.dispose();
  }
}
