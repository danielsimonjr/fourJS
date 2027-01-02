import { Vector2 } from "../../math.js";

const dragEndEvents = [
  "pointerup",
  "pointercancel",
  "pointerleave",
  "lostpointercapture",
] as const;

interface MarqueeOffsetParent {
  readonly offsetWidth?: number;
  readonly offsetHeight?: number;
  readonly clientLeft: number;
  readonly clientTop: number;
  readonly scrollLeft: number;
  readonly scrollTop: number;
  getBoundingClientRect(): {
    left: number;
    top: number;
    width: number;
    height: number;
  };
}

interface MarqueeElement {
  classList: { add(name: string): void };
  style: Record<string, string>;
  parentElement: { removeChild(child: unknown): void } | null;
  offsetParent?: MarqueeOffsetParent | null;
}

interface MarqueeDomHost {
  parentElement: { appendChild(child: unknown): void } | null;
  ownerDocument?: { createElement(tag: string): MarqueeElement };
  addEventListener(
    type: string,
    listener: (event: MarqueePointerEvent) => void,
  ): void;
  removeEventListener(
    type: string,
    listener: (event: MarqueePointerEvent) => void,
  ): void;
}

interface MarqueePointerEvent {
  clientX: number;
  clientY: number;
}

/** DOM marquee overlay helper for {@link SelectionBox} pointer drags. */
class CompatSelectionHelper {
  readonly element: MarqueeElement;
  readonly renderer: { readonly domElement: MarqueeDomHost };
  readonly startPoint = new Vector2();
  readonly pointTopLeft = new Vector2();
  readonly pointBottomRight = new Vector2();
  isDown = false;
  enabled = true;

  readonly #onPointerDown: (event: MarqueePointerEvent) => void;
  readonly #onPointerMove: (event: MarqueePointerEvent) => void;
  readonly #onPointerUp: () => void;

  constructor(
    renderer: { readonly domElement: MarqueeDomHost },
    cssClassName: string,
  ) {
    this.renderer = renderer;
    const doc =
      renderer.domElement.ownerDocument ??
      (
        globalThis as unknown as {
          document?: { createElement(tag: string): MarqueeElement };
        }
      ).document;
    if (!doc) throw new Error("SelectionHelper requires a DOM document.");
    this.element = doc.createElement("div");
    this.element.classList.add(cssClassName);
    this.element.style.pointerEvents = "none";

    this.#onPointerDown = (event) => {
      if (!this.enabled) return;
      this.isDown = true;
      this.onSelectStart(event);
    };
    this.#onPointerMove = (event) => {
      if (this.isDown) this.onSelectMove(event);
    };
    this.#onPointerUp = () => {
      this.isDown = false;
      this.onSelectOver();
    };
    renderer.domElement.addEventListener("pointerdown", this.#onPointerDown);
    renderer.domElement.addEventListener("pointermove", this.#onPointerMove);
    for (const event of dragEndEvents)
      renderer.domElement.addEventListener(event, this.#onPointerUp);
  }

  onSelectStart(event: MarqueePointerEvent): void {
    this.renderer.domElement.parentElement?.appendChild(this.element);
    this.startPoint.set(event.clientX, event.clientY);
    this.pointTopLeft.copy(this.startPoint);
    this.pointBottomRight.copy(this.startPoint);
    this.element.style.display = "block";
    this.#positionOverlay();
    this.element.style.display = "none";
  }

  onSelectMove(event: MarqueePointerEvent): void {
    this.element.style.display = "block";
    this.pointBottomRight.x = Math.max(this.startPoint.x, event.clientX);
    this.pointBottomRight.y = Math.max(this.startPoint.y, event.clientY);
    this.pointTopLeft.x = Math.min(this.startPoint.x, event.clientX);
    this.pointTopLeft.y = Math.min(this.startPoint.y, event.clientY);
    this.#positionOverlay();
  }

  #positionOverlay(): void {
    const parent = this.element.offsetParent;
    const bounds = parent?.getBoundingClientRect();
    const scaleX =
      bounds?.width && parent?.offsetWidth
        ? bounds.width / parent.offsetWidth
        : 1;
    const scaleY =
      bounds?.height && parent?.offsetHeight
        ? bounds.height / parent.offsetHeight
        : 1;
    const left = (this.pointTopLeft.x - (bounds?.left ?? 0)) / scaleX;
    const top = (this.pointTopLeft.y - (bounds?.top ?? 0)) / scaleY;
    this.element.style.left = `${left + (parent ? parent.scrollLeft - parent.clientLeft : 0)}px`;
    this.element.style.top = `${top + (parent ? parent.scrollTop - parent.clientTop : 0)}px`;
    this.element.style.width = `${(this.pointBottomRight.x - this.pointTopLeft.x) / scaleX}px`;
    this.element.style.height = `${(this.pointBottomRight.y - this.pointTopLeft.y) / scaleY}px`;
  }

  onSelectOver(): void {
    this.element.parentElement?.removeChild(this.element);
  }

  dispose(): void {
    this.#onPointerUp();
    this.renderer.domElement.removeEventListener(
      "pointerdown",
      this.#onPointerDown,
    );
    this.renderer.domElement.removeEventListener(
      "pointermove",
      this.#onPointerMove,
    );
    for (const event of dragEndEvents)
      this.renderer.domElement.removeEventListener(event, this.#onPointerUp);
  }
}

export { CompatSelectionHelper as SelectionHelper };
