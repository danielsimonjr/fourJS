import { MeshBasicMaterial } from "../../basic.js";
import { SphereGeometry } from "../../geometry.js";
import { Matrix4, Quaternion, Vector3 } from "../../math.js";
import { Mesh } from "../../mesh.js";
import { Object3D } from "../../object3d.js";
import { Raycaster, type Intersection } from "../../raycaster.js";
import type { XRHandControllerLike } from "./XRHandPrimitiveModel.js";

const PINCH_START_DISTANCE = 0.015;
const PINCH_END_DISTANCE = 0.025;

/**
 * WebXR hand pinch-ray pointer model with cursor placement, pinch hysteresis,
 * and scene raycasting.
 */
export class OculusHandPointerModel extends Object3D {
  readonly hand: XRHandControllerLike;
  readonly controller: Object3D;
  readonly raycaster = new Raycaster();
  cursorObject: Mesh | null = null;
  pointerObject: Object3D | null = null;
  #pinched = false;
  #attached = false;
  #releaseCursor?: () => void;
  readonly #thumbPos = new Vector3();
  readonly #indexPos = new Vector3();
  readonly #rayOrigin = new Vector3();
  readonly #rayDir = new Vector3();
  readonly #rotMatrix = new Matrix4();
  readonly #parentRotation = new Quaternion();
  readonly #onPinchStart = () => {
    this.#pinched = true;
  };
  readonly #onPinchEnd = () => {
    this.#pinched = false;
  };

  constructor(hand: XRHandControllerLike, controller: Object3D) {
    super();
    this.hand = hand;
    this.controller = controller;
    this.hand.addEventListener("pinchstart", this.#onPinchStart);
    this.hand.addEventListener("pinchend", this.#onPinchEnd);
  }

  /** Creates the pointer cursor mesh and attaches it to this pointer group. */
  createPointer(): void {
    if (this.cursorObject) return;
    const geometry = new SphereGeometry(0.015, 12, 8);
    const material = new MeshBasicMaterial({ color: 0xffffff });
    const cursor = new Mesh(geometry, material);
    this.#releaseCursor = () => {
      this.remove(cursor);
      geometry.dispose();
      material.dispose();
    };
    cursor.name = "oculus-hand-pointer-cursor";
    this.cursorObject = cursor;
    this.pointerObject = cursor;
    this.add(cursor);
  }

  /** Returns whether the pointer is currently in the pinched state. */
  isPinched(): boolean {
    return this.#pinched;
  }

  /** Marks whether this pointer is attached to an interactive target. */
  setAttached(attached: boolean): void {
    this.#attached = Boolean(attached);
  }

  /** Returns whether this pointer is attached to an interactive target. */
  isAttached(): boolean {
    return this.#attached;
  }

  /** Places the cursor mesh at `distance` meters along the pointer's -Z ray. */
  setCursor(distance: number): void {
    if (!this.cursorObject) this.createPointer();
    if (this.cursorObject) {
      this.cursorObject.position.set(0, 0, -Math.max(0, distance));
    }
  }

  /** Updates ray pose and evaluates thumb-to-index proximity pinch hysteresis. */
  override updateWorldMatrix(
    updateParents: boolean,
    updateChildren: boolean,
    force = false,
  ): void {
    this.controller.updateWorldMatrix(true, false, force);
    this.controller.getWorldPosition(this.position);
    this.controller.getWorldQuaternion(this.quaternion);
    const parent = this.parent;
    if (parent) {
      parent.worldToLocal(this.position);
      parent.getWorldQuaternion(this.#parentRotation).invert();
      this.quaternion.premultiply(this.#parentRotation);
    }
    super.updateWorldMatrix(updateParents, updateChildren, force);

    const joints = this.hand.joints;
    const thumb = joints?.["thumb-tip"];
    const index = joints?.["index-finger-tip"];
    if (thumb?.visible && index?.visible) {
      thumb.getWorldPosition(this.#thumbPos);
      index.getWorldPosition(this.#indexPos);
      const dist = this.#thumbPos.distanceTo(this.#indexPos);
      this.#pinched = this.#pinched
        ? dist <= PINCH_END_DISTANCE
        : dist <= PINCH_START_DISTANCE;
    } else if (joints) {
      this.#pinched = false;
    }

    this.#rotMatrix.identity().extractRotation(this.matrixWorld);
    this.getWorldPosition(this.#rayOrigin);
    this.#rayDir.set(0, 0, -1).applyMatrix4(this.#rotMatrix).normalize();
    this.raycaster.set(this.#rayOrigin, this.#rayDir);
  }

  /** Raycasts the pointer against a single compat object. */
  intersectObject(object: Object3D, recursive = true): Intersection[] {
    return this.raycaster.intersectObject(object, recursive);
  }

  /** Raycasts the pointer against a list of compat objects. */
  intersectObjects(
    objects: readonly Object3D[],
    recursive = true,
  ): Intersection[] {
    return this.raycaster.intersectObjects([...objects], recursive);
  }

  /** Checks raycast intersections and positions the cursor on the closest hit. */
  checkIntersections(
    objects: readonly Object3D[],
    recursive = true,
  ): Intersection[] {
    const hits = this.intersectObjects(objects, recursive);
    if (hits.length > 0) this.setCursor(hits[0].distance);
    return hits;
  }

  /** Unregisters hand event listeners and releases cursor resources. */
  dispose(): void {
    this.hand.removeEventListener("pinchstart", this.#onPinchStart);
    this.hand.removeEventListener("pinchend", this.#onPinchEnd);
    this.#pinched = false;
    this.#releaseCursor?.();
    this.#releaseCursor = undefined;
    this.cursorObject = null;
    this.pointerObject = null;
  }
}
