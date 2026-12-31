import type { MapControlSurface } from "../../../map-controls.js";
import type { PerspectiveCamera, OrthographicCamera } from "../../cameras.js";
import { Controls } from "../../controls.js";
import { Quaternion, Vector3, type Vector2 } from "../../math.js";

/** Mouse modifiers shared by wheel and pointer gestures. */
export type ModifiedEvent = Event & {
  ctrlKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
};
type PointerEvent = Event & { pointerId: number };

/** Pointer surface in CSS pixels, optionally hosted by another document. */
export interface GestureElement extends MapControlSurface {
  readonly ownerDocument?: EventTarget & {
    readonly defaultView?: EventTarget | null;
  };
  style: { touchAction: string; cursor?: string };
  releasePointerCapture?(id: number): void;
  hasPointerCapture?(id: number): boolean;
}

/** Resolve a client point against the latest layout, ignoring hidden canvases. */
export function cursor(
  element: GestureElement,
  x: number,
  y: number,
  out: Vector2,
) {
  const { left, top, width, height } = element.getBoundingClientRect();
  if (!(width > 0 && height > 0)) return false;
  out.set(((x - left) * 2) / width - 1, 1 - ((y - top) * 2) / height);
  return true;
}

/** A perspective or orthographic orbit lens. */
export type Lens = PerspectiveCamera | OrthographicCamera;

/** Track real captures accepted by native gestures and report camera changes to the application. */
export abstract class BallControls<
  TKeys = Record<string, string | number>,
> extends Controls<Lens, TKeys> {
  declare domElement: GestureElement | null;
  target = new Vector3();
  readonly #lastPosition = new Vector3();
  readonly #lastTarget = new Vector3();
  readonly #lastOrientation = new Quaternion();
  readonly #captured = new Set<number>();
  #zoom = 0;
  #fov = 0;
  protected abstract attach(
    surface: MapControlSurface,
    keyboard: EventTarget,
  ): void;
  protected abstract detach(): void;
  protected abstract prepare(event: ModifiedEvent): void;
  protected abstract moved(): void;
  protected abstract wheelEnabled(event: ModifiedEvent): boolean;
  protected changed(force = false) {
    const { position, quaternion, zoom } = this.object;
    const fov = "fov" in this.object ? this.object.fov : 0;
    if (
      force ||
      this.#zoom !== zoom ||
      this.#fov !== fov ||
      this.#lastPosition.distanceToSquared(position) > 1e-12 ||
      this.#lastTarget.distanceToSquared(this.target) > 1e-12 ||
      this.#lastOrientation.angleTo(quaternion) > 1e-6
    ) {
      this.#lastPosition.copy(position);
      this.#lastTarget.copy(this.target);
      this.#lastOrientation.copy(quaternion);
      this.#zoom = zoom;
      this.#fov = fov;
      this.dispatchEvent({ type: "change" });
    }
  }
  override connect(element: GestureElement) {
    super.connect(element);
    const keyboard =
      element.ownerDocument?.defaultView ?? element.ownerDocument ?? element;
    element.addEventListener("pointerdown", this.#before);
    element.addEventListener("wheel", this.#wheel, { passive: false });
    this.attach(
      {
        style: element.style,
        ownerDocument: element.ownerDocument,
        getBoundingClientRect: () => element.getBoundingClientRect(),
        addEventListener: (...args) => element.addEventListener(...args),
        removeEventListener: (...args) => element.removeEventListener(...args),
        dispatchEvent: (e) => element.dispatchEvent(e),
        setPointerCapture: (id) => {
          element.setPointerCapture?.(id);
          this.#captured.add(id);
          if (this.#captured.size === 1) this.dispatchEvent({ type: "start" });
        },
      },
      keyboard,
    );
    element.addEventListener("pointermove", this.#move);
    element.addEventListener("pointerup", this.#up);
    element.addEventListener("pointercancel", this.#up);
    element.addEventListener("lostpointercapture", this.#lost);
    element.addEventListener("wheel", this.#after, { passive: true });
    keyboard.addEventListener("blur", this.#blur);
  }
  override disconnect() {
    const element = this.domElement;
    this.detach();
    if (!element) return;
    this.domElement = null;
    element.removeEventListener("pointerdown", this.#before);
    element.removeEventListener("pointermove", this.#move);
    element.removeEventListener("pointerup", this.#up);
    element.removeEventListener("pointercancel", this.#up);
    element.removeEventListener("lostpointercapture", this.#lost);
    element.removeEventListener("wheel", this.#wheel);
    element.removeEventListener("wheel", this.#after);
    (
      element.ownerDocument?.defaultView ??
      element.ownerDocument ??
      element
    ).removeEventListener("blur", this.#blur);
    const ids = Array.from(this.#captured);
    this.#captured.clear();
    this.state = -1;
    for (const id of ids) this.#release(element, id);
    if (ids.length) this.dispatchEvent({ type: "end" });
  }
  #release(element: GestureElement, id: number) {
    if (element.hasPointerCapture?.(id) !== false)
      element.releasePointerCapture?.(id);
  }
  #before = (e: Event) => {
    if (this.enabled) this.prepare(e);
  };
  #move = () => {
    if (this.#captured.size && this.enabled) this.moved();
  };
  #up = (e: Event) => {
    const id = (e as PointerEvent).pointerId;
    if (!this.#captured.delete(id)) return;
    this.#release(this.domElement!, id);
    if (e.type === "pointercancel" && this.#captured.size) {
      this.#blur();
      return;
    }
    this.moved();
    if (!this.#captured.size) {
      this.state = -1;
      this.dispatchEvent({ type: "end" });
    }
  };
  #lost = (e: Event) => {
    if (this.#captured.has((e as PointerEvent).pointerId)) this.#blur();
  };
  #blur = () => {
    if (this.domElement) this.connect(this.domElement);
  };
  #wheel = (e: Event) => {
    if (!this.enabled || !this.wheelEnabled(e)) return;
    this.prepare(e);
    this.dispatchEvent({ type: "start" });
  };
  #after = (e: Event) => {
    if (!this.enabled || !this.wheelEnabled(e)) return;
    this.moved();
    this.dispatchEvent({ type: "end" });
  };
  override dispose() {
    this.disconnect();
  }
}
