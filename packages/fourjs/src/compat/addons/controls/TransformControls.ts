import {
  PointerInput,
  TransformControls as NativeControls,
  type SurfacePointerListener,
  type SurfacePointerEvent,
  type SurfaceRect,
  type TransformAxis,
  type TransformMode,
  type TransformSpace,
} from "@fourjs/input";
import type { UnlitMaterial } from "@fourjs/materials";
import type { Mesh } from "@fourjs/render";
import { resolveWorldTransform } from "@fourjs/scene";
import { TransformGizmo } from "../../../transform-gizmo.js";
import { Color, type ColorRepresentation } from "../../basic.js";
import { PerspectiveCamera, type Camera } from "../../cameras.js";
import { Controls } from "../../controls.js";
import { Box3, Plane, Quaternion, Vector3 } from "../../math.js";
import { Object3D } from "../../object3d.js";
import { Raycaster, type Intersection } from "../../raycaster.js";

interface Viewport extends EventTarget {
  style: { touchAction: string };
  getBoundingClientRect(): SurfaceRect;
  setPointerCapture?(id: number): void;
  releasePointerCapture?(id: number): void;
}
interface Pointer {
  x: number;
  y: number;
  button?: number;
}
const handles = ["X", "Y", "Z", "XY", "YZ", "XZ", "E", "XYZE"] as const;
const events = [
  "pointerdown",
  "pointermove",
  "pointerup",
  "pointercancel",
  "pointerleave",
  "lostpointercapture",
];

// Keep the native input and its handle bindings alive when the host canvas changes.
class Surface {
  readonly handlers = new Map<string, SurfacePointerListener>();
  element: Viewport | null = null;
  addEventListener(type: string, listener: SurfacePointerListener) {
    this.handlers.set(type, listener);
  }
  removeEventListener(type: string) {
    this.handlers.delete(type);
  }
  getBoundingClientRect() {
    return this.element!.getBoundingClientRect();
  }
}

