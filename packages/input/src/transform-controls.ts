import { EventEmitter, type Unsubscribe } from "@fourjs/core";
import { Matrix4, Quaternion, Vector3, type Box3 } from "@fourjs/math";
import { resolveWorldTransform, type Camera, type Node } from "@fourjs/scene";
import { createPickRay } from "./pick.js";
import type { PointerInput } from "./pointer-input.js";

/** Editing operation performed by a transform handle. */
export type TransformMode = "translate" | "rotate" | "scale";
/** An axis, coordinate plane, uniform handle, screen ring (E), or trackball (XYZE). */
export type TransformAxis =
  "X" | "Y" | "Z" | "XY" | "XZ" | "YZ" | "XYZ" | "E" | "XYZE";
/** Coordinate frame for translation and rotation. Scaling uses the object's local axes. */
export type TransformSpace = "world" | "local";
/** Settings are sampled on press. Rotation snap is in radians. */
export interface TransformControlOptions {
  mode?: TransformMode;
  space?: TransformSpace;
  translationSnap?: number;
  /** Optional parent-space position bounds applied after snapping a translation. */
  translationBounds?: Box3;
  rotationSnap?: number;
  scaleSnap?: number;
  /** Axis components and handles to hide from rendering, picking and pointer editing. */
  hiddenAxes?: ReadonlySet<TransformAxis>;
}

const axes = ["x", "y", "z"] as const;
function direction(axis: string): Vector3 {
  return new Vector3(
    Number(axis === "X"),
    Number(axis === "Y"),
    Number(axis === "Z"),
  );
}
function snap(n: number, step: number) {
  return step ? Math.round(n / step) * step : n;
}
function single(axis: TransformAxis) {
  return axis === "X" || axis === "Y" || axis === "Z";
}

/** A single edit measured from its press, so duplicate moves cannot compound changes. */
class Gesture {
  readonly startPosition: Vector3;
  readonly startRotation: Quaternion;
  readonly startScale: Vector3;
  readonly center: Vector3;
  readonly normal: Vector3;
  readonly eye: Vector3;
  readonly distance: number;
  readonly parent: Matrix4;
  readonly parentInverse: Matrix4;
  readonly parentRotationInverse = new Quaternion();
  readonly worldRotation = new Quaternion();
  readonly inverseRotation: Quaternion;
  readonly local: boolean;
  readonly start = new Vector3();
  readonly end = new Vector3();
  readonly rayOrigin = new Vector3();
  readonly rayDirection = new Vector3();
  readonly delta = new Vector3();
  readonly work = new Vector3();
  readonly turn = new Quaternion();
  constructor(
    readonly object: Node,
    readonly camera: Camera,
    readonly axis: TransformAxis,
    readonly mode: TransformMode,
    space: TransformSpace,
    readonly step: number,
    readonly translationBounds?: Box3,
  ) {
    this.startPosition = object.position.clone();
    this.startRotation = object.rotation.clone();
    this.startScale = object.scale.clone();
    this.parent = object.parent
      ? resolveWorldTransform(object.parent).clone()
      : new Matrix4();
    this.parentInverse = this.parent.clone().invert();
    this.parent.decompose(this.work, this.parentRotationInverse, this.delta);
    this.parentRotationInverse.normalize().invert();
    const world = resolveWorldTransform(object);
    this.center = object.transform.pivot.clone().applyMatrix4(world);
    world.decompose(this.work, this.worldRotation, this.delta);
    this.worldRotation.normalize();
    this.inverseRotation = this.worldRotation.clone().invert();
    const cameraWorld = camera.getViewWorldMatrix(new Matrix4());
    const screenNormal = new Vector3(0, 0, 1).transformDirection(cameraWorld);
    this.eye = new Vector3()
      .setFromMatrixPosition(cameraWorld)
      .sub(this.center);
    this.distance = this.eye.length();
    if (camera.projectionMatrix.elements[15] === 1) this.eye.copy(screenNormal);
    else this.eye.normalize();
    this.local =
      mode === "scale" ||
      (space === "local" && axis !== "XYZ" && axis !== "E" && axis !== "XYZE");
    this.normal = screenNormal;
    if (mode !== "rotate" && axis !== "XYZ") {
      const basis = direction(
        single(axis) ? axis : axis === "XY" ? "Z" : axis === "YZ" ? "X" : "Y",
      );
      if (this.local) basis.applyQuaternion(this.worldRotation);
      if (single(axis))
        this.normal.copy(this.eye).addScaledVector(basis, -this.eye.dot(basis));
      else this.normal.copy(basis);
    }
  }
  point(x: number, y: number, out: Vector3): boolean {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
    createPickRay(
      this.camera,
      x,
      y,
      this.rayOrigin,
      this.rayDirection,
      this.camera.projectionDepthRange,
    );
    const den = this.normal.dot(this.rayDirection);
    if (Math.abs(den) < 1e-10) return false;
    const t =
      this.normal.dot(this.delta.subVectors(this.center, this.rayOrigin)) / den;
    if (t < 0 || !Number.isFinite(t)) return false;
    out
      .copy(this.rayOrigin)
      .addScaledVector(this.rayDirection, t)
      .sub(this.center);
    return true;
  }
  move(x: number, y: number): boolean {
    if (!this.point(x, y, this.end)) return false;
    if (this.mode === "translate") this.translate();
    else if (this.mode === "scale") return this.scale();
    else this.rotate();
    return true;
  }
  translate() {
    const delta = this.delta.subVectors(this.end, this.start);
    if (this.local) delta.applyQuaternion(this.inverseRotation);
    for (const k of axes)
      if (!this.axis.includes(k.toUpperCase())) delta[k] = 0;
    if (this.local) delta.applyQuaternion(this.worldRotation);
    const dest = delta.add(this.center);
    if (!this.local && this.step)
      for (const k of axes)
        if (this.axis.includes(k.toUpperCase()))
          dest[k] = snap(dest[k], this.step);
    dest.applyMatrix4(this.parentInverse).sub(this.object.transform.pivot);
    if (this.local && this.step) {
      dest.applyQuaternion(this.turn.copy(this.startRotation).invert());
      for (const k of axes)
        if (this.axis.includes(k.toUpperCase()))
          dest[k] = snap(dest[k], this.step);
      dest.applyQuaternion(this.startRotation);
    }
    if (this.translationBounds)
      dest.clamp(this.translationBounds.min, this.translationBounds.max);
    this.object.position.copy(dest);
  }
  scale(): boolean {
    const a = this.work.copy(this.start).applyQuaternion(this.inverseRotation),
      b = this.delta.copy(this.end).applyQuaternion(this.inverseRotation);
    const uniform = this.axis === "XYZ";
    if (uniform && a.lengthSq() < 1e-18) return false;
    const ratio = uniform
      ? (b.length() / a.length()) * (a.dot(b) < 0 ? -1 : 1)
      : 1;
    for (const k of axes) {
      if (!this.axis.includes(k.toUpperCase())) b[k] = this.startScale[k];
      else {
        if (!uniform && Math.abs(a[k]) < 1e-9) return false;
        b[k] = this.startScale[k] * (uniform ? ratio : b[k] / a[k]);
        if (this.step) b[k] = snap(b[k], this.step) || this.step;
      }
    }
    this.object.scale.copy(b);
    return true;
  }
  rotate() {
    const delta = this.delta.subVectors(this.end, this.start);
    const axis = direction(this.axis);
    if (this.local) axis.applyQuaternion(this.worldRotation);
    if (this.axis === "XYZE") axis.copy(delta).cross(this.eye).normalize();
    const tangent = this.work.crossVectors(axis, this.eye);
    let angle: number;
    if (
      this.axis === "E" ||
      (single(this.axis) && tangent.lengthSq() < 1e-18)
    ) {
      axis.copy(this.eye);
      angle = Math.atan2(
        this.work.crossVectors(this.start, this.end).dot(axis),
        this.start.dot(this.end),
      );
    } else angle = (delta.dot(tangent.normalize()) * 20) / this.distance;
    axis.applyQuaternion(this.parentRotationInverse);
    this.object.rotation.copy(
      this.turn
        .setFromAxisAngle(axis, snap(angle, this.step))
        .multiply(this.startRotation)
        .normalize(),
    );
  }
}

