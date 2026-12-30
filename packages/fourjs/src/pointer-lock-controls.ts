import { EventEmitter } from "@fourjs/core";
import { Euler, Vector3 } from "@fourjs/math";
import type { Camera } from "@fourjs/scene";

/** Browser element and owner-document operations used for relative mouse input. */
export interface PointerLockSurface {
  readonly ownerDocument: EventTarget & {
    readonly pointerLockElement: unknown;
    exitPointerLock(): void;
  };
  requestPointerLock(options: {
    unadjustedMovement: boolean;
  }): void | Promise<void>;
}

/** Mouse-look and ground-plane movement for a native camera, with browser pointer-lock ownership. */
export class PointerLockControls extends EventEmitter<{
  change: void;
  lock: void;
  unlock: void;
  error: void;
}> {
  /** Disable mouse input and programmatic movement while keeping the event connection. */
  enabled = true;
  /** Angular speed multiplier. One mouse count rotates by 0.002 radians at speed one. */
  pointerSpeed = 1;
  /** Smallest polar angle in radians, measured from upright. */
  minPolarAngle = 0;
  /** Largest polar angle in radians, measured from upright. */
  maxPolarAngle = Math.PI;
  readonly #angles = new Euler(0, 0, 0, "YXZ");
  /** Parent-space up direction defining the plane of forward movement. */
  readonly movementUp = new Vector3(0, 1, 0);
  readonly #right = new Vector3();
  #surface?: PointerLockSurface;
  #locked = false;
  constructor(
    readonly camera: Camera,
    surface?: PointerLockSurface,
  ) {
    super();
    if (surface) this.connect(surface);
  }
  /** Whether the browser currently gives this controller relative mouse input. */
  get isLocked(): boolean {
    return this.#locked;
  }

  /** Connects to the element's owner document and tracks lock changes, including browser exits. */
  connect(surface: PointerLockSurface): void {
    if (this.#surface === surface) return;
    this.disconnect();
    this.#surface = surface;
    const doc = surface.ownerDocument;
    doc.addEventListener("mousemove", this.#mouse);
    doc.addEventListener("pointerlockchange", this.#sync);
    doc.addEventListener("pointerlockerror", this.#error);
    this.#sync();
  }
  /** Detaches all browser listeners and releases a lock held by the connected element. */
  disconnect(): void {
    const surface = this.#surface;
    if (!surface) return;
    const doc = surface.ownerDocument;
    doc.removeEventListener("mousemove", this.#mouse);
    doc.removeEventListener("pointerlockchange", this.#sync);
    doc.removeEventListener("pointerlockerror", this.#error);
    this.#surface = undefined;
    if (doc.pointerLockElement === surface) doc.exitPointerLock();
    this.#sync();
  }
  /** Requests a browser lock from a user gesture. Set raw to request unadjusted mouse deltas. */
  async lock(raw = false): Promise<void> {
    const surface = this.#surface;
    if (!surface) throw new Error("Connect a pointer-lock surface first.");
    await surface.requestPointerLock({ unadjustedMovement: raw });
    // The host may have closed the view while the browser was asking for
    // permission. Never leave that detached surface holding the mouse.
    if (
      this.#surface !== surface &&
      surface.ownerDocument.pointerLockElement === surface
    )
      surface.ownerDocument.exitPointerLock();
  }
  /** Releases this surface's pointer lock. */
  unlock(): void {
    const surface = this.#surface;
    if (surface && surface.ownerDocument.pointerLockElement === surface)
      surface.ownerDocument.exitPointerLock();
  }
  /** Writes the camera's forward direction in its parent's coordinates. */
  getDirection(out: Vector3): Vector3 {
    return out.set(0, 0, -1).applyQuaternion(this.camera.rotation);
  }
  #rightAxis(): Vector3 {
    const transform = this.camera.transform;
    transform.updateLocalMatrix();
    return this.#right.setFromMatrixColumn(transform.localMatrix, 0);
  }
  /** Moves along the camera heading in the plane perpendicular to movementUp. */
  moveForward(distance: number): void {
    if (!this.enabled) return;
    const right = this.#rightAxis();
    this.camera.position.addScaled(
      right.crossVectors(this.movementUp, right),
      distance,
    );
  }
  /** Moves along the camera's local right axis with its authored scale. */
  moveRight(distance: number): void {
    if (this.enabled)
      this.camera.position.addScaled(this.#rightAxis(), distance);
  }
  /** Removes browser hooks and application listeners. */
  dispose(): void {
    this.disconnect();
    this.removeAllListeners();
  }

  readonly #mouse = (event: Event): void => {
    if (!this.enabled || !this.#locked) return;
    const { movementX, movementY } = event as Event & {
      movementX: number;
      movementY: number;
    };
    const angles = this.#angles.setFromQuaternion(this.camera.rotation);
    angles.y -= movementX * 0.002 * this.pointerSpeed;
    angles.x = Math.max(
      Math.PI / 2 - this.maxPolarAngle,
      Math.min(
        Math.PI / 2 - this.minPolarAngle,
        angles.x - movementY * 0.002 * this.pointerSpeed,
      ),
    );
    this.camera.rotation.setFromEuler(angles);
    this.emit("change", undefined);
  };
  readonly #sync = (): void => {
    const surface = this.#surface;
    const locked =
      surface !== undefined &&
      surface.ownerDocument.pointerLockElement === surface;
    if (locked === this.#locked) return;
    this.#locked = locked;
    this.emit(locked ? "lock" : "unlock", undefined);
  };
  readonly #error = (): void => {
    this.emit("error", undefined);
  };
}
