import {
  ArcballControls as NativeBall,
  type ArcballClipboard,
  type ArcballClock,
} from "../../../arcball-controls.js";
import { ArcballGizmo } from "../../../arcball-gizmo.js";
import type { MapControlSurface } from "../../../map-controls.js";
import { PerspectiveCamera } from "../../cameras.js";
import { GridHelper } from "../../helpers.js";
import { MathUtils, Quaternion, Vector2, Vector3 } from "../../math.js";
import { Group, type Scene, type Object3D } from "../../object3d.js";
import { Raycaster } from "../../raycaster.js";
import {
  BallControls,
  cursor,
  type GestureElement,
  type Lens,
  type ModifiedEvent,
} from "./gestures.js";
import { forward } from "./navigation.js";

type Binding = Parameters<NativeBall["setMouseAction"]>;
const options = [
  "enabled",
  "enableFocus",
  "enableRotate",
  "enablePan",
  "enableZoom",
  "cursorZoom",
  "enableAnimations",
  "rotateSpeed",
  "scaleFactor",
  "minDistance",
  "maxDistance",
  "minZoom",
  "maxZoom",
  "dampingFactor",
  "wMax",
  "focusAnimationTime",
] as const;

function frames(changed: () => void): ArcballClock | undefined {
  const host = globalThis as {
    requestAnimationFrame?: (callback: (time: number) => void) => number;
    cancelAnimationFrame?: (id: number) => void;
  };
  if (!host.requestAnimationFrame || !host.cancelAnimationFrame) return;
  return {
    now: () => performance.now(),
    request: (fn) =>
      host.requestAnimationFrame!((t) => {
        fn(t);
        changed();
      }),
    cancel: (id) => host.cancelAnimationFrame!(id),
  };
}

