import { EventEmitter } from "@fourjs/core";
import { Quaternion, Vector3 } from "@fourjs/math";
import type { Node } from "@fourjs/scene";

interface FlightKey {
  readonly code: string;
  readonly altKey: boolean;
}
interface FlightPointer {
  readonly clientX: number;
  readonly clientY: number;
  readonly button: number;
  readonly pointerId: number;
}
type PointerAction =
  "pointerdown" | "pointerup" | "pointermove" | "pointercancel";
interface Source<K extends string, E> {
  addEventListener(type: K, listener: (event: E) => void): void;
  removeEventListener(type: K, listener: (event: E) => void): void;
}
/** Keyboard event source, normally the window owning the viewport. */
export type FlightKeyboard = Source<"keydown" | "keyup", FlightKey> &
  Source<"blur", unknown>;
/** A pointer surface measured in viewport-relative CSS pixels. */
export type FlightSurface = Source<PointerAction, FlightPointer> &
  Source<"contextmenu", { preventDefault(): void }> & {
    readonly style?: { touchAction: string };
    setPointerCapture?(id: number): void;
    hasPointerCapture?(id: number): boolean;
    releasePointerCapture?(id: number): void;
    getBoundingClientRect(): {
      left: number;
      top: number;
      width: number;
      height: number;
    };
  };
