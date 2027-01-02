import { Vector2 } from "../../math.js";

interface MarqueeElement {
  classList: { add(name: string): void };
  style: Record<string, string>;
  parentElement: { removeChild(child: unknown): void } | null;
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
    renderer.domElement.addEventListener("pointerup", this.#onPointerUp);
    renderer.domElement.addEventListener("pointercancel", this.#onPointerUp);
  }

  onSelectStart(event: MarqueePointerEvent): void {
    this.element.style.display = "none";
    this.renderer.domElement.parentElement?.appendChild(this.element);
    this.element.style.left = `${event.clientX}px`;
    this.element.style.top = `${event.clientY}px`;
    this.element.style.width = "0px";
    this.element.style.height = "0px";
    this.startPoint.x = event.clientX;
    this.startPoint.y = event.clientY;
  }

  onSelectMove(event: MarqueePointerEvent): void {
    this.element.style.display = "block";
    this.pointBottomRight.x = Math.max(this.startPoint.x, event.clientX);
    this.pointBottomRight.y = Math.max(this.startPoint.y, event.clientY);
    this.pointTopLeft.x = Math.min(this.startPoint.x, event.clientX);
    this.pointTopLeft.y = Math.min(this.startPoint.y, event.clientY);
    this.element.style.left = `${this.pointTopLeft.x}px`;
    this.element.style.top = `${this.pointTopLeft.y}px`;
    this.element.style.width = `${this.pointBottomRight.x - this.pointTopLeft.x}px`;
    this.element.style.height = `${this.pointBottomRight.y - this.pointTopLeft.y}px`;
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
    this.renderer.domElement.removeEventListener(
      "pointerup",
      this.#onPointerUp,
    );
    this.renderer.domElement.removeEventListener(
      "pointercancel",
      this.#onPointerUp,
    );
  }
}

export { CompatSelectionHelper as SelectionHelper };