/** Native triangle-picked handles, in a stable helper even when their size changes. */
export class TransformControlsGizmo extends Object3D {
  readonly isTransformControlsGizmo = true;
  override type = "TransformControlsGizmo";
  readonly surface = new Surface();
  readonly #input: PointerInput;
  #handles: TransformGizmo;
  #colors?: Color[];
  readonly #defaults = new WeakMap<UnlitMaterial, Color>();
  constructor(
    readonly controls = new NativeControls(new PerspectiveCamera().native),
  ) {
    super();
    this.#input = new PointerInput(this.surface, {
      camera: controls.camera,
      pickables: () => this.pickables,
    });
    this.#handles = new TransformGizmo(controls, this.#input);
    this.native.add(this.#handles);
  }
  /** Visible handles only, with the same triangles used for drawing. */
  get pickables() {
    return this.#handles.pickables;
  }
  /** A unit control occupies one fifth of the visible half height. */
  setSize(size: number) {
    const next = new TransformGizmo(this.controls, this.#input, size * 0.2);
    this.#handles.dispose();
    this.#handles = next;
    this.native.add(this.#handles);
  }
  /** Assign linear colors to the three axes and active handle. */
  setColors(
    x: ColorRepresentation,
    y: ColorRepresentation,
    z: ColorRepresentation,
    active: ColorRepresentation,
  ) {
    this.#colors = [x, y, z, active].map((value) => new Color(value));
    this.updateMatrixWorld();
  }
  override updateWorldMatrix(
    parents: boolean,
    children: boolean,
    force = false,
  ) {
    super.updateWorldMatrix(parents, children, force);
    this.#handles.update();
    if (!this.#colors) return;
    for (const child of this.#handles.children) {
      const i =
        child.name === this.controls.axis
          ? 3
          : ["X", "Y", "Z"].indexOf(child.name);
      const { material } = child as Mesh<UnlitMaterial>;
      let original = this.#defaults.get(material);
      if (!original) {
        const [r, g, b] = material.color;
        original = new Color(r, g, b);
        this.#defaults.set(material, original);
      }
      const { native: color } = this.#colors[i] ?? original;
      if (color.some((n, j) => n !== material.color[j]))
        material.setColor(...color);
    }
  }
  /** Release event subscriptions and native geometry and materials. */
  dispose() {
    this.#handles.dispose();
    this.#input.dispose();
  }
}

/** Invisible analytical plane for picking in the selected handle's drag space. */
export class TransformControlsPlane extends Object3D {
  readonly isTransformControlsPlane = true;
  override type = "TransformControlsPlane";
  readonly plane = new Plane();
  constructor(readonly controls?: NativeControls) {
    super();
    this.visible = false;
  }
  override updateWorldMatrix(
    parents: boolean,
    children: boolean,
    force = false,
  ) {
    const c = this.controls;
    const node = c?.object;
    if (c && node && !c.dragging) {
      const world = resolveWorldTransform(node);
      const point = new Vector3()
        .copy(node.transform.pivot)
        .applyMatrix4(world);
      const view = resolveWorldTransform(c.camera);
      const normal = new Vector3(0, 0, 1).transformDirection(view);
      const { axis, options } = c;
      if (axis && axis !== "XYZ" && options.mode !== "rotate") {
        const basis =
          axis.length === 1
            ? axis
            : axis === "XY"
              ? "Z"
              : axis === "XZ"
                ? "Y"
                : "X";
        const direction = new Vector3(
          Number(basis === "X"),
          Number(basis === "Y"),
          Number(basis === "Z"),
        );
        if (options.space === "local" || options.mode === "scale") {
          const rotation = new Quaternion();
          world.decompose(new Vector3(), rotation, new Vector3());
          direction.applyQuaternion(rotation.normalize());
        }
        if (axis.length === 1) {
          if (c.camera.projectionMatrix.elements[15] !== 1)
            normal.setFromMatrixPosition(view).sub(point).normalize();
          normal.addScaledVector(direction, -normal.dot(direction)).normalize();
        } else normal.copy(direction);
      }
      this.position.copy(point);
      this.quaternion.setFromUnitVectors(new Vector3(0, 0, 1), normal);
      this.plane.setFromNormalAndCoplanarPoint(normal, point);
    }
    super.updateWorldMatrix(parents, children, force);
  }
  override raycast(raycaster: Raycaster, hits: Intersection[]) {
    const point = new Vector3();
    if (!raycaster.ray.intersectPlane(this.plane, point)) return;
    const distance = raycaster.ray.origin.distanceTo(point);
    if (distance >= raycaster.near && distance <= raycaster.far)
      hits.push({ object: this, point, distance });
  }
}

/** Edit a compatibility object's native transform, in local or world space. */
export class TransformControls extends Controls<Object3D | undefined> {
  readonly isTransformControls = true;
  readonly native: NativeControls;
  readonly #helper = new Object3D();
  readonly #gizmo: TransformControlsGizmo;
  readonly #plane: TransformControlsPlane;
  readonly #raycaster = new Raycaster();
  #captured?: number;
  #touchAction = "";
  mode: TransformMode = "translate";
  space: TransformSpace = "world";
  size = 1;
  translationSnap: number | null = null;
  rotationSnap: number | null = null;
  scaleSnap: number | null = null;
  showX = true;
  showY = true;
  showZ = true;
  showXY = true;
  showYZ = true;
  showXZ = true;
  showE = true;
  showXYZE = true;
  minX = -Infinity;
  minY = -Infinity;
  minZ = -Infinity;
  maxX = Infinity;
  maxY = Infinity;
  maxZ = Infinity;
  constructor(
    readonly camera: Camera,
    domElement: Viewport | null = null,
  ) {
    super(undefined);
    const native = (this.native = new NativeControls(camera.native));
    this.#gizmo = new TransformControlsGizmo(native);
    this.#plane = new TransformControlsPlane(native);
    this.#helper.type = "TransformControlsRoot";
    this.#helper.visible = false;
    this.#helper.add(this.#gizmo, this.#plane);
    native.on("change", () => this.#change());
    native.on("objectChange", () =>
      this.dispatchEvent({ type: "objectChange" }),
    );
    for (const type of ["mouseDown", "mouseUp"] as const)
      native.on(type, (mode) => this.dispatchEvent({ type, mode }));
    for (const type of ["axis-changed", "dragging-changed"] as const)
      native.on(type, (value) => this.dispatchEvent({ type, value }));
    // Direct field assignment and method calls share the same live options.
    for (const key of [
      "enabled",
      "mode",
      "space",
      "size",
      "translationSnap",
      "rotationSnap",
      "scaleSnap",
      "minX",
      "minY",
      "minZ",
      "maxX",
      "maxY",
      "maxZ",
      ...handles.map((axis) => `show${axis}` as const),
    ] as const) {
      let value = this[key];
      Object.defineProperty(this, key, {
        get: () => value,
        set: (next: typeof value) => {
          if (next === value) return;
          if (
            key === "size" &&
            !(typeof next === "number" && next > 0 && Number.isFinite(next))
          )
            throw new RangeError("Expected positive control size.");
          value = next;
          if (!this.enabled) this.#cancel();
          if (key === "size") this.#gizmo.setSize(this.size);
          this.#configure();
          this.dispatchEvent({ type: key + "-changed", value });
          this.#change();
        },
      });
    }
    this.#configure();
    if (domElement) this.connect(domElement);
  }
  #configure() {
    Object.assign(this.native.options, {
      mode: this.mode,
      space: this.space,
      translationSnap: this.translationSnap ?? 0,
      rotationSnap: this.rotationSnap ?? 0,
      scaleSnap: this.scaleSnap ?? 0,
      translationBounds: new Box3(
        new Vector3(this.minX, this.minY, this.minZ),
        new Vector3(this.maxX, this.maxY, this.maxZ),
      ),
      hiddenAxes: new Set(handles.filter((axis) => !this[`show${axis}`])),
    });
    if (this.axis && !this.native.isAxisVisible(this.axis)) this.axis = null;
  }
  #change() {
    this.#helper.updateMatrixWorld();
    this.dispatchEvent({ type: "change" });
  }
  get axis() {
    return this.native.axis;
  }
  set axis(axis: TransformAxis | null) {
    this.native.hover(axis);
  }
  get dragging() {
    return this.native.dragging;
  }
  /** Stable root to add to a compatibility scene. */
  getHelper() {
    return this.#helper;
  }
  /** Return the live raycaster for programmatic handle selection. */
  getRaycaster() {
    return this.#raycaster;
  }
  /** Select a target and show the editing handles. */
  attach(object: Object3D) {
    this.#cancel();
    this.object = object;
    this.native.attach(object.native);
    this.#helper.visible = true;
    this.dispatchEvent({ type: "object-changed", value: object });
    this.#change();
    return this;
  }
  /** Release the target and hide its handles. */
  detach() {
    this.#cancel();
    this.native.detach();
    this.object = undefined;
    this.#helper.visible = false;
    this.dispatchEvent({ type: "object-changed", value: undefined });
    this.#change();
    return this;
  }
  /** Roll back a pending transform. */
  reset() {
    this.#cancel();
  }
  /** Get the current editing operation. */
  getMode() {
    return this.mode;
  }
  /** Choose translation, rotation or scale. */
  setMode(mode: TransformMode) {
    this.mode = mode;
  }
  /** Snap parent or world coordinates in scene units. */
  setTranslationSnap(step: number | null) {
    this.translationSnap = step;
  }
  /** Snap angular displacements in radians. */
  setRotationSnap(step: number | null) {
    this.rotationSnap = step;
  }
  /** Snap scale components. */
  setScaleSnap(step: number | null) {
    this.scaleSnap = step;
  }
  /** Set the apparent size multiplier. */
  setSize(size: number) {
    this.size = size;
  }
  /** Select the coordinate frame used by the gizmo. */
  setSpace(space: TransformSpace) {
    this.space = space;
  }
  /** Change the axis and selection colors. */
  setColors(
    x: ColorRepresentation,
    y: ColorRepresentation,
    z: ColorRepresentation,
    active: ColorRepresentation,
  ) {
    this.#gizmo.setColors(x, y, z, active);
    this.#change();
  }
  /** Pick a visible handle with normalized device coordinates. */
  pointerHover(pointer: Pointer) {
    if (!this.enabled || !this.object || this.dragging) return;
    this.#helper.updateMatrixWorld();
    const ray = this.#raycaster;
    ray.setFromCamera(pointer, this.camera);
    const picker = ray.native;
    picker.layers = ray.layers.mask;
    picker.near = ray.near;
    picker.far = ray.far;
    this.axis =
      (picker.intersectObjects(
        this.#gizmo.pickables.map((h) => h.node),
        false,
      )[0]?.object.name as TransformAxis | undefined) ?? null;
  }
  /** Start a drag on the hovered axis. */
  pointerDown(pointer: Pointer) {
    if (!this.enabled || !this.axis || (pointer.button ?? 0) !== 0) return;
    this.#plane.updateMatrixWorld();
    this.native.begin(this.axis, pointer.x, pointer.y);
  }
  /** Apply a movement measured from the press, without accumulating drift. */
  pointerMove(pointer: Pointer) {
    if (this.enabled && (pointer.button ?? -1) === -1)
      this.native.move(pointer.x, pointer.y);
  }
  /** Commit an active drag. */
  pointerUp(pointer?: Pointer) {
    if ((pointer?.button ?? 0) === 0) {
      this.native.end();
      this.#release();
    }
  }
  #release() {
    const id = this.#captured;
    this.#captured = undefined;
    if (id !== undefined)
      this.#gizmo.surface.element?.releasePointerCapture?.(id);
  }
  #cancel() {
    const changed = this.dragging;
    this.native.cancel();
    this.#release();
    if (changed) this.dispatchEvent({ type: "objectChange" });
  }
  readonly #pointer = (event: Event) => {
    const input = this.#gizmo.surface;
    const e = event as Event & SurfacePointerEvent;
    if (
      !this.enabled ||
      !this.object ||
      (this.#captured !== undefined && this.#captured !== e.pointerId)
    )
      return;
    if (e.type === "lostpointercapture") {
      if (this.#captured === e.pointerId) this.#cancel();
      return;
    }
    this.#helper.updateMatrixWorld();
    input.handlers.get(e.type)!(e);
    if (e.type === "pointerdown" && this.dragging) {
      this.#captured = e.pointerId;
      input.element?.setPointerCapture?.(e.pointerId);
    }
    if (!this.dragging) this.#release();
  };
  /** Bind a canvas and retain its previous touch-handling policy. */
  override connect(element: Viewport) {
    if (this.domElement) this.disconnect();
    this.domElement = this.#gizmo.surface.element = element;
    this.#touchAction = element.style.touchAction;
    element.style.touchAction = "none";
    for (const type of events) element.addEventListener(type, this.#pointer);
  }
  override disconnect() {
    this.#cancel();
    const element = this.#gizmo.surface.element;
    if (!element) return;
    for (const type of events) element.removeEventListener(type, this.#pointer);
    element.style.touchAction = this.#touchAction;
    this.domElement = this.#gizmo.surface.element = null;
  }
  override dispose() {
    this.disconnect();
    this.detach();
    this.#helper.removeFromParent();
    this.#gizmo.dispose();
    this.native.dispose();
  }
}
