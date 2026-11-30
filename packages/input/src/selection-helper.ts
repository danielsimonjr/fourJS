import type { PointerSurface, SurfacePointerEvent } from "./pointer-input.js";
import type { SelectionRectangle } from "./rectangle-selection.js";

/** DOM operations used to display the drag marquee. */
export interface SelectionElement {
  classList: { add(name: string): void };
  style: Record<
    | "position"
    | "pointerEvents"
    | "display"
    | "left"
    | "top"
    | "width"
    | "height",
    string
  >;
  remove(): void;
}

/** Canvas and owner document used for pointer capture and the selection overlay. */
export interface SelectionSurface<
  E extends SelectionElement,
> extends PointerSurface {
  ownerDocument: { createElement(tag: "div"): E };
  parentElement: { append(...elements: unknown[]): void } | null;
  setPointerCapture?(id: number): void;
  hasPointerCapture?(id: number): boolean;
  releasePointerCapture?(id: number): void;
}

/** Shows a viewport-aligned drag marquee. Completed rectangles can be passed directly to selectRectangle. */
export class SelectionHelper<E extends SelectionElement = SelectionElement> {
  readonly element: E;
  #enabled = true;
  #pointer?: number;
  #x = 0;
  #y = 0;
  constructor(
    private readonly surface: SelectionSurface<E>,
    cssClassName: string,
    private readonly onSelect?: (rectangle: SelectionRectangle) => void,
  ) {
    this.element = surface.ownerDocument.createElement("div");
    this.element.classList.add(cssClassName);
    this.element.style.pointerEvents = "none";
    this.element.style.position = "fixed";
    for (const [type, listener] of this.#listeners)
      surface.addEventListener(type, listener);
  }
  /** Whether the helper is tracking a drag. */
  get isDown() {
    return this.#pointer !== undefined;
  }
  /** Disabling the helper cancels an active drag. */
  get enabled() {
    return this.#enabled;
  }
  set enabled(value: boolean) {
    this.#enabled = value;
    if (!value) this.#clear();
  }
  #down = (e: SurfacePointerEvent) => {
    if (!this.#enabled || this.isDown || !this.surface.parentElement) return;
    this.#pointer = e.pointerId;
    this.#x = e.clientX;
    this.#y = e.clientY;
    this.surface.parentElement.append(this.element);
    this.#update(e, "none");
    this.surface.setPointerCapture?.(e.pointerId);
  };
  #update(e: SurfacePointerEvent, display: string) {
    const style = this.element.style;
    style.display = display;
    style.left = Math.min(this.#x, e.clientX) + "px";
    style.top = Math.min(this.#y, e.clientY) + "px";
    style.width = Math.abs(this.#x - e.clientX) + "px";
    style.height = Math.abs(this.#y - e.clientY) + "px";
  }
  #move = (e: SurfacePointerEvent) => {
    if (this.#pointer === e.pointerId) this.#update(e, "block");
  };
  #up = (e: SurfacePointerEvent) => {
    if (this.#pointer !== e.pointerId) return;
    this.#clear();
    const { left, top, width, height } = this.surface.getBoundingClientRect();
    if (width > 0 && height > 0)
      this.onSelect?.({
        x1: (2 * (this.#x - left)) / width - 1,
        y1: 1 - (2 * (this.#y - top)) / height,
        x2: (2 * (e.clientX - left)) / width - 1,
        y2: 1 - (2 * (e.clientY - top)) / height,
      });
  };
  #cancel = (e: SurfacePointerEvent) => {
    if (this.#pointer === e.pointerId) this.#clear();
  };
  #clear() {
    const id = this.#pointer;
    this.#pointer = undefined;
    this.element.remove();
    if (id !== undefined && this.surface.hasPointerCapture?.(id))
      this.surface.releasePointerCapture?.(id);
  }
  #listeners = [
    ["pointerdown", this.#down],
    ["pointermove", this.#move],
    ["pointerup", this.#up],
    ["pointercancel", this.#cancel],
    ["lostpointercapture", this.#cancel],
  ] as const;
  /** Releases captured input and removes the element and event listeners. */
  dispose() {
    for (const [type, listener] of this.#listeners)
      this.surface.removeEventListener(type, listener);
    this.#clear();
  }
}
