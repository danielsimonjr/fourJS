import {
  PointerLockControls as NativeLock,
  type PointerLockSurface,
} from "../../../pointer-lock-controls.js";
import type { Camera } from "../../cameras.js";
import { Controls } from "../../controls.js";
import type { Vector3 } from "../../math.js";
import { forward } from "./navigation.js";

type Surface = EventTarget & PointerLockSurface;

/** Camera mouse look with browser-owned pointer lock and ground-plane movement. */
export class PointerLockControls extends Controls<Camera> {
  declare domElement: Surface | null;
  declare pointerSpeed: number;
  declare minPolarAngle: number;
  declare maxPolarAngle: number;
  readonly #driver: NativeLock;

  constructor(camera: Camera, domElement: Surface | null = null) {
    super(camera);
    this.#driver = new NativeLock(camera.native);
    forward(
      this,
      this.#driver,
      "enabled",
      "pointerSpeed",
      "minPolarAngle",
      "maxPolarAngle",
    );
    if (domElement) this.connect(domElement);
  }
  get isLocked() {
    return this.#driver.isLocked;
  }
  override connect(element: Surface) {
    super.connect(element);
    for (const type of ["change", "lock", "unlock", "error"] as const)
      this.#driver.on(type, () => this.dispatchEvent({ type }));
    this.#driver.connect(element);
  }
  override disconnect() {
    this.#driver.dispose();
  }
  override dispose() {
    this.disconnect();
  }
  /** Call directly from a trusted user gesture. The browser may reject the request. */
  lock(unadjustedMovement = false) {
    return this.#driver.lock(unadjustedMovement);
  }
  unlock() {
    this.#driver.unlock();
  }
  getDirection(target: Vector3) {
    this.#driver.getDirection(target);
    return target;
  }
  moveForward(distance: number) {
    this.#driver.movementUp.copy(this.object.up);
    this.#driver.moveForward(distance);
  }
  moveRight(distance: number) {
    this.#driver.moveRight(distance);
  }
}
