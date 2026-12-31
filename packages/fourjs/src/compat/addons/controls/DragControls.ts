import type { Event as ControlEvent } from "../../events.js";
import { Controls } from "../../controls.js";
import type { Camera } from "../../cameras.js";
import { MOUSE, TOUCH } from "../../constants.js";
import { Plane, Quaternion, Vector2, Vector3 } from "../../math.js";
import type { Object3D } from "../../object3d.js";
import { Raycaster } from "../../raycaster.js";
import { type GestureElement, cursor } from "./gestures.js";

type PointerEvent = Event & {
  pointerId: number;
  pointerType: string;
  clientX: number;
  clientY: number;
  button: number;
  isPrimary?: boolean;
};

type DragEvent = "hoveron" | "hoveroff" | "dragstart" | "drag" | "dragend";
type ObjectListener = (event: ControlEvent & { object: Object3D }) => void;
type Listener = Parameters<Controls["addEventListener"]>[1];

/** Drag or rotate picked objects in the camera plane, retaining the point grabbed by the user. */
export class DragControls extends Controls<Camera> {
  declare domElement: GestureElement | null;
  recursive = true;
  transformGroup = false;
  rotateSpeed = 1;
  readonly raycaster = new Raycaster();
  readonly #plane = new Plane();
  readonly #position = new Vector3();
  readonly #offset = new Vector3();
  readonly #up = new Vector3();
  readonly #right = new Vector3();
  readonly #pointer = new Vector2();
  readonly #previous = new Vector2();
  #selected?: Object3D;
  #hovered?: Object3D;
  #id?: number;
  #cursor = "";
  #touchAction = "";
  constructor(
    public objects: Object3D[],
    camera: Camera,
    domElement: GestureElement | null = null,
  ) {
    super(camera);
    this.mouseButtons = { LEFT: MOUSE.PAN, MIDDLE: null, RIGHT: MOUSE.ROTATE };
    this.touches.ONE = TOUCH.PAN;
    if (domElement) this.connect(domElement);
  }
  /** Drag and hover events identify the affected scene object. */
  override addEventListener(type: DragEvent, listener: ObjectListener): void;
  override addEventListener(type: string, listener: Listener): void;
  override addEventListener(
    type: string,
    listener: ObjectListener | Listener,
  ): void {
    super.addEventListener(type, listener as Listener);
  }
  override removeEventListener(
    type: string,
    listener: ObjectListener | Listener,
  ) {
    super.removeEventListener(type, listener as Listener);
  }
  override connect(element: GestureElement) {
    super.connect(element);
    this.#touchAction = element.style.touchAction;
    this.#cursor = element.style.cursor ?? "";
    element.style.touchAction = "none";
    element.addEventListener("pointermove", this.#move);
    element.addEventListener("pointerdown", this.#down);
    element.addEventListener("pointerleave", this.#leave);
    element.addEventListener("contextmenu", this.#menu);
    for (const e of ["pointerup", "pointercancel", "lostpointercapture"])
      element.addEventListener(e, this.#release);
    element.ownerDocument?.defaultView?.addEventListener("blur", this.#clear);
  }
  override disconnect() {
    const element = this.domElement;
    if (!element) return;
    element.removeEventListener("pointermove", this.#move);
    element.removeEventListener("pointerdown", this.#down);
    element.removeEventListener("pointerleave", this.#leave);
    element.removeEventListener("contextmenu", this.#menu);
    for (const e of ["pointerup", "pointercancel", "lostpointercapture"])
      element.removeEventListener(e, this.#release);
    element.ownerDocument?.defaultView?.removeEventListener(
      "blur",
      this.#clear,
    );
    this.#clear();
    element.style.touchAction = this.#touchAction;
    element.style.cursor = this.#cursor;
    this.domElement = null;
  }
  override dispose() {
    this.disconnect();
  }
  #menu = (e: Event) => {
    if (this.enabled) e.preventDefault();
  };
  #pick() {
    const hit = this.raycaster.intersectObjects(
      this.objects,
      this.recursive,
    )[0];
    return hit && this.transformGroup && this.objects.length === 1
      ? this.objects[0]
      : hit?.object;
  }
  #project(event: PointerEvent) {
    if (!cursor(this.domElement!, event.clientX, event.clientY, this.#pointer))
      return false;
    this.object.updateWorldMatrix(true, false);
    this.raycaster.setFromCamera(this.#pointer, this.object);
    return true;
  }
  #down = (event: Event) => {
    const e = event as PointerEvent;
    if (!this.enabled || this.#selected || e.isPrimary === false) return;
    const action =
      e.pointerType === "touch"
        ? this.touches.ONE === TOUCH.PAN
          ? MOUSE.PAN
          : this.touches.ONE === TOUCH.ROTATE
            ? MOUSE.ROTATE
            : null
        : [
            this.mouseButtons.LEFT,
            this.mouseButtons.MIDDLE,
            this.mouseButtons.RIGHT,
          ][e.button];
    if ((action !== MOUSE.PAN && action !== MOUSE.ROTATE) || !this.#project(e))
      return;
    const object = this.#pick();
    if (!object) return;
    if (action === MOUSE.PAN) {
      this.#plane.setFromNormalAndCoplanarPoint(
        this.object.getWorldDirection(this.#up),
        object.getWorldPosition(this.#position),
      );
      if (!this.raycaster.ray.intersectPlane(this.#plane, this.#offset)) return;
      object.parent?.worldToLocal(this.#offset);
      this.#offset.sub(object.position);
    } else {
      const frame = this.object.getWorldQuaternion(new Quaternion());
      if (object.parent)
        frame.premultiply(
          object.parent.getWorldQuaternion(new Quaternion()).invert(),
        );
      this.#up.set(0, 1, 0).applyQuaternion(frame);
      this.#right.set(1, 0, 0).applyQuaternion(frame);
      this.#previous.copy(this.#pointer);
    }
    this.state = action;
    this.#id = e.pointerId;
    this.#selected = object;
    this.domElement!.style.cursor = "move";
    this.domElement!.setPointerCapture?.(e.pointerId);
    this.dispatchEvent({ type: "dragstart", object });
  };
  #move = (event: Event) => {
    const e = event as PointerEvent;
    if (
      !this.enabled ||
      e.isPrimary === false ||
      (this.#id !== undefined && this.#id !== e.pointerId) ||
      !this.#project(e)
    )
      return;
    const object = this.#selected;
    if (!object) {
      if (e.pointerType !== "touch") this.#hover(this.#pick());
      return;
    }
    if (this.state === MOUSE.PAN) {
      if (!this.raycaster.ray.intersectPlane(this.#plane, this.#position))
        return;
      object.parent?.worldToLocal(this.#position);
      object.position.copy(this.#position).sub(this.#offset);
    } else {
      object.rotateOnWorldAxis(
        this.#up,
        (this.#pointer.x - this.#previous.x) * this.rotateSpeed,
      );
      object.rotateOnWorldAxis(
        this.#right,
        (this.#previous.y - this.#pointer.y) * this.rotateSpeed,
      );
      this.#previous.copy(this.#pointer);
    }
    this.dispatchEvent({ type: "drag", object });
  };
  #hover(next?: Object3D) {
    if (this.#hovered === next) return;
    const previous = this.#hovered;
    this.#hovered = next;
    if (!this.#selected)
      this.domElement!.style.cursor = next ? "pointer" : this.#cursor;
    if (previous) this.dispatchEvent({ type: "hoveroff", object: previous });
    if (next) this.dispatchEvent({ type: "hoveron", object: next });
  }
  #leave = () => this.#hover();
  #release = (event: Event) => {
    if (this.#id === (event as PointerEvent).pointerId) this.#finish();
  };
  #finish() {
    const object = this.#selected,
      id = this.#id;
    if (!object || id === undefined) return;
    this.#selected = undefined;
    this.#id = undefined;
    this.state = -1;
    const element = this.domElement!;
    element.style.cursor = this.#hovered ? "pointer" : this.#cursor;
    if (element.hasPointerCapture?.(id) !== false)
      element.releasePointerCapture?.(id);
    this.dispatchEvent({ type: "dragend", object });
  }
  #clear = () => {
    this.#finish();
    this.#hover();
  };
}