/** Six-axis flight in object-local coordinates. Call update with elapsed seconds under manual transform authority. */
export class FlyControls extends EventEmitter<{ change: void }> {
  /** Local units per second on each active axis. */
  movementSpeed = 1;
  /** Scale for the incremental pitch, yaw and roll quaternion. */
  rollSpeed = 0.005;
  /** Steer only while dragging instead of continuously from the pointer position. */
  dragToLook = false;
  /** Move forward when no backward input is held. */
  autoForward = false;
  /** Whether input may drive the transform. */
  enabled = true;
  readonly #values: Record<string, number> = {
    KeyD: 0,
    KeyA: 0,
    KeyR: 0,
    KeyF: 0,
    KeyS: 0,
    KeyW: 0,
    ArrowUp: 0,
    ArrowDown: 0,
    ArrowLeft: 0,
    ArrowRight: 0,
    KeyQ: 0,
    KeyE: 0,
  };
  readonly #drags = new Set<number>();
  readonly #move = new Vector3();
  readonly #turn = new Quaternion();
  #disconnect?: () => void;
  readonly #lastPosition = new Vector3();
  readonly #lastRotation = new Quaternion();
  constructor(readonly object: Node) {
    super();
  }

  /** Feed physical key codes directly for headless input or deterministic replay. */
  key(code: string, pressed: boolean): void {
    if ((this.enabled || !pressed) && Object.hasOwn(this.#values, code))
      this.#values[code] = Number(pressed);
  }

  /** Attaches browser inputs. Drag capture keeps release events on the surface outside its bounds. */
  connect(surface: FlightSurface, keyboard: FlightKeyboard): void {
    this.disconnect();
    const keyDown = (e: FlightKey) => {
      if (!e.altKey) this.key(e.code, true);
    };
    const keyUp = (e: FlightKey) => this.key(e.code, false);
    const captures = new Set<number>();
    const release = (id: number) => {
      if (captures.delete(id) && surface.hasPointerCapture?.(id))
        surface.releasePointerCapture?.(id);
    };
    const reset = () => {
      for (const id of captures) release(id);
      this.#reset();
    };
    const down = (e: FlightPointer) => {
      if (!this.enabled) return;
      surface.setPointerCapture?.(e.pointerId);
      captures.add(e.pointerId);
      if (this.dragToLook) this.#drags.add(e.pointerId);
      else if (e.button === 0 || e.button === 2)
        this.key(e.button === 0 ? "KeyW" : "KeyS", true);
    };
    const up = (e: FlightPointer) => {
      release(e.pointerId);
      this.#drags.delete(e.pointerId);
      if (this.dragToLook) {
        this.#values.ArrowLeft = this.#values.ArrowDown = 0;
      } else if (e.button === 0 || e.button === 2)
        this.#values[e.button === 0 ? "KeyW" : "KeyS"] = 0;
    };
    const cancel = () => {
      for (const id of captures) release(id);
      this.#drags.clear();
      if (this.dragToLook) this.#values.ArrowDown = this.#values.ArrowLeft = 0;
      else this.#values.KeyS = this.#values.KeyW = 0;
    };
    const move = (e: FlightPointer) => {
      if (!this.enabled || (this.dragToLook && !this.#drags.has(e.pointerId)))
        return;
      const r = surface.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return;
      this.#values.ArrowLeft = 1 - (2 * (e.clientX - r.left)) / r.width;
      this.#values.ArrowDown = (2 * (e.clientY - r.top)) / r.height - 1;
    };
    const menu = (event: { preventDefault(): void }) => {
      if (this.enabled) event.preventDefault();
    };
    const originalTouchAction = surface.style?.touchAction;
    if (surface.style) surface.style.touchAction = "none";
    surface.addEventListener("contextmenu", menu);
    keyboard.addEventListener("keydown", keyDown);
    keyboard.addEventListener("keyup", keyUp);
    keyboard.addEventListener("blur", reset);
    surface.addEventListener("pointerdown", down);
    surface.addEventListener("pointerup", up);
    surface.addEventListener("pointercancel", cancel);
    surface.addEventListener("pointermove", move);
    this.#disconnect = () => {
      for (const id of captures) release(id);
      keyboard.removeEventListener("keydown", keyDown);
      keyboard.removeEventListener("keyup", keyUp);
      keyboard.removeEventListener("blur", reset);
      surface.removeEventListener("pointerdown", down);
      surface.removeEventListener("pointerup", up);
      surface.removeEventListener("pointercancel", cancel);
      surface.removeEventListener("pointermove", move);
      surface.removeEventListener("contextmenu", menu);
      if (surface.style && originalTouchAction !== undefined)
        surface.style.touchAction = originalTouchAction;
    };
  }
  /** Removes connected input listeners and clears held controls. */
  disconnect(): void {
    this.#disconnect?.();
    this.#disconnect = undefined;
    this.#reset();
  }
  #reset(): void {
    for (const code of Object.keys(this.#values)) this.#values[code] = 0;
    this.#drags.clear();
  }
  /** Detaches browser input. */
  dispose(): void {
    this.disconnect();
    this.removeAllListeners();
  }

  /** Translates along the current local axes, then composes pitch, yaw and roll in the same frame. */
  update(seconds: number): void {
    if (!this.enabled) return;
    const v = this.#values,
      rotation = this.object.transform.rotation;
    this.#move.set(
      v.KeyD - v.KeyA,
      v.KeyR - v.KeyF,
      v.KeyS - Number(!!v.KeyW || (this.autoForward && !v.KeyS)),
    );
    const distance = this.movementSpeed * seconds;
    if (distance && this.#move.lengthSq()) {
      this.object.position.addScaledVector(
        this.#move.applyQuaternion(rotation),
        distance,
      );
    }
    const speed = seconds * this.rollSpeed;
    this.#turn.set(
      (v.ArrowUp - v.ArrowDown) * speed,
      (v.ArrowLeft - v.ArrowRight) * speed,
      (v.KeyQ - v.KeyE) * speed,
      1,
    );
    if (this.#turn.x || this.#turn.y || this.#turn.z)
      rotation.multiply(this.#turn.normalize());
    if (
      this.#lastPosition.distanceToSquared(this.object.position) > 1e-6 ||
      8 * (1 - this.#lastRotation.dot(rotation)) > 1e-6
    ) {
      this.emit("change", undefined);
      this.#lastPosition.copy(this.object.position);
      this.#lastRotation.copy(rotation);
    }
  }
}
