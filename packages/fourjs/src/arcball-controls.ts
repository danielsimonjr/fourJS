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
};
type Click = { x: number; y: number; time: number };
/** Controls a camera with a virtual ball, using picked scene surfaces as orbit pivots. */
export class ArcballControls {
  readonly rig: TrackballRig;
  enabled = true;
  enableFocus = true;
  enableZoom = true;
  rotateSpeed = 1;
  scaleFactor = 1.1;
  readonly #hits: PickHit[] = [];
  readonly #first = new Vector3();
  readonly #current = new Vector3();
  readonly #axis = new Vector3();
  readonly #startRotation = new Quaternion();
  readonly #delta = new Quaternion();
  #surface?: MapControlSurface;
  #touchAction = "";
  #pointer?: number;
  #press?: Click;
  #last?: Click;
  constructor(
    readonly camera: PerspectiveCamera | OrthographicCamera,
    readonly candidates: () => readonly Pickable[],
    target = new Vector3(),
    surface?: MapControlSurface,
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
    this.focus(hit.point);
    return true;
  }
  /** Connects pointer drags, double clicks or taps, and wheel zoom. */
  connect(surface: MapControlSurface) {
    this.disconnect();
    this.#surface = surface;
    this.#touchAction = surface.style.touchAction;
    surface.style.touchAction = "none";
    surface.addEventListener("pointerdown", this.#down);
    surface.addEventListener("pointermove", this.#move);
    surface.addEventListener("pointerup", this.#up);
    surface.addEventListener("pointercancel", this.#cancel);
    surface.addEventListener("wheel", this.#wheel, { passive: false });
  }
  /** Releases the viewport and abandons unfinished clicks and drags. */
  disconnect() {
    const s = this.#surface;
    if (!s) return;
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
    this.#reset();
  };
  #zoom(scale: number) {
    if (!(scale > 0 && Number.isFinite(scale))) return;
    const c = this.camera;
    if (c instanceof OrthographicCamera) {
      c.zoom *= scale;
      c.updateProjectionMatrix(c.projectionDepthRange);
    } else this.rig.distance /= scale;
    this.rig.applyTo(c);
  }
  #wheel = (event: Event) => {
    if (this.enabled && this.enableZoom) {
      event.preventDefault();
      const wheel = event as Event & {
        deltaX: number;
        deltaY: number;
        shiftKey: boolean;
      };
      const c = this.camera;
      if (wheel.shiftKey) {
        if (c instanceof OrthographicCamera) return;
        // Keep the frustum height at the pivot fixed while changing the lens and camera distance.
        const halfHeight = this.rig.distance * Math.tan(c.fieldOfView / 2);
        const delta = wheel.deltaX || Math.sign(wheel.deltaY) * 125;
        const size = this.scaleFactor ** (-delta / 125);
        c.fieldOfView = Math.max(
          Math.PI / 36,
          Math.min(
            Math.PI / 2,
            2 * Math.atan((halfHeight * size) / this.rig.distance),
          ),
        );
        c.updateProjectionMatrix(c.projectionDepthRange);
        this.rig.distance = halfHeight / Math.tan(c.fieldOfView / 2);
        this.rig.applyTo(c);
      } else this.#zoom(this.scaleFactor ** (-wheel.deltaY / 125));
    }
  };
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
  #project(e: Pointer, out: Vector3) {
    const rect = this.#surface!.getBoundingClientRect();
    if (!rect.width || !rect.height) return false;
    const u = ((e.clientX - rect.left) * 2) / rect.width - 1,
      v = 1 - ((e.clientY - rect.top) * 2) / rect.height,
      r = this.#radius(),
      c = this.camera;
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
    if (
      !this.enabled ||
      e.button !== 0 ||
      e.isPrimary === false ||
      this.#pointer !== undefined ||
      !this.#project(e, this.#first)
    )
      return;
    this.#pointer = e.pointerId;
    this.#press = { x: e.clientX, y: e.clientY, time: e.timeStamp };
    this.#startRotation.copy(this.rig.rotation);
    this.#surface!.setPointerCapture?.(e.pointerId);
  };
  #move = (event: Event) => {
    const e = event as Pointer;
    if (
      !this.enabled ||
      e.pointerId !== this.#pointer ||
      !this.#project(e, this.#current)
    )
      return;
    if (
      this.#press &&
      Math.hypot(e.clientX - this.#press.x, e.clientY - this.#press.y) > 24
    )
      this.#press = this.#last = undefined;
    const axis = this.#axis.copy(this.#first).cross(this.#current);
    this.rig.rotation.copy(this.#startRotation);
    if (axis.lengthSq() > 0) {
      const angle = Math.max(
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
    this.rig.applyTo(this.camera);
  };
  #up = (event: Event) => {
    const e = event as Pointer;
    if (e.pointerId !== this.#pointer) return;
    this.#pointer = undefined;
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
