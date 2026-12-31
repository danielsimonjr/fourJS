import { Vector3 } from "@fourjs/math";
import type { Camera } from "@fourjs/scene";

type Pointer = Event & {
  pointerId: number;
  pointerType: string;
  button: number;
  pageX: number;
  pageY: number;
};
/** Unlocked pointer viewport and its document event source. */
export interface FirstPersonSurface extends EventTarget {
  readonly ownerDocument: EventTarget;
  style: { touchAction: string };
  focus?(): void;
  setPointerCapture?(id: number): void;
  hasPointerCapture?(id: number): boolean;
  releasePointerCapture?(id: number): void;
}
const radians = Math.PI / 180;
const codes: Readonly<Record<string, string>> = {
  KeyW: "forward",
  ArrowUp: "forward",
  KeyS: "backward",
  ArrowDown: "backward",
  KeyA: "left",
  ArrowLeft: "left",
  KeyD: "right",
  ArrowRight: "right",
  KeyR: "up",
  KeyF: "down",
};
/** Unlocked first-person navigation with yaw-relative keyboard travel, pointer-directed travel and damped look. */
export class FirstPersonControls {
  enabled = true;
  movementSpeed = 1;
  lookSpeed = 0.005;
  dampingFactor = 0.1;
  lookVertical = true;
  autoForward = false;
  heightSpeed = false;
  heightMin = 0;
  heightMax = 1;
  heightCoef = 1;
  constrainVertical = false;
  verticalMin = 0;
  verticalMax = Math.PI;
  #lon = 0;
  #lat = 0;
  #yawSpeed = 0;
  #pitchSpeed = 0;
  readonly #keys = new Set<string>();
  readonly #pointers = new Set<number>();
  #forward = false;
  #back = false;
  #x = 0;
  #y = 0;
  #downX = 0;
  #downY = 0;
  readonly #velocity = new Vector3();
  readonly #desired = new Vector3();
  readonly #direction = new Vector3();
  #surface?: FirstPersonSurface;
  #keysTarget?: EventTarget;
  #savedTouch = "";
  constructor(readonly camera: Camera) {
    this.#sync();
  }
  /** True while a pointer is held on the viewport. */
  get mouseDragOn() {
    return this.#pointers.size > 0;
  }
  /** Aim the camera and synchronize longitude and latitude to its orientation. */
  lookAt(point: Vector3) {
    this.camera.lookAt(point);
    this.#sync();
    return this;
  }
  #sync() {
    const d = this.#direction
      .set(0, 0, -1)
      .applyQuaternion(this.camera.rotation);
    this.#lon = Math.atan2(d.x, d.z);
    this.#lat = Math.asin(Math.min(1, Math.max(-1, d.y)));
  }
  /** Connects pointer input to the viewport and physical keyboard input to the supplied window. */
  connect(surface: FirstPersonSurface, keyboard: EventTarget) {
    this.disconnect();
    this.#surface = surface;
    this.#keysTarget = keyboard;
    this.#savedTouch = surface.style.touchAction;
    surface.style.touchAction = "none";
    keyboard.addEventListener("keydown", this.#key);
    keyboard.addEventListener("keyup", this.#key);
    keyboard.addEventListener("blur", this.#reset);
    surface.addEventListener("pointerdown", this.#down);
    surface.addEventListener("contextmenu", this.#menu);
    surface.ownerDocument.addEventListener("pointermove", this.#move);
    surface.ownerDocument.addEventListener("pointerup", this.#up);
    surface.ownerDocument.addEventListener("pointercancel", this.#up);
  }
  /** Removes input listeners and clears held inputs and residual velocity. */
  disconnect() {
    const surface = this.#surface;
    if (!surface) return;
    const k = this.#keysTarget!;
    k.removeEventListener("keydown", this.#key);
    k.removeEventListener("keyup", this.#key);
    k.removeEventListener("blur", this.#reset);
    surface.removeEventListener("pointerdown", this.#down);
    surface.removeEventListener("contextmenu", this.#menu);
    surface.ownerDocument.removeEventListener("pointermove", this.#move);
    surface.ownerDocument.removeEventListener("pointerup", this.#up);
    surface.ownerDocument.removeEventListener("pointercancel", this.#up);
    surface.style.touchAction = this.#savedTouch;
    this.#reset();
    this.#surface = undefined;
    this.#keysTarget = undefined;
  }
  /** Releases the browser connection. */
  dispose() {
    this.disconnect();
  }
  #reset = () => {
    this.#keys.clear();
    const surface = this.#surface;
    for (const id of this.#pointers)
      if (surface?.hasPointerCapture?.(id)) surface.releasePointerCapture?.(id);
    this.#pointers.clear();
    this.#forward = this.#back = false;
    this.#x = this.#y = this.#yawSpeed = this.#pitchSpeed = 0;
    this.#velocity.set(0, 0, 0);
  };
  #key = (event: Event) => {
    const direction = codes[(event as Event & { code: string }).code];
    if (direction) {
      if (event.type === "keyup") this.#keys.delete(direction);
      else if (this.enabled) this.#keys.add(direction);
    }
  };
  #menu = (e: Event) => {
    if (this.enabled) e.preventDefault();
  };
  #down = (event: Event) => {
    if (!this.enabled) return;
    const e = event as Pointer;
    this.#surface!.focus?.();
    this.#surface!.setPointerCapture?.(e.pointerId);
    this.#pointers.add(e.pointerId);
    if (e.pointerType === "touch") {
      this.#forward = this.#pointers.size === 1;
      this.#back = !this.#forward;
    } else if (!this.#keys.has("forward") && !this.#keys.has("backward")) {
      if (e.button === 0) this.#forward = true;
      else if (e.button === 2) this.#back = true;
    }
    this.#downX = e.pageX;
    this.#downY = e.pageY;
    this.#x = this.#y = 0;
  };
  #move = (event: Event) => {
    const e = event as Pointer;
    if (this.mouseDragOn) {
      this.#x = e.pageX - this.#downX;
      this.#y = e.pageY - this.#downY;
    }
  };
  #up = (event: Event) => {
    const e = event as Pointer;
    if (!this.#pointers.delete(e.pointerId)) return;
    this.#surface!.releasePointerCapture?.(e.pointerId);
    if (e.pointerType === "touch") {
      this.#forward = this.#pointers.size === 1;
      this.#back = false;
    } else {
      if (e.button === 0 || event.type === "pointercancel")
        this.#forward = false;
      if (e.button === 2 || event.type === "pointercancel") this.#back = false;
    }
    this.#x = this.#y = 0;
  };
  /** Advances damped movement and angular velocity for an elapsed duration in seconds. */
  update(delta: number) {
    if (!this.enabled) return;
    const key = (s: string) => Number(this.#keys.has(s));
    let drive = key("forward") - key("backward");
    let lookDrive = Number(this.#forward) - Number(this.#back);
    if (!drive && !lookDrive && this.autoForward) lookDrive = 1;
    let strafe = key("right") - key("left"),
      climb = key("up") - key("down");
    const speed = this.movementSpeed,
      forward =
        speed +
        (this.heightSpeed
          ? (Math.min(
              this.heightMax,
              Math.max(this.heightMin, this.camera.position.y),
            ) -
              this.heightMin) *
            this.heightCoef
          : 0);
    const length = Math.max(1, Math.hypot(strafe, climb, drive));
    strafe *= speed / length;
    climb *= speed / length;
    drive *= (drive > 0 ? forward : speed) / length;
    const sin = Math.sin(this.#lon),
      cos = Math.cos(this.#lon);
    this.#desired.set(
      sin * drive - cos * strafe,
      climb,
      cos * drive + sin * strafe,
    );
    if (lookDrive)
      this.#desired.addScaled(
        this.#direction.set(0, 0, -1).applyQuaternion(this.camera.rotation),
        lookDrive * (lookDrive > 0 ? forward : speed),
      );
    this.#velocity.lerp(this.#desired, this.dampingFactor);
    this.camera.position.addScaled(this.#velocity, delta);
    const active = this.mouseDragOn,
      rate = active ? -this.lookSpeed * radians : 0,
      span = this.verticalMax - this.verticalMin;
    this.#yawSpeed += (this.#x * rate - this.#yawSpeed) * this.dampingFactor;
    const polarScale = this.constrainVertical
      ? span > 0
        ? Math.PI / span
        : 0
      : 1;
    this.#pitchSpeed +=
      ((this.lookVertical ? this.#y * rate * polarScale : 0) -
        this.#pitchSpeed) *
      this.dampingFactor;
    this.#lon += this.#yawSpeed * delta;
    this.#lat = Math.max(
      -85 * radians,
      Math.min(85 * radians, this.#lat + this.#pitchSpeed * delta),
    );
    let phi = Math.PI / 2 - this.#lat;
    if (this.constrainVertical) phi = this.verticalMin + (phi / Math.PI) * span;
    this.camera.lookAt(
      this.#direction
        .set(
          Math.sin(phi) * Math.sin(this.#lon),
          Math.cos(phi),
          Math.sin(phi) * Math.cos(this.#lon),
        )
        .add(this.camera.position),
    );
  }
}
