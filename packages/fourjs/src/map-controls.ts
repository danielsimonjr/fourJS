import { createPickRay } from "@fourjs/input";
import { Matrix4, Vector3 } from "@fourjs/math";
import { OrbitRig } from "@fourjs/motion";
import { OrthographicCamera, type PerspectiveCamera } from "@fourjs/scene";

type MouseAction = "pan" | "rotate" | "zoom";
type Point = { x: number; y: number };
type Pointer = Event & {
  pointerId: number;
  pointerType: string;
  clientX: number;
  clientY: number;
  button: number;
  ctrlKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
};
/** Pointer viewport in CSS pixels. Pointer capture retains active drags outside the element. */
export interface MapControlSurface extends EventTarget {
  getBoundingClientRect(): {
    left: number;
    top: number;
    width: number;
    height: number;
  };
  style: { touchAction: string };
  readonly ownerDocument?: EventTarget;
  setPointerCapture?(id: number): void;
}
/** Ground-plane navigation in the native Y-up world for perspective and orthographic cameras. */
export class MapControls {
  readonly target: Vector3;
  readonly rig: OrbitRig;
  enabled = true;
  enablePan = true;
  enableRotate = true;
  enableZoom = true;
  /** Rotate around the target while no pointer gesture is active. */
  autoRotate = false;
  /** Apply a fraction of accumulated angular and pan motion on each update. */
  enableDamping = false;
  dampingFactor = 0.05;
  #yawDelta = 0;
  #pitchDelta = 0;
  readonly #panOffset = new Vector3();
  /** Revolutions per minute when auto-rotation is enabled. */
  autoRotateSpeed = 2;
  /** Center of the spherical region in which the target can move. */
  readonly cursor = new Vector3();
  minTargetRadius = 0;
  maxTargetRadius = Infinity;
  /** Mouse actions in primary, middle and secondary button order. Null unbinds a button. */
  mouseButtons: [MouseAction | null, MouseAction | null, MouseAction | null] = [
    "pan",
    "zoom",
    "rotate",
  ];
  /** One-finger action and the action combined with a two-finger pinch. */
  touches: {
    one: "pan" | "rotate" | null;
    two: "zoom-pan" | "zoom-rotate" | null;
  } = { one: "pan", two: "zoom-rotate" };
  rotateSpeed = 1;
  panSpeed = 1;
  /** Pan distance in CSS pixels per arrow-key press. */
  keyPanSpeed = 7;
  /** Angular step per modified arrow press, in turns per viewport height. */
  keyRotateSpeed = 1;
  #keyboard?: EventTarget;
  readonly #savedTarget = new Vector3();
  readonly #savedPosition = new Vector3();
  #savedZoom = 1;
  zoomSpeed = 1;
  /** Move toward the wheel pointer, initial dolly pointer or live pinch midpoint. */
  zoomToCursor = false;
  /** Lower zoom factor for orthographic cameras. */
  minZoom = 0;
  /** Upper zoom factor for orthographic cameras. */
  maxZoom = Infinity;
  #zoomStart?: Point;
  #cursorScale = 1;
  readonly #cursorNdc = { x: 0, y: 0 };
  readonly #dollyDirection = new Vector3();
  screenSpacePanning = false;
  #surface?: MapControlSurface;
  #touchAction = "";
  #controlHeld = false;
  #pointers = new Map<number, Point>();
  #mode: "pan" | "rotate" | "zoom" = "pan";
  #anchor?: Vector3;
  readonly #matrix = new Matrix4();
  readonly #origin = new Vector3();
  readonly #direction = new Vector3();
  constructor(
    readonly camera: PerspectiveCamera | OrthographicCamera,
    target = new Vector3(),
    surface?: MapControlSurface,
  ) {
    this.target = target;
    const offset = this.#origin
      .setFromMatrixPosition(camera.getViewWorldMatrix(this.#matrix))
      .sub(target);
    const distance = offset.length();
    this.rig = new OrbitRig({
      target,
      distance: Math.max(1e-6, distance),
      minDistance: 1e-6,
      minPitch: -Math.PI / 2 + 1e-6,
      maxPitch: Math.PI / 2 - 1e-6,
      yaw: Math.atan2(offset.x, offset.z),
      pitch: distance ? Math.asin(offset.y / distance) : 0,
    });
    this.update();
    this.saveState();
    if (surface) this.connect(surface);
  }
  /** Saves the current target, camera position and zoom as the reset view. */
  saveState(): void {
    this.#savedTarget.copy(this.target);
    this.#savedPosition.setFromMatrixPosition(
      this.camera.getViewWorldMatrix(this.#matrix),
    );
    this.#savedZoom = this.camera.zoom;
  }
  /** Restores the initial or most recently saved view and ends the active gesture. */
  reset(): void {
    this.target.copy(this.#savedTarget);
    const offset = this.#origin.copy(this.#savedPosition).sub(this.target);
    const distance = offset.length();
    this.rig.distance = distance;
    this.rig.yaw = Math.atan2(offset.x, offset.z);
    this.rig.pitch = distance ? Math.asin(offset.y / distance) : 0;
    this.camera.zoom = this.#savedZoom;
    this.camera.updateProjectionMatrix(this.camera.projectionDepthRange);
    this.#anchor = undefined;
    this.#pointers.clear();
    this.update();
  }
  /** Advances idle rotation by elapsed seconds (one 60 Hz frame by default), constrains the target and applies the orbit. */
  update(deltaSeconds = 1 / 60) {
    if (this.autoRotate && this.#pointers.size === 0)
      this.#yawDelta -=
        ((2 * Math.PI) / 60) * this.autoRotateSpeed * deltaSeconds;
    const fraction = this.enableDamping ? this.dampingFactor : 1;
    this.rig.yaw += this.#yawDelta * fraction;
    this.rig.pitch += this.#pitchDelta * fraction;
    this.target.addScaled(this.#panOffset, fraction);
    this.#yawDelta *= 1 - fraction;
    this.#pitchDelta *= 1 - fraction;
    this.#panOffset.scale(1 - fraction);
    if (this.minTargetRadius !== 0 || this.maxTargetRadius !== Infinity)
      this.target
        .sub(this.cursor)
        .clampLength(this.minTargetRadius, this.maxTargetRadius)
        .add(this.cursor);
    this.rig.apply(this.camera);
    this.camera.lookAt(this.target);
    if (this.#cursorScale !== 1) this.#applyCursorZoom();
  }
  /** Adds mouse, wheel and multitouch navigation to one viewport. */
  connect(surface: MapControlSurface) {
    this.disconnect();
    this.#surface = surface;
    this.#touchAction = surface.style.touchAction;
    surface.style.touchAction = "none";
    surface.ownerDocument?.addEventListener("keydown", this.#key, true);
    surface.ownerDocument?.addEventListener("keyup", this.#key, true);
    surface.addEventListener("pointerdown", this.#down);
    surface.addEventListener("pointermove", this.#move);
    surface.addEventListener("pointerup", this.#up);
    surface.addEventListener("pointercancel", this.#up);
    surface.addEventListener("wheel", this.#wheel, { passive: false });
    surface.addEventListener("contextmenu", this.#prevent);
  }
  /** Removes listeners, resets active pointers and restores the viewport's touch behavior. */
  disconnect() {
    this.stopListenToKeyEvents();
    const s = this.#surface;
    if (!s) return;
    s.ownerDocument?.removeEventListener("keydown", this.#key, true);
    s.ownerDocument?.removeEventListener("keyup", this.#key, true);
    this.#controlHeld = false;
    s.removeEventListener("pointerdown", this.#down);
    s.removeEventListener("pointermove", this.#move);
    s.removeEventListener("pointerup", this.#up);
    s.removeEventListener("pointercancel", this.#up);
    s.removeEventListener("wheel", this.#wheel);
    s.removeEventListener("contextmenu", this.#prevent);
    s.style.touchAction = this.#touchAction;
    this.#surface = undefined;
    this.#pointers.clear();
    this.#anchor = undefined;
  }
  /** Releases the connected viewport. */
  dispose() {
    this.disconnect();
  }
  /** Enables arrow-key panning and modified-arrow rotation on the chosen event target. */
  listenToKeyEvents(target: EventTarget): void {
    this.stopListenToKeyEvents();
    this.#keyboard = target;
    target.addEventListener("keydown", this.#navigate);
  }
  /** Stops keyboard navigation without disconnecting pointer input. */
  stopListenToKeyEvents(): void {
    this.#keyboard?.removeEventListener("keydown", this.#navigate);
    this.#keyboard = undefined;
  }
  #navigate = (event: Event): void => {
    if (!this.enabled || !this.#surface) return;
    const key = event as Event & {
      code: string;
      ctrlKey: boolean;
      metaKey: boolean;
      shiftKey: boolean;
    };
    const dx =
      Number(key.code === "ArrowLeft") - Number(key.code === "ArrowRight");
    const dy =
      Number(key.code === "ArrowUp") - Number(key.code === "ArrowDown");
    if (!dx && !dy) return;
    const { width, height } = this.#surface.getBoundingClientRect();
    if (!width || !height) return;
    if (key.ctrlKey || key.metaKey || key.shiftKey) {
      const angle = (2 * Math.PI * this.keyRotateSpeed) / height;
      if (this.enableRotate) {
        this.#yawDelta -= dx * angle;
        this.#pitchDelta += dy * angle;
      }
    } else if (this.enablePan)
      this.#pan(dx * this.keyPanSpeed, dy * this.keyPanSpeed, width, height);
    event.preventDefault();
    this.update();
  };
  #pan(dx: number, dy: number, width: number, height: number): void {
    const c = this.camera;
    let sx, sy;
    if (c instanceof OrthographicCamera) {
      sx = (c.right - c.left) / c.zoom / width;
      sy = (c.top - c.bottom) / c.zoom / height;
    } else
      sx = sy = (2 * this.rig.distance * Math.tan(c.fieldOfView / 2)) / height;
    c.getViewWorldMatrix(this.#matrix);
    const right = this.#direction
      .setFromMatrixColumn(this.#matrix, 0)
      .normalize();
    this.#panOffset.addScaled(right, -dx * sx);
    if (this.screenSpacePanning)
      this.#origin.setFromMatrixColumn(this.#matrix, 1).normalize();
    else this.#origin.set(right.z, 0, -right.x);
    this.#panOffset.addScaled(this.#origin, dy * sy);
  }
  #key = (event: Event) => {
    if ((event as Event & { key: string }).key === "Control")
      this.#controlHeld = event.type === "keydown";
  };
  #prevent = (event: Event) => {
    if (this.enabled) event.preventDefault();
  };
  #zoom(scale: number, point?: Point) {
    const rect = this.#surface!.getBoundingClientRect();
    if (
      this.zoomToCursor &&
      point &&
      rect.width &&
      rect.height &&
      Number.isFinite(point.x) &&
      Number.isFinite(point.y)
    ) {
      this.#cursorNdc.x = (2 * (point.x - rect.left)) / rect.width - 1;
      this.#cursorNdc.y = 1 - (2 * (point.y - rect.top)) / rect.height;
      this.#ray(this.#cursorNdc, this.#origin, this.#dollyDirection);
      if (this.camera instanceof OrthographicCamera) {
        // Measure the cursor offset in the input frame before a simultaneous pinch rotates the camera.
        this.#zoomLens(scale);
        this.#ray(this.#cursorNdc, this.#direction, this.#dollyDirection);
        this.#dollyDirection.copy(this.#origin).sub(this.#direction);
      }
      this.#cursorScale = scale;
    } else if (this.camera instanceof OrthographicCamera) {
      this.#zoomLens(scale);
    } else this.rig.distance *= scale;
  }
  #zoomLens(scale: number) {
    this.camera.zoom = Math.max(
      this.minZoom,
      Math.min(this.maxZoom, this.camera.zoom / scale),
    );
    this.camera.updateProjectionMatrix(this.camera.projectionDepthRange);
  }
  #ray(ndc: Point, origin: Vector3, direction: Vector3) {
    createPickRay(
      this.camera,
      ndc.x,
      ndc.y,
      origin,
      direction,
      this.camera.projectionDepthRange,
    );
  }
  #applyCursorZoom() {
    const scale = this.#cursorScale;
    this.#cursorScale = 1;
    const world = this.camera.getViewWorldMatrix(this.#matrix);
    const position = this.#origin.setFromMatrixPosition(world);
    const radius = this.rig.distance;
    if (this.camera instanceof OrthographicCamera) {
      position.add(this.#dollyDirection);
    } else {
      this.rig.distance *= scale;
      position.addScaled(this.#dollyDirection, radius - this.rig.distance);
    }
    const forward = this.#direction
      .setFromMatrixColumn(world, 2)
      .normalize()
      .scale(-1);
    if (this.screenSpacePanning) {
      this.target.copy(position).addScaled(forward, this.rig.distance);
    } else if (Math.abs(forward.y) >= Math.sin(Math.PI / 9)) {
      // Intersect the ground plane. Keep the old target when looking near the horizon.
      const distance = (this.target.y - position.y) / forward.y;
      if (distance >= 0)
        this.target.copy(position).addScaled(forward, distance);
    }
    const offset = position.sub(this.target);
    const distance = offset.length();
    this.rig.distance = distance;
    this.rig.yaw = Math.atan2(offset.x, offset.z);
    this.rig.pitch = distance ? Math.asin(offset.y / distance) : 0;
    this.rig.apply(this.camera);
    this.camera.lookAt(this.target);
  }
  #wheel = (event: Event) => {
    if (!this.enabled || !this.enableZoom || this.#pointers.size) return;
    const e = event as Event &
      Pick<Pointer, "clientX" | "clientY" | "ctrlKey"> & {
        deltaMode: number;
        deltaY: number;
      };
    event.preventDefault();
    const units = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 100 : 1;
    this.#zoom(
      0.95 **
        (-e.deltaY *
          units *
          (e.ctrlKey && !this.#controlHeld ? 10 : 1) *
          0.01 *
          this.zoomSpeed),
      { x: e.clientX, y: e.clientY },
    );
    this.update();
  };
  #ground(point: Point) {
    const r = this.#surface!.getBoundingClientRect();
    if (!r.width || !r.height) return;
    createPickRay(
      this.camera,
      (2 * (point.x - r.left)) / r.width - 1,
      1 - (2 * (point.y - r.top)) / r.height,
      this.#origin,
      this.#direction,
      this.camera.projectionDepthRange,
    );
    if (Math.abs(this.#direction.y) < 1e-12) return;
    const t = (this.target.y - this.#origin.y) / this.#direction.y;
    if (t >= 0) return this.#origin.addScaled(this.#direction, t);
  }
  #allowed(mode: "pan" | "rotate" | "zoom"): boolean {
    return mode === "pan"
      ? this.enablePan
      : mode === "rotate"
        ? this.enableRotate
        : this.enableZoom;
  }
  #down = (event: Event) => {
    if (!this.enabled) return;
    const e = event as Pointer;
    const p = { x: e.clientX, y: e.clientY };
    if (e.pointerType !== "touch") {
      if (e.button < 0 || e.button > 2) return;
      const modifier = e.ctrlKey || e.shiftKey || e.metaKey;
      const action = this.mouseButtons[e.button];
      if (!action) return;
      this.#mode =
        modifier && action !== "zoom"
          ? action === "pan"
            ? "rotate"
            : "pan"
          : action;
      if (!this.#allowed(this.#mode)) return;
      if (this.#mode === "zoom") this.#zoomStart = { ...p };
      if (this.#mode === "pan" && !this.screenSpacePanning)
        this.#anchor = this.#ground(p)?.clone();
    }
    this.#surface!.setPointerCapture?.(e.pointerId);
    this.#pointers.set(e.pointerId, p);
  };
  #up = (e: Event) => {
    this.#pointers.delete((e as Pointer).pointerId);
    this.#anchor = undefined;
  };
  #move = (event: Event) => {
    const e = event as Pointer,
      p = this.#pointers.get(e.pointerId);
    if (!p || !this.enabled) return;
    let dx = e.clientX - p.x,
      dy = e.clientY - p.y;
    const rect = this.#surface!.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    let mode = this.#mode;
    let pinch = 1;
    let pinchCenter: Point | undefined;
    if (e.pointerType === "touch") {
      if (this.#pointers.size === 2) {
        if (!this.touches.two) return;
        mode = this.touches.two === "zoom-pan" ? "pan" : "rotate";
        const other = [...this.#pointers.values()].find((v) => v !== p)!;
        const before = Math.hypot(other.x - p.x, other.y - p.y),
          after = Math.hypot(other.x - e.clientX, other.y - e.clientY);
        if (this.enableZoom && before && after) {
          pinch = (before / after) ** this.zoomSpeed;
          pinchCenter = {
            x: (other.x + e.clientX) / 2,
            y: (other.y + e.clientY) / 2,
          };
        }
        dx /= 2;
        dy /= 2;
      } else {
        if (this.#pointers.size !== 1 || !this.touches.one) return;
        mode = this.touches.one;
      }
    }
    p.x = e.clientX;
    p.y = e.clientY;
    if (!this.#allowed(mode)) {
      if (pinch !== 1) {
        this.#zoom(pinch, pinchCenter);
        this.update();
      }
      return;
    }
    if (mode === "rotate") {
      this.#yawDelta -= ((2 * Math.PI * dx) / rect.height) * this.rotateSpeed;
      this.#pitchDelta += ((2 * Math.PI * dy) / rect.height) * this.rotateSpeed;
    } else if (mode === "zoom")
      this.#zoom(0.95 ** (-dy * 0.01 * this.zoomSpeed), this.#zoomStart);
    else if (e.pointerType !== "touch" && !this.screenSpacePanning) {
      const hit = this.#ground(p);
      if (hit && this.#anchor) this.#panOffset.copy(this.#anchor).sub(hit);
    } else {
      this.#pan(
        dx * this.panSpeed,
        dy * this.panSpeed,
        rect.width,
        rect.height,
      );
    }
    if (pinch !== 1) this.#zoom(pinch, pinchCenter);
    this.update();
  };
}

/** Orbit navigation with primary-button rotation, secondary-button screen pan and two-finger dolly/pan. */
export class OrbitControls extends MapControls {
  constructor(
    camera: PerspectiveCamera | OrthographicCamera,
    target = new Vector3(),
    surface?: MapControlSurface,
  ) {
    super(camera, target, surface);
    this.mouseButtons = ["rotate", "zoom", "pan"];
    this.touches = { one: "rotate", two: "zoom-pan" };
    this.screenSpacePanning = true;
  }
}
