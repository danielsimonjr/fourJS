import { pick, type Pickable, type PickHit } from "@fourjs/input";
import { Quaternion, Vector3 } from "@fourjs/math";
import {
  OrthographicCamera,
  TrackballRig,
  worldToLocal,
  type PerspectiveCamera,
} from "@fourjs/scene";
import type { MapControlSurface } from "./map-controls.js";
type Pointer = Event & {
  clientX: number;
  clientY: number;
  pointerId: number;
  button: number;
  isPrimary?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
  pointerType?: string;
};
type TouchPoint = Pick<Pointer, "clientX" | "clientY">;
type MouseAction = "PAN" | "ROTATE" | "ZOOM" | "FOV";
type MouseInput = 0 | 1 | 2 | "WHEEL";
type Modifier = "CTRL" | "SHIFT" | null;

function modifier(
  e: Pick<Pointer, "ctrlKey" | "metaKey" | "shiftKey">,
): Modifier {
  return e.ctrlKey || e.metaKey ? "CTRL" : e.shiftKey ? "SHIFT" : null;
}
/** Shared animation clock for browser frames, deterministic replay or a host render loop. */
export interface ArcballClock {
  now(): number;
  request(callback: (time: number) => void): number;
  cancel(id: number): void;
}
function browserClock(): ArcballClock | undefined {
  const host = globalThis as typeof globalThis & {
    requestAnimationFrame?: (f: (time: number) => void) => number;
    cancelAnimationFrame?: (id: number) => void;
  };
  if (host.requestAnimationFrame && host.cancelAnimationFrame)
    return {
      now: () => performance.now(),
      request: (f) => host.requestAnimationFrame!(f),
      cancel: (id) => host.cancelAnimationFrame!(id),
    };
}
/** Clipboard text access used for exchanging saved camera views. */
export interface ArcballClipboard {
  readText(): Promise<string>;
  writeText(text: string): Promise<void>;
}

function browserClipboard(): ArcballClipboard {
  const clipboard = (
    globalThis as { navigator?: { clipboard?: ArcballClipboard } }
  ).navigator?.clipboard;
  if (!clipboard) throw new Error("Arcball clipboard access is unavailable.");
  return clipboard;
}

function finiteTuple(value: unknown, length: number): value is number[] {
  return (
    Array.isArray(value) &&
    value.length === length &&
    value.every((v: unknown) => typeof v === "number" && Number.isFinite(v))
  );
}