/** Virtual sphere camera navigation, with scene picking and optional three-axis rings. */
export class ArcballControls extends BallControls {
  declare enableFocus: boolean;
  declare enableRotate: boolean;
  declare enablePan: boolean;
  declare enableZoom: boolean;
  declare cursorZoom: boolean;
  declare enableAnimations: boolean;
  declare rotateSpeed: number;
  declare scaleFactor: number;
  declare minDistance: number;
  declare maxDistance: number;
  declare minZoom: number;
  declare maxZoom: number;
  declare dampingFactor: number;
  declare wMax: number;
  declare focusAnimationTime: number;
  minFov = 5;
  maxFov = 90;
  enableGrid = false;
  #driver!: NativeBall;
  readonly #raycaster = new Raycaster();
  readonly #changes = new Map<
    string,
    [Binding[0] | null, Binding[1], Binding[2]]
  >();
  #helper?: Group;
  #rings?: ArcballGizmo;
  #grid?: GridHelper;
  #visible = true;
  #radius = 0.67;
  #active = false;
  readonly #orientation = new Quaternion();
  constructor(
    camera: Lens,
    domElement: GestureElement | null = null,
    readonly scene: Scene | null = null,
  ) {
    super(camera);
    this.setCamera(camera);
    this.addEventListener("end", () => this.disposeGrid());
    if (domElement) this.connect(domElement);
  }
  protected override attach(surface: MapControlSurface) {
    this.#driver.connect(surface);
    this.makeGizmos();
  }
  protected override detach() {
    this.#driver.disconnect();
    this.disposeGrid();
  }
  protected override prepare(event: ModifiedEvent) {
    this.update();
    if (
      this.enableGrid &&
      event.type === "pointerdown" &&
      this.#driver.actionFor(
        (event as Event & { button: number }).button,
        event,
      ) === "PAN"
    )
      this.drawGrid();
  }
  protected override wheelEnabled(e: ModifiedEvent) {
    return this.enableZoom && !!this.#driver.actionFor("WHEEL", e);
  }
  protected override moved() {
    const camera = this.object;
    this.target.copy(this.#driver.rig.target);
    camera.parent?.localToWorld(this.target);
    camera.up
      .set(0, 1, 0)
      .applyQuaternion(camera.getWorldQuaternion(this.#orientation));
    this.#refresh();
    this.changed();
  }
  #refresh() {
    this.#rings?.update(this.#active || this.#driver.rotating);
    if (this.#helper && this.scene) {
      // The native rig stores its pivot in the camera parent's coordinates.
      // Keep the visible helper under the scene, including for a camera on a dolly.
      const parent = this.object.parent;
      this.scene.updateWorldMatrix(true, false);
      const local = this.#helper.matrix.copy(this.scene.matrixWorld).invert();
      if (parent) {
        parent.updateWorldMatrix(true, false);
        local.multiply(parent.matrixWorld);
      }
      this.#helper.matrixWorldNeedsUpdate = true;
      this.#helper.native.transform.markDirty();
      if (this.#grid)
        this.scene.worldToLocal(this.#grid.position.copy(this.target));
    }
  }
  /** Change the controlled lens, keeping the target, input bindings and limits. */
  setCamera(camera: Lens) {
    const element = this.domElement;
    if (this.#driver) this.disconnect();
    const driver = new NativeBall(
      camera.native,
      () => [],
      this.target,
      undefined,
      frames(() => this.moved()),
    );
    if (this.#driver)
      for (const key of options)
        Object.assign(driver, { [key]: this.#driver[key] });
    this.#driver = driver;
    this.object = camera;
    forward(this, driver, ...options);
    driver.radiusFactor = this.#radius;
    driver.focusPointAt = (x, y) => this.unprojectOnObj(x, y);
    for (const [action, input, key] of this.#changes.values()) {
      if (action) driver.setMouseAction(action, input, key);
      else driver.unsetMouseAction(input, key);
    }
    this.#rings?.dispose();
    this.#rings = undefined;
    this.makeGizmos();
    if (element) this.connect(element);
    this.moved();
  }
  /** Apply author edits to the target and lens before the next drag. */
  override update() {
    const c = this.object;
    const driver = this.#driver;
    const rig = driver.rig;
    driver.minFov = MathUtils.degToRad(this.minFov);
    driver.maxFov = MathUtils.degToRad(this.maxFov);
    rig.target.copy(this.target);
    c.parent?.worldToLocal(rig.target);
    c.lookAt(this.target);
    rig.rotation.copy(c.quaternion);
    const distance = c.position.distanceTo(rig.target);
    rig.distance = Math.max(
      1e-8,
      c instanceof PerspectiveCamera
        ? Math.min(this.maxDistance, Math.max(this.minDistance, distance))
        : distance,
    );
    if (!(c instanceof PerspectiveCamera)) {
      const zoom = Math.max(
        1e-8,
        Math.min(this.maxZoom, Math.max(this.minZoom, c.zoom)),
      );
      if (zoom !== c.zoom) {
        c.zoom = zoom;
        c.updateProjectionMatrix();
      }
    }
    if (distance !== rig.distance) rig.applyTo(c.native);
    this.#refresh();
    this.changed();
  }
  /** Center the view on a world position. */
  setCenter(x: number, y: number, z: number) {
    if (![x, y, z].every(Number.isFinite))
      throw new RangeError("Expected a finite center.");
    this.target.set(x, y, z);
    this.update();
  }
  /** Set the vertical perspective field of view in degrees. */
  setFov(value: number) {
    if (!Number.isFinite(value) || value <= 0 || value >= 180)
      throw new RangeError("Expected a field of view in (0,180).");
    if (this.object instanceof PerspectiveCamera) {
      this.object.fov = Math.min(this.maxFov, Math.max(this.minFov, value));
      this.object.updateProjectionMatrix();
      this.update();
    }
  }
  /** Set the virtual radius in fractions of the shorter viewport half extent. */
  setTbRadius(value: number) {
    if (!Number.isFinite(value) || value <= 0)
      throw new RangeError("Expected a positive trackball radius.");
    this.#driver.radiusFactor = this.#radius = value;
    this.#refresh();
    this.changed(true);
  }
  /** Radius of the virtual sphere before camera zoom. */
  calculateTbRadius(camera: Lens = this.object) {
    return (
      this.#radius *
      (camera instanceof PerspectiveCamera
        ? Math.tan(MathUtils.degToRad(camera.fov) / 2) *
          Math.min(1, camera.aspect) *
          camera.position.distanceTo(this.#driver.rig.target)
        : Math.min(camera.top, camera.right))
    );
  }
  /** Assign a mouse button or wheel operation with an optional CTRL or SHIFT modifier. */
  setMouseAction(
    action: Binding[0],
    input: Binding[1],
    key: Binding[2] = null,
  ) {
    if (!this.#driver.setMouseAction(action, input, key)) return false;
    this.#changes.set(String(input) + (key ?? ""), [action, input, key]);
    return true;
  }
  /** Remove a binding, restoring fallback to the unmodified action if present. */
  unsetMouseAction(input: Binding[1], key: Binding[2] = null) {
    if (!this.#driver.unsetMouseAction(input, key)) return false;
    this.#changes.set(String(input) + (key ?? ""), [null, input, key]);
    return true;
  }
  /** Pick in the same coordinate system as the controller's touch and mouse listeners. */
  getCursorNDC(x: number, y: number, element = this.domElement) {
    const out = new Vector2();
    if (element) cursor(element, x, y, out);
    return out;
  }
  /** Project onto the trackball's central camera-aligned plane. */
  unprojectOnTbPlane(x: number, y: number) {
    const out = new Vector3();
    this.#driver.projectCursor(x, y, out, true);
    return out;
  }
  /** Project onto the virtual sphere and its hyperbolic continuation. */
  unprojectOnTbSurface(x: number, y: number) {
    const out = new Vector3();
    this.#driver.projectCursor(x, y, out);
    return out;
  }
  /** Raycaster used by double-click focus, including caller layer and distance settings. */
  getRaycaster() {
    return this.#raycaster;
  }
  /** Closest visible scene surface excluding the control overlays. */
  unprojectOnObj(x: number, y: number) {
    const coords = new Vector2();
    if (
      !this.scene ||
      !this.domElement ||
      !cursor(this.domElement, x, y, coords)
    )
      return null;
    const objects: Object3D[] = [];
    this.scene.traverseVisible((node) => {
      if (node !== this.#grid && node !== this.#helper) objects.push(node);
    });
    this.object.updateWorldMatrix(true, false);
    this.#raycaster.setFromCamera(coords, this.object);
    return this.#raycaster.intersectObjects(objects, false)[0]?.point ?? null;
  }
  /** Move the pivot to a world point while maintaining the view direction. */
  focus(point: Vector3) {
    this.#driver.focus(point);
    this.moved();
  }
  /** Snapshot the reset position and lens. */
  saveState() {
    this.update();
    this.#driver.saveState();
  }
  /** Restore the last saved position and lens, stopping any active gesture. */
  reset() {
    if (this.domElement) this.connect(this.domElement);
    this.#driver.reset();
    this.moved();
  }
  /** Restore validated native camera JSON. */
  setStateFromJSON(json: string) {
    this.#driver.setStateFromJSON(json);
    this.moved();
  }
  /** Copy the current native view to a text clipboard. */
  async copyState(clipboard?: ArcballClipboard) {
    this.update();
    await this.#driver.copyState(clipboard);
  }
  /** Paste a validated native camera view. */
  async pasteState(clipboard?: ArcballClipboard) {
    await this.#driver.pasteState(clipboard);
    this.moved();
  }
  /** Create reusable native rings when a scene was provided. */
  makeGizmos() {
    if (!this.scene || this.#rings) return;
    this.#helper ??= new Group();
    this.#helper.name = "Arcball gizmos";
    this.#helper.matrixAutoUpdate = false;
    this.#rings = new ArcballGizmo(this.#driver);
    this.#helper.native.add(this.#rings);
    this.#helper.visible = this.#visible;
    if (!this.#helper.parent) this.scene.add(this.#helper);
  }
  /** Show or hide the pivot rings. */
  setGizmosVisible(visible: boolean) {
    this.#visible = visible;
    if (this.#helper) this.#helper.visible = visible;
    this.changed(true);
  }
  /** Highlight or dim the rings outside of a rotation. */
  activateGizmos(active: boolean) {
    this.#active = active;
    this.#refresh();
    this.changed(true);
  }
  /** Draw an auxiliary camera-aligned plane at the pivot. */
  drawGrid() {
    if (!this.scene || this.#grid) return;
    const plane = new GridHelper(
      Math.max(1e-8, this.#driver.gizmoRadius * 6),
      24,
    );
    this.scene.worldToLocal(plane.position.copy(this.target));
    this.object.getWorldQuaternion(plane.quaternion);
    plane.quaternion.premultiply(
      this.scene.getWorldQuaternion(this.#orientation).invert(),
    );
    plane.rotateX(Math.PI / 2);
    this.#grid = plane;
    this.scene.add(plane);
  }
  /** Release the grid immediately. */
  disposeGrid() {
    this.#grid?.removeFromParent();
    this.#grid?.dispose();
    this.#grid = undefined;
  }
  override dispose() {
    super.dispose();
    this.#rings?.dispose();
    this.#helper?.removeFromParent();
    this.#rings = undefined;
    this.#helper = undefined;
  }
}