/** Edits a manually controlled node using camera rays and application-selected handles. */
export class TransformControls extends EventEmitter<{
  "axis-changed": TransformAxis | null;
  "dragging-changed": boolean;
  mouseDown: TransformMode;
  mouseUp: TransformMode;
  objectChange: Node;
  change: void;
}> {
  readonly camera: Camera;
  readonly options: TransformControlOptions;
  #object: Node | null = null;
  #gesture: Gesture | null = null;
  #axis: TransformAxis | null = null;
  #ending = false;
  #capture: { input: PointerInput; id: number; handle: Node } | null = null;
  readonly #bindings = new Map<Node, Unsubscribe>();
  constructor(camera: Camera, options: TransformControlOptions = {}) {
    super();
    this.camera = camera;
    this.options = options;
  }
  /** The attached scene node, or null when detached. */
  get object(): Node | null {
    return this.#object;
  }
  /** The handle under the pointer, retained while editing. */
  get axis(): TransformAxis | null {
    return this.#axis;
  }
  /** Returns whether the configured axis filters permit rendering and picking this handle. */
  isAxisVisible(axis: TransformAxis): boolean {
    const hidden = this.options.hiddenAxes;
    if (hidden)
      for (const part of hidden) {
        if (
          (part === "E" ? axis === "E" : axis.includes(part)) ||
          (axis === "E" && single(part))
        )
          return false;
      }
    return true;
  }
  /** Selects a hovered handle between edits, including a miss when the pointer leaves the gizmo. */
  hover(axis: TransformAxis | null): void {
    if (this.dragging || !this.#object) return;
    this.#setAxis(axis && this.isAxisVisible(axis) ? axis : null);
  }
  #setAxis(axis: TransformAxis | null): void {
    if (axis === this.#axis) return;
    this.#axis = axis;
    this.emit("axis-changed", axis);
    this.emit("change", undefined);
  }
  /** Whether an edit is in progress. */
  get dragging(): boolean {
    return this.#gesture !== null;
  }
  /** Selects a node for editing, rolling back an unfinished edit first. */
  attach(object: Node): this {
    this.cancel();
    this.#object = object;
    return this;
  }
  /** Releases the attached node and rolls back an unfinished edit. */
  detach(): this {
    this.cancel();
    this.#object = null;
    return this;
  }
  /** Begins one gesture at normalized device coordinates on the selected handle. */
  begin(axis: TransformAxis, x: number, y: number): boolean {
    const o = this.#object,
      mode = this.options.mode ?? "translate";
    if (
      !o ||
      this.#gesture ||
      !this.isAxisVisible(axis) ||
      o.transformAuthority !== "manual" ||
      !o.transform.matrixAutoUpdate
    )
      return false;
    if (
      mode === "rotate"
        ? !(single(axis) || axis === "E" || axis === "XYZE")
        : axis === "E" || axis === "XYZE"
    )
      return false;
    const step =
      (mode === "translate"
        ? this.options.translationSnap
        : mode === "scale"
          ? this.options.scaleSnap
          : this.options.rotationSnap) ?? 0;
    if (!Number.isFinite(step) || step < 0)
      throw new RangeError("Transform snap must be finite and nonnegative");
    if (resolveWorldTransform(o).determinantAffine() === 0) return false;
    const g = new Gesture(
      o,
      this.camera,
      axis,
      mode,
      this.options.space ?? "world",
      step,
      this.options.translationBounds?.clone(),
    );
    if (g.distance === 0 || !g.point(x, y, g.start)) return false;
    this.#setAxis(axis);
    this.#gesture = g;
    this.emit("dragging-changed", true);
    this.emit("change", undefined);
    this.emit("mouseDown", mode);
    return true;
  }
  /** Updates the edit using normalized device coordinates. */
  move(x: number, y: number): boolean {
    const gesture = this.#gesture;
    if (!gesture?.move(x, y)) return false;
    this.emit("change", undefined);
    this.emit("objectChange", gesture.object);
    return true;
  }
  /** Commits the edit and releases its pointer capture. */
  end(): void {
    if (this.#ending) return;
    this.#ending = true;
    try {
      if (this.#gesture) {
        this.emit("mouseUp", this.#gesture.mode);
        this.#gesture = null;
        this.emit("dragging-changed", false);
        this.emit("change", undefined);
      }
      this.#setAxis(null);
    } finally {
      this.#gesture = null;
      this.#axis = null;
      const c = this.#capture;
      this.#capture = null;
      if (c && c.input.getPointerCapture(c.id) === c.handle)
        c.input.releasePointerCapture(c.id);
      this.#ending = false;
    }
  }
  /** Restores the position, rotation and scale captured at press. */
  cancel(): void {
    const g = this.#gesture;
    if (g) {
      g.object.position.copy(g.startPosition);
      g.object.rotation.copy(g.startRotation);
      g.object.scale.copy(g.startScale);
    }
    this.end();
  }
  /** Binds a pickable scene node to one handle and captures its pointer for the gesture. */
  bindHandle(
    input: PointerInput,
    handle: Node,
    axis: TransformAxis,
  ): Unsubscribe {
    this.#bindings.get(handle)?.();
    const owns = (id: number) =>
      this.#capture?.handle === handle && this.#capture.id === id;
    const listeners = [
      handle.on("pointerenter", (e) => {
        if (e.pointerType !== "touch") this.hover(axis);
      }),
      handle.on("pointerleave", (e) => {
        const next = input.getHovered(e.pointerId);
        if (this.axis === axis && (!next || !this.#bindings.has(next)))
          this.hover(null);
      }),
      handle.on("pointerdown", (e) => {
        if (
          (e.button === undefined || e.button === 0) &&
          this.begin(axis, e.ndcX, e.ndcY) &&
          this.dragging
        ) {
          this.#capture = { input, id: e.pointerId, handle };
          input.setPointerCapture(handle, e.pointerId);
          e.stopPropagation();
        }
      }),
      handle.on("pointermove", (e) => {
        if (owns(e.pointerId)) this.move(e.ndcX, e.ndcY);
        else if (e.pointerType !== "touch") this.hover(axis);
      }),
      handle.on("pointerup", (e) => {
        if (owns(e.pointerId)) this.end();
      }),
      handle.on("pointercancel", (e) => {
        if (owns(e.pointerId)) this.cancel();
      }),
    ];
    const off = () => {
      if (this.#bindings.get(handle) !== off) return;
      if (this.#capture?.handle === handle) this.cancel();
      for (const f of listeners) f();
      this.#bindings.delete(handle);
    };
    this.#bindings.set(handle, off);
    return off;
  }
  /** Removes all handle listeners and discards any unfinished edit. */
  dispose(): void {
    this.detach();
    for (const off of this.#bindings.values()) off();
    this.removeAllListeners();
  }
}