type Click = { x: number; y: number; time: number };
/** Controls a camera with a virtual ball, using picked scene surfaces as orbit pivots. */
export class ArcballControls {
  readonly rig: TrackballRig;
  enabled = true;
  enableFocus = true;
  /** Override native candidate picking for applications with their own scene raycaster. */
  focusPointAt?: (clientX: number, clientY: number) => Vector3 | null;
  /** Optional radius as a fraction of the viewport's smaller half dimension. */
  radiusFactor?: number;
  enableRotate = true;
  enablePan = true;
  enableZoom = true;
  /** Keep the point under the cursor fixed during wheel zoom. */
  cursorZoom = false;
  rotateSpeed = 1;
  scaleFactor = 1.1;
  /** Perspective camera distance limits, measured from the orbit pivot. */
  minDistance = 0;
  maxDistance = Infinity;
  /** Orthographic zoom limits. */
  minZoom = 0;
  maxZoom = Infinity;
  /** Field of view limits for perspective dolly zoom, in radians. */
  minFov = Math.PI / 36;
  maxFov = Math.PI / 2;
  enableAnimations = true;
  /** Focus transition duration in milliseconds. */
  focusAnimationTime = 500;
  /**
   * Angular deceleration in radians per second squared. Nonpositive or
   * nonfinite values disable rotation after release.
   */
  dampingFactor = 25;
  /** Maximum release angular speed in radians per second. */
  wMax = 20;
  #frame?: number;
  #savedState: string;
  #rotating = false;
  #motionTime = 0;
  #angle = 0;
  #speed = 0;
  #previousSpeed = 0;
  readonly #lastCursor = new Vector3();
  readonly #releaseAxis = new Vector3();
  /** Whether the rings should use their active opacity. */
  get rotating() {
    return this.#rotating;
  }
  /** Parent-space radius of the visible orbit rings at the current projection and zoom. */
  get gizmoRadius() {
    return this.#radius() / this.camera.zoom;
  }
  #stop() {
    if (this.#frame !== undefined) this.clock?.cancel(this.#frame);
    this.#frame = undefined;
    this.#rotating = false;
  }
  #animate(step: (elapsed: number) => boolean) {
    const clock = this.clock!;
    let start: number | undefined;
    const tick = (time: number) => {
      this.#frame = undefined;
      start ??= time;
      if (
        this.enabled &&
        this.enableAnimations &&
        step(Math.max(0, time - start))
      )
        this.#frame = clock.request(tick);
      else this.#rotating = false;
    };
    this.#frame = clock.request(tick);
  }
  readonly #hits: PickHit[] = [];
  readonly #first = new Vector3();
  readonly #current = new Vector3();
  readonly #axis = new Vector3();
  readonly #startRotation = new Quaternion();
  readonly #delta = new Quaternion();
  #surface?: MapControlSurface;
  #touchAction = "";
  #pointer?: number;
  readonly #touches = new Map<number, TouchPoint>();
  #multiLens = false;
  #resumeTouch = false;
  #lastSpan = 0;
  #startSpan = 0;
  readonly #touchBefore = new Vector3();
  readonly #touchAfter = new Vector3();
  #action: MouseAction = "ROTATE";
  #button: number = 0;
  #startY = 0;
  #startDistance = 1;
  #startZoom = 1;
  #startFov = 0;
  readonly #actions = new Map<string, MouseAction>([
    ["0", "ROTATE"],
    ["0CTRL", "PAN"],
    ["2", "PAN"],
    ["1", "ZOOM"],
    ["1SHIFT", "FOV"],
    ["WHEEL", "ZOOM"],
    ["WHEELSHIFT", "FOV"],
  ]);
  /** Bind an operation to a mouse button or wheel and optional modifier. */
  setMouseAction(
    action: MouseAction,
    input: MouseInput,
    key: Modifier = null,
  ): boolean {
    if (
      !["PAN", "ROTATE", "ZOOM", "FOV"].includes(action) ||
      ![0, 1, 2, "WHEEL"].includes(input) ||
      ![null, "CTRL", "SHIFT"].includes(key) ||
      (input === "WHEEL" && (action === "PAN" || action === "ROTATE"))
    )
      return false;
    this.#actions.set(String(input) + (key ?? ""), action);
    return true;
  }
  /** Remove the binding for a mouse button or wheel/modifier combination. */
  unsetMouseAction(input: MouseInput, key: Modifier = null): boolean {
    return this.#actions.delete(String(input) + (key ?? ""));
  }
  #mouseAction(
    input: number | "WHEEL",
    e: Pick<Pointer, "ctrlKey" | "metaKey" | "shiftKey">,
  ): MouseAction | undefined {
    return (
      this.#actions.get(String(input) + (modifier(e) ?? "")) ??
      this.#actions.get(String(input))
    );
  }
  /** Resolve a live pointer or wheel binding, including modifier fallback. */
  actionFor(
    input: number | "WHEEL",
    event: Pick<Pointer, "ctrlKey" | "metaKey" | "shiftKey">,
  ) {
    return this.#mouseAction(input, event);
  }
  /** Parent-space point on the virtual ball or its central plane, in camera axes. */
  projectCursor(
    clientX: number,
    clientY: number,
    out: Vector3,
    plane = false,
  ): boolean {
    return !!this.#surface && this.#project({ clientX, clientY }, out, plane);
  }
  readonly #startTarget = new Vector3();
  #press?: Click;
  #last?: Click;
  constructor(
    readonly camera: PerspectiveCamera | OrthographicCamera,
    readonly candidates: () => readonly Pickable[],
    target = new Vector3(),
    surface?: MapControlSurface,
    readonly clock: ArcballClock | undefined = browserClock(),
  ) {
    camera.lookAt(target);
    const pivot = camera.parent
      ? worldToLocal(camera.parent, target, new Vector3())
      : target;
    this.rig = new TrackballRig({
      rotation: camera.rotation,
      distance: Math.max(1e-8, camera.position.distanceTo(pivot)),
      target: pivot,
      radius: 0.67,
    });
    this.#savedState = this.getStateJSON();
    if (surface) this.connect(surface);
  }
  /** Serialize the parent-space pivot, orientation, distance, lens and clipping planes. */
  getStateJSON(): string {
    const camera = this.camera;
    return JSON.stringify({
      type:
        camera instanceof OrthographicCamera ? "orthographic" : "perspective",
      target: this.rig.target.toArray(),
      rotation: this.rig.rotation.toArray(),
      distance: this.rig.distance,
      zoom: camera.zoom,
      near: camera.near,
      far: camera.far === Infinity ? null : camera.far,
      ...(camera instanceof OrthographicCamera
        ? {}
        : { fieldOfView: camera.fieldOfView }),
    });
  }
  /** Restore a serialized view after validating the entire camera state. */
  setStateFromJSON(json: string): void {
    const value: unknown = JSON.parse(json);
    if (typeof value !== "object" || value === null)
      throw new RangeError("Invalid Arcball view.");
    const s = value as Record<string, unknown>,
      camera = this.camera,
      ortho = camera instanceof OrthographicCamera;
    const { target, rotation, distance, zoom, near, fieldOfView } = s,
      far = s.far === null ? Infinity : s.far;
    if (
      s.type !== (ortho ? "orthographic" : "perspective") ||
      !finiteTuple(target, 3) ||
      !finiteTuple(rotation, 4) ||
      Math.abs(Math.hypot(...rotation) - 1) > 1e-6 ||
      typeof distance !== "number" ||
      !Number.isFinite(distance) ||
      distance <= 0 ||
      typeof zoom !== "number" ||
      !Number.isFinite(zoom) ||
      zoom <= 0 ||
      typeof near !== "number" ||
      !Number.isFinite(near) ||
      (!ortho && near <= 0) ||
      typeof far !== "number" ||
      !(far > near) ||
      (ortho && !Number.isFinite(far)) ||
      (!ortho &&
        (typeof fieldOfView !== "number" ||
          !(fieldOfView > 0 && fieldOfView < Math.PI)))
    )
      throw new RangeError("Invalid Arcball view.");
    this.#cancel();
    this.rig.target.fromArray(target);
    this.rig.rotation.fromArray(rotation).normalize();
    this.rig.distance = distance;
    camera.zoom = zoom;
    camera.near = near;
    camera.far = far;
    if (
      !(camera instanceof OrthographicCamera) &&
      typeof fieldOfView === "number"
    )
      camera.fieldOfView = fieldOfView;
    camera.updateProjectionMatrix(camera.projectionDepthRange);
    this.rig.applyTo(camera);
  }
  /** Save the view used by reset. The initial camera view is saved on construction. */
  saveState(): void {
    this.#savedState = this.getStateJSON();
  }
  /** Restore the last saved view and stop active input or inertia. */
  reset(): void {
    this.setStateFromJSON(this.#savedState);
  }
  /** Copy the current camera view to the system clipboard or a supplied text clipboard. */
  async copyState(clipboard?: ArcballClipboard): Promise<void> {
    await (clipboard ?? browserClipboard()).writeText(this.getStateJSON());
  }
  /** Restore a view previously copied by an ArcballControls instance. */
  async pasteState(clipboard?: ArcballClipboard): Promise<void> {
    this.setStateFromJSON(await (clipboard ?? browserClipboard()).readText());
  }
  /** Positions the view around a world point while preserving its orientation. */
  focus(point: Vector3): void {
    this.#stop();
    const c = this.camera;
    if (c.parent) worldToLocal(c.parent, point, this.rig.target);
    else this.rig.target.copy(point);
    this.#zoom(this.enableZoom ? this.scaleFactor : 1);
  }
  /** Focuses the closest native picking candidate below a viewport-relative client position. */
  focusAt(clientX: number, clientY: number): boolean {
    const rect = this.#surface?.getBoundingClientRect();
    if (!rect?.width || !rect.height || !this.enabled || !this.enableFocus)
      return false;
    const point = this.focusPointAt
      ? this.focusPointAt(clientX, clientY)
      : pick(
          this.camera,
          ((clientX - rect.left) * 2) / rect.width - 1,
          1 - ((clientY - rect.top) * 2) / rect.height,
          this.candidates(),
          this.#hits,
          this.camera.projectionDepthRange,
        )[0]?.point;
    if (!point) return false;
    if (!this.enableAnimations || !this.clock || this.focusAnimationTime <= 0)
      this.focus(point);
    else {
      this.#stop();
      const c = this.camera,
        from = this.rig.target.clone(),
        to = c.parent
          ? worldToLocal(c.parent, point, new Vector3())
          : point.clone();
      const zoom = c.zoom,
        distance = this.rig.distance;
      this.#animate((elapsed) => {
        const t = Math.min(1, elapsed / this.focusAnimationTime),
          amount = 1 - (1 - t) ** 3;
        this.rig.target.copy(from).lerp(to, amount);
        c.zoom = zoom;
        this.rig.distance = distance;
        this.#zoom(this.enableZoom ? 1 + (this.scaleFactor - 1) * amount : 1);
        return t < 1;
      });
    }
    return true;
  }
  /** Connects pointer drags, double clicks or taps, and wheel zoom. */
  #contextMenu = (event: Event) => {
    if (this.enabled && this.enablePan) event.preventDefault();
  };

  connect(surface: MapControlSurface) {
    this.disconnect();
    this.#surface = surface;
    this.#touchAction = surface.style.touchAction;
    surface.style.touchAction = "none";
    surface.addEventListener("contextmenu", this.#contextMenu);
    surface.addEventListener("pointerdown", this.#down);
    surface.addEventListener("pointermove", this.#move);
    surface.addEventListener("pointerup", this.#up);
    surface.addEventListener("pointercancel", this.#cancel);
    surface.addEventListener("wheel", this.#wheel, { passive: false });
  }
  /** Releases the viewport and abandons unfinished clicks and drags. */
  disconnect() {
    this.#stop();
    const s = this.#surface;
    if (!s) return;
    s.removeEventListener("contextmenu", this.#contextMenu);
    s.removeEventListener("pointerdown", this.#down);
    s.removeEventListener("pointermove", this.#move);
    s.removeEventListener("pointerup", this.#up);
    s.removeEventListener("pointercancel", this.#cancel);
    s.removeEventListener("wheel", this.#wheel);
    s.style.touchAction = this.#touchAction;
    this.#surface = undefined;
    this.#reset();
  }
  /** Releases browser event handlers. */
  dispose() {
    this.disconnect();
  }
  #reset() {
    this.#press = this.#last = undefined;
    this.#pointer = undefined;
    this.#touches.clear();
    this.#multiLens = this.#resumeTouch = false;
  }
  #cancel = () => {
    this.#stop();
    this.#reset();
  };
  #zoom(scale: number) {
    if (!(scale > 0 && Number.isFinite(scale))) return;
    const c = this.camera;
    if (c instanceof OrthographicCamera) {
      c.zoom = Math.max(this.minZoom, Math.min(this.maxZoom, c.zoom * scale));
      c.updateProjectionMatrix(c.projectionDepthRange);
    } else
      this.rig.distance = Math.max(
        this.minDistance,
        Math.min(this.maxDistance, this.rig.distance / scale),
      );
    this.rig.applyTo(c);
  }
  #wheel = (event: Event) => {
    const action = this.#mouseAction("WHEEL", event as Pointer);
    if (this.enabled && this.enableZoom && action) {
      this.#stop();
      event.preventDefault();
      const wheel = event as Event & {
        deltaX: number;
        deltaY: number;
        shiftKey: boolean;
      };
      if (action === "FOV") {
        const delta = wheel.deltaX || Math.sign(wheel.deltaY) * 125;
        this.#lens(this.scaleFactor ** (-delta / 125));
      } else {
        const pointer = event as Pointer;
        const anchored =
          this.cursorZoom &&
          this.enablePan &&
          Number.isFinite(pointer.clientX) &&
          Number.isFinite(pointer.clientY) &&
          this.#project(pointer, this.#touchBefore, true);
        this.#zoom(this.scaleFactor ** (-wheel.deltaY / 125));
        if (anchored && this.#project(pointer, this.#touchAfter, true)) {
          this.rig.target.add(
            this.#touchBefore
              .sub(this.#touchAfter)
              .applyQuaternion(this.rig.rotation),
          );
          this.rig.applyTo(this.camera);
        }
      }
    }
  };
  #lens(scale: number) {
    const c = this.camera;
    if (c instanceof OrthographicCamera) return;
    const halfHeight = this.rig.distance * Math.tan(c.fieldOfView / 2);
    const distance = Math.max(
      this.minDistance,
      Math.min(this.maxDistance, this.rig.distance / scale),
    );
    c.fieldOfView = Math.max(
      this.minFov,
      Math.min(this.maxFov, 2 * Math.atan(halfHeight / distance)),
    );
    c.updateProjectionMatrix(c.projectionDepthRange);
    this.rig.distance = halfHeight / Math.tan(c.fieldOfView / 2);
    this.rig.applyTo(c);
  }
  #radius() {
    const c = this.camera;
    return (
      (this.radiusFactor ?? this.rig.radius) *
      (c instanceof OrthographicCamera
        ? Math.min(c.top, c.right)
        : Math.tan(c.fieldOfView / 2) *
          Math.min(1, c.aspect) *
          this.rig.distance)
    );
  }
  #project(e: TouchPoint, out: Vector3, plane = false) {
    const rect = this.#surface!.getBoundingClientRect();
    if (!rect.width || !rect.height) return false;
    const u = ((e.clientX - rect.left) * 2) / rect.width - 1,
      v = 1 - ((e.clientY - rect.top) * 2) / rect.height,
      r = this.#radius(),
      c = this.camera;
    if (plane) {
      if (c instanceof OrthographicCamera)
        out.set(
          (u * (c.right - c.left)) / (2 * c.zoom),
          (v * (c.top - c.bottom)) / (2 * c.zoom),
          0,
        );
      else {
        out.set(u, v, 0).applyProjection(c.inverseProjectionMatrix);
        out.scale(-this.rig.distance / out.z);
        out.z = 0;
      }
      return true;
    }
    if (c instanceof OrthographicCamera) {
      const x = (u * (c.right - c.left)) / 2,
        y = (v * (c.top - c.bottom)) / 2,
        rho = Math.hypot(x, y);
      out.set(
        x,
        y,
        rho * rho <= (r * r) / 2
          ? Math.sqrt(r * r - rho * rho)
          : (r * r) / (2 * rho),
      );
    } else {
      // In radial coordinates the viewing ray has height z = distance - slope*rho.
      // Use its nearer sphere intersection above 45 degrees, then the tangent hyperboloid.
      out.set(u, v, 0).applyProjection(c.inverseProjectionMatrix);
      const radial = Math.hypot(out.x, out.y);
      if (radial === 0) {
        out.set(0, 0, r);
        return true;
      }
      const slope = -out.z / radial,
        d = this.rig.distance,
        a = 1 + slope * slope,
        disc = a * r * r - d * d;
      let rho = disc >= 0 ? (d * slope - Math.sqrt(disc)) / a : Infinity;
      if (d - slope * rho < rho)
        rho =
          (d + Math.sqrt(Math.max(0, d * d - 2 * slope * r * r))) / (2 * slope);
      out.set((out.x * rho) / radial, (out.y * rho) / radial, d - slope * rho);
    }
    return true;
  }
  #touchCenter(): TouchPoint {
    let x = 0,
      y = 0;
    for (const p of this.#touches.values()) {
      x += p.clientX;
      y += p.clientY;
    }
    return { clientX: x / this.#touches.size, clientY: y / this.#touches.size };
  }
  #touchPair(
    first: TouchPoint,
    second: TouchPoint,
  ): { span: number; angle: number } {
    const x = second.clientX - first.clientX,
      y = second.clientY - first.clientY;
    return { span: Math.hypot(x, y), angle: Math.atan2(y, x) };
  }
  #deviceScale(): number {
    return (
      (globalThis as { window?: { devicePixelRatio?: number } }).window
        ?.devicePixelRatio ?? 1
    );
  }
  #startTouch(e: Pointer): boolean {
    if (this.#pointer !== undefined && !this.#touches.size) return true;
    this.#touches.set(e.pointerId, e);
    if (this.#touches.size === 1) return false;
    this.#surface!.setPointerCapture?.(e.pointerId);
    this.#stop();
    this.#pointer = undefined;
    this.#press = this.#last = undefined;
    if (this.#touches.size === 2 && !this.#multiLens) {
      const [first, second] = this.#touches.values();
      this.#startSpan = this.#lastSpan = this.#touchPair(first, second).span;
      this.#startDistance = this.rig.distance;
      this.#startZoom = this.camera.zoom;
    }
    if (this.#touches.size === 3 && !this.#multiLens) {
      this.#multiLens = true;
      this.#startY = this.#touchCenter().clientY;
      this.#startDistance = this.rig.distance;
      this.#startFov =
        this.camera instanceof OrthographicCamera ? 0 : this.camera.fieldOfView;
    }
    return true;
  }
  #moveTouch(e: Pointer): boolean {
    const point = this.#touches.get(e.pointerId);
    if (!point) return true;
    if (!this.#multiLens && this.#touches.size === 1) {
      if (this.#resumeTouch) {
        if (
          Math.hypot(point.clientX - e.clientX, point.clientY - e.clientY) *
            this.#deviceScale() >=
          32
        ) {
          this.#resumeTouch = false;
          this.#pointer = e.pointerId;
          this.#touches.set(e.pointerId, e);
          this.#startAction(e, "ROTATE");
        }
        return true;
      }
      this.#touches.set(e.pointerId, e);
      return false;
    }
    const oldCenter = this.#touchCenter();
    const [first, second] = this.#touches.values();
    const oldAngle = second ? this.#touchPair(first, second).angle : 0;
    this.#touches.set(e.pointerId, e);
    const center = this.#touchCenter();
    if (this.#multiLens) {
      const height = this.#surface!.getBoundingClientRect().height;
      if (
        this.enableZoom &&
        height &&
        !(this.camera instanceof OrthographicCamera)
      ) {
        this.rig.distance = this.#startDistance;
        this.camera.fieldOfView = this.#startFov;
        this.#lens(
          this.scaleFactor ** ((8 * (this.#startY - center.clientY)) / height),
        );
      }
      return true;
    }
    const [a, b] = this.#touches.values();
    const { span, angle } = this.#touchPair(a, b);
    const rig = this.rig,
      cam = this.camera;
    if (!this.#project(center, this.#touchAfter, true)) return true;
    if (this.enableRotate) {
      const turn = this.#delta.setFromAxisAngle(
        this.#axis.set(0, 0, 1),
        angle - oldAngle,
      );
      if (this.enablePan) {
        const offset = this.#touchAfter;
        if (!(cam instanceof OrthographicCamera)) offset.scale(1 / cam.zoom);
        rig.target.add(
          this.#touchBefore.copy(offset).applyQuaternion(rig.rotation),
        );
        rig.target.sub(
          offset.applyQuaternion(turn).applyQuaternion(rig.rotation),
        );
      }
      rig.rotation.multiply(turn);
    }
    if (this.enableZoom) {
      const distance = Math.max(span, 12 * this.#deviceScale());
      this.#project(center, this.#touchAfter, true);
      if (!this.enablePan) this.#touchAfter.set(0, 0, 0);
      // A standalone pinch is measured from its initial view, including when it hits a limit.
      const zoomOnly = !this.enablePan && !this.enableRotate;
      if (zoomOnly) {
        rig.distance = this.#startDistance;
        cam.zoom = this.#startZoom;
      }
      const previousSpan = zoomOnly ? this.#startSpan : this.#lastSpan;
      if (previousSpan > 0) {
        let inverse = previousSpan / distance;
        if (cam instanceof OrthographicCamera) {
          const zoom = Math.max(
            this.minZoom,
            Math.min(this.maxZoom, cam.zoom / inverse),
          );
          inverse = cam.zoom / zoom;
          cam.zoom = zoom;
          cam.updateProjectionMatrix(cam.projectionDepthRange);
        } else {
          const radius = Math.hypot(rig.distance, this.#touchAfter.length());
          inverse =
            Math.max(
              this.minDistance,
              Math.min(this.maxDistance, radius * inverse),
            ) / radius;
          rig.distance *= inverse;
        }
        rig.target.addScaled(
          this.#touchAfter.applyQuaternion(rig.rotation),
          1 - inverse,
        );
      }
      this.#lastSpan = distance;
    }
    if (this.enablePan) {
      this.#project(oldCenter, this.#touchBefore, true);
      this.#project(center, this.#touchAfter, true);
      rig.target.add(
        this.#touchBefore.sub(this.#touchAfter).applyQuaternion(rig.rotation),
      );
    }
    rig.applyTo(cam);
    return true;
  }
  #down = (event: Event) => {
    const e = event as Pointer;
    if (!this.enabled) return;
    if (e.pointerType === "touch" && this.#startTouch(e)) return;
    if (
      (e.isPrimary === false && e.pointerType !== "touch") ||
      this.#pointer !== undefined
    )
      return;
    const action =
      e.pointerType === "touch" ? "ROTATE" : this.#mouseAction(e.button, e);
    if (!action || !this.#startAction(e, action)) return;
    this.#button = e.button;
    this.#pointer = e.pointerId;
    this.#press =
      action === "ROTATE"
        ? { x: e.clientX, y: e.clientY, time: e.timeStamp }
        : undefined;
    this.#surface!.setPointerCapture?.(e.pointerId);
  };
  #startAction(e: Pointer, action: MouseAction): boolean {
    if (
      (action === "PAN" && !this.enablePan) ||
      ((action === "ZOOM" || action === "FOV") && !this.enableZoom) ||
      (action === "FOV" && this.camera instanceof OrthographicCamera) ||
      !this.#project(e, this.#first, action !== "ROTATE")
    )
      return false;
    this.#stop();
    this.#action = action;
    this.#startY = e.clientY;
    this.#startDistance = this.rig.distance;
    this.#startZoom = this.camera.zoom;
    this.#startFov =
      this.camera instanceof OrthographicCamera ? 0 : this.camera.fieldOfView;
    this.#startTarget.copy(this.rig.target);
    this.#rotating = action === "ROTATE" && this.enableRotate;
    this.#motionTime = this.clock?.now() ?? 0;
    this.#angle = this.#speed = this.#previousSpeed = 0;
    this.#lastCursor.copy(this.#first);
    this.#releaseAxis.set(0, 0, 0);
    this.#startRotation.copy(this.rig.rotation);
    return true;
  }
  #move = (event: Event) => {
    const e = event as Pointer;
    if (
      !this.enabled ||
      (e.pointerType === "touch" && this.#moveTouch(e)) ||
      e.pointerId !== this.#pointer
    )
      return;
    const action =
      e.pointerType === "touch" ? "ROTATE" : this.#mouseAction(this.#button, e);
    if (!action) return;
    if (action !== this.#action) {
      this.#press = undefined;
      this.#startAction(e, action);
      return;
    }
    if (action === "ZOOM" || action === "FOV") {
      if (!this.enableZoom) return;
      const height = this.#surface!.getBoundingClientRect().height;
      if (!height) return;
      const scale =
        this.scaleFactor ** ((8 * (this.#startY - e.clientY)) / height);
      this.rig.distance = this.#startDistance;
      this.camera.zoom = this.#startZoom;
      if (action === "FOV" && !(this.camera instanceof OrthographicCamera)) {
        this.camera.fieldOfView = this.#startFov;
        this.#lens(scale);
      } else this.#zoom(scale);
      return;
    }
    if (!this.#project(e, this.#current, action === "PAN")) return;
    if (action === "PAN") {
      if (this.enablePan) {
        this.rig.target
          .copy(this.#startTarget)
          .add(
            this.#axis
              .subVectors(this.#first, this.#current)
              .applyQuaternion(this.#startRotation),
          );
        this.rig.applyTo(this.camera);
      }
      return;
    }
    if (
      this.#press &&
      Math.hypot(e.clientX - this.#press.x, e.clientY - this.#press.y) > 24
    )
      this.#press = this.#last = undefined;
    if (!this.enableRotate) return;
    const axis = this.#axis.copy(this.#first).cross(this.#current);
    this.rig.rotation.copy(this.#startRotation);
    let angle = 0;
    if (axis.lengthSq() > 0) {
      angle = Math.max(
        this.#first.distanceTo(this.#current) / this.#radius(),
        this.#first.angleTo(this.#current),
      );
      this.rig.rotation.multiply(
        this.#delta.setFromAxisAngle(
          axis.normalize(),
          -angle * this.rotateSpeed,
        ),
      );
    }
    if (this.enableAnimations && this.clock) {
      const now = this.clock.now(),
        dt = (now - this.#motionTime) / 1000;
      this.#previousSpeed = this.#speed;
      this.#speed = dt > 0 ? (angle * this.rotateSpeed - this.#angle) / dt : 0;
      this.#angle = angle * this.rotateSpeed;
      this.#motionTime = now;
      this.#releaseAxis.copy(this.#lastCursor).cross(this.#current).normalize();
      this.#lastCursor.copy(this.#current);
    }
    this.rig.applyTo(this.camera);
  };
  #up = (event: Event) => {
    const e = event as Pointer;
    if (e.pointerType === "touch" && this.#touches.delete(e.pointerId)) {
      if (this.#multiLens) {
        if (!this.#touches.size) this.#multiLens = false;
        return;
      }
      if (this.#touches.size === 1) {
        this.#resumeTouch = true;
        return;
      }
      this.#resumeTouch = false;
    }
    if (e.pointerId !== this.#pointer) return;
    this.#pointer = undefined;
    this.#rotating = false;
    const speed = Math.min(
      this.wMax,
      Math.abs((this.#previousSpeed + this.#speed) / 2),
    );
    if (
      this.enabled &&
      this.enableRotate &&
      this.enableAnimations &&
      this.clock &&
      speed > 0 &&
      this.dampingFactor > 0 &&
      Number.isFinite(this.dampingFactor) &&
      this.#releaseAxis.lengthSq() > 0 &&
      this.clock.now() - this.#motionTime < 120
    ) {
      const rotation = this.rig.rotation.clone(),
        axis = this.#releaseAxis.clone();
      this.#rotating = true;
      this.#animate((elapsed) => {
        const t = elapsed / 1000;
        const damping = this.dampingFactor;
        if (
          !(damping > 0) ||
          !Number.isFinite(damping) ||
          speed - damping * t <= 0
        )
          return false;
        this.rig.rotation
          .copy(rotation)
          .multiply(
            this.#delta.setFromAxisAngle(
              axis,
              -t * (speed - 0.5 * damping * t),
            ),
          );
        this.rig.applyTo(this.camera);
        return true;
      });
    }
    const p = this.#press;
    this.#press = undefined;
    if (!this.enabled || !p || e.timeStamp - p.time > 250) {
      this.#last = undefined;
      return;
    }
    if (
      this.#last &&
      e.timeStamp - this.#last.time <= 300 &&
      Math.hypot(p.x - this.#last.x, p.y - this.#last.y) <= 24
    ) {
      this.#last = undefined;
      this.focusAt(e.clientX, e.clientY);
    } else this.#last = { ...p, time: e.timeStamp };
  };
}
