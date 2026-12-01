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
type MouseAction = "PAN" | "ROTATE" | "ZOOM" | "FOV";
type MouseInput = 0 | 1 | 2 | "WHEEL";
type Modifier = "CTRL" | "SHIFT" | null;

function modifier(e: Pick<Pointer, "ctrlKey" | "metaKey" | "shiftKey">): Modifier {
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
type Click = { x: number; y: number; time: number };
/** Controls a camera with a virtual ball, using picked scene surfaces as orbit pivots. */
export class ArcballControls {
  readonly rig: TrackballRig;
  enabled = true;
  enableFocus = true;
  enableRotate = true;
  enablePan = true;
  enableZoom = true;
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
  /** Angular deceleration, in radians per second squared. */
  dampingFactor = 25;
  /** Maximum release angular speed in radians per second. */
  wMax = 20;
  #frame?: number;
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
  #action: MouseAction = "ROTATE";
  #button: number = 0;
  #startY = 0;
  #startDistance = 1;
  #startZoom = 1;
  #startFov = 0;
  readonly #actions = new Map<string, MouseAction>([
    ["0", "ROTATE"], ["0CTRL","PAN"], ["2","PAN"], ["1","ZOOM"], ["1SHIFT","FOV"],
    ["WHEEL","ZOOM"], ["WHEELSHIFT","FOV"]
  ]);
  /** Bind an operation to a mouse button or wheel and optional modifier. */
  setMouseAction(action: MouseAction, input: MouseInput, key: Modifier = null): boolean {
    if (!["PAN","ROTATE","ZOOM","FOV"].includes(action) || ![0,1,2,"WHEEL"].includes(input) ||
      ![null,"CTRL","SHIFT"].includes(key) || (input === "WHEEL" && (action === "PAN" || action === "ROTATE"))) return false;
    this.#actions.set(String(input)+(key??""),action);
    return true;
  }
  /** Remove the binding for a mouse button or wheel/modifier combination. */
  unsetMouseAction(input: MouseInput, key: Modifier = null): boolean {
    return this.#actions.delete(String(input)+(key??""));
  }
  #mouseAction(input: number | "WHEEL", e: Pointer): MouseAction | undefined {
    return this.#actions.get(String(input)+(modifier(e)??"")) ?? this.#actions.get(String(input));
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
    if (surface) this.connect(surface);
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
    const hit = pick(
      this.camera,
      ((clientX - rect.left) * 2) / rect.width - 1,
      1 - ((clientY - rect.top) * 2) / rect.height,
      this.candidates(),
      this.#hits,
      this.camera.projectionDepthRange,
    )[0];
    if (!hit) return false;
    if (!this.enableAnimations || !this.clock || this.focusAnimationTime <= 0)
      this.focus(hit.point);
    else {
      this.#stop();
      const c = this.camera,
        from = this.rig.target.clone(),
        to = c.parent
          ? worldToLocal(c.parent, hit.point, new Vector3())
          : hit.point.clone();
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
    const action=this.#mouseAction("WHEEL",event as Pointer);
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
      } else this.#zoom(this.scaleFactor ** (-wheel.deltaY / 125));
    }
  };
  #lens(scale: number) {
    const c=this.camera;
    if (c instanceof OrthographicCamera) return;
    const halfHeight = this.rig.distance * Math.tan(c.fieldOfView / 2);
    const distance = Math.max(this.minDistance,Math.min(this.maxDistance,this.rig.distance / scale));
    c.fieldOfView = Math.max(this.minFov,Math.min(this.maxFov,2*Math.atan(halfHeight/distance)));
    c.updateProjectionMatrix(c.projectionDepthRange);
    this.rig.distance = halfHeight / Math.tan(c.fieldOfView / 2);
    this.rig.applyTo(c);
  }
  #radius() {
    const c = this.camera;
    return (
      this.rig.radius *
      (c instanceof OrthographicCamera
        ? Math.min(c.top, c.right)
        : Math.tan(c.fieldOfView / 2) *
          Math.min(1, c.aspect) *
          this.rig.distance)
    );
  }
  #project(e: Pointer, out: Vector3, plane = false) {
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
  #down = (event: Event) => {
    const e = event as Pointer;
    if (!this.enabled || e.isPrimary === false || this.#pointer !== undefined) return;
    const action=e.pointerType === "touch" ? "ROTATE" : this.#mouseAction(e.button,e);
    if (!action || !this.#startAction(e,action)) return;
    this.#button = e.button;
    this.#pointer = e.pointerId;
    this.#press = action === "ROTATE" ? { x: e.clientX,y: e.clientY,time: e.timeStamp } : undefined;
    this.#surface!.setPointerCapture?.(e.pointerId);
  };
  #startAction(e: Pointer,action: MouseAction): boolean {
    if ((action === "PAN" && !this.enablePan) || ((action==="ZOOM" || action==="FOV") && !this.enableZoom) ||
      (action==="FOV" && this.camera instanceof OrthographicCamera) ||
      !this.#project(e,this.#first,action!=="ROTATE")) return false;
    this.#stop();
    this.#action = action;
    this.#startY = e.clientY;
    this.#startDistance = this.rig.distance;
    this.#startZoom = this.camera.zoom;
    this.#startFov = this.camera instanceof OrthographicCamera ? 0 : this.camera.fieldOfView;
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
    if (!this.enabled || e.pointerId !== this.#pointer) return;
    const action=e.pointerType === "touch" ? "ROTATE" : this.#mouseAction(this.#button,e);
    if(!action) return;
    if(action !== this.#action) {
      this.#press=undefined;
      this.#startAction(e,action);
      return;
    }
    if(action==="ZOOM" || action==="FOV"){
      if(!this.enableZoom) return;
      const height=this.#surface!.getBoundingClientRect().height;
      if(!height) return;
      const scale = this.scaleFactor ** (8*(this.#startY-e.clientY)/height);
      this.rig.distance=this.#startDistance;
      this.camera.zoom=this.#startZoom;
      if(action==="FOV" && !(this.camera instanceof OrthographicCamera)){
        this.camera.fieldOfView=this.#startFov;
        this.#lens(scale);
      } else this.#zoom(scale);
      return;
    }
    if(!this.#project(e,this.#current,action==="PAN")) return;
    if(action==="PAN"){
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
      this.#releaseAxis.lengthSq() > 0 &&
      this.clock.now() - this.#motionTime < 120
    ) {
      const rotation = this.rig.rotation.clone(),
        axis = this.#releaseAxis.clone();
      this.#rotating = true;
      this.#animate((elapsed) => {
        const t = elapsed / 1000;
        if (speed - this.dampingFactor * t <= 0) return false;
        this.rig.rotation
          .copy(rotation)
          .multiply(
            this.#delta.setFromAxisAngle(
              axis,
              -t * (speed - 0.5 * this.dampingFactor * t),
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
