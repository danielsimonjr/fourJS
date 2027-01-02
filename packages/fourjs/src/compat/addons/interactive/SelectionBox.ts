import type { Node } from "@fourjs/scene";
import { SelectionBox as NativeSelectionBox } from "../../../selection-box.js";
import { BatchedMesh } from "../../batched-mesh.js";
import type { Camera } from "../../cameras.js";
import { InstancedMesh } from "../../instanced-mesh.js";
import { Vector3 } from "../../math.js";
import type { Object3D } from "../../object3d.js";

/** NDC rectangle marquee selection backed by native {@link NativeSelectionBox}. */
class CompatSelectionBox {
  readonly camera: Camera;
  readonly scene: Object3D;
  readonly startPoint = new Vector3();
  readonly endPoint = new Vector3();
  collection: Object3D[] = [];
  readonly instances: Record<string, number[]> = {};
  /** Selected persistent batch IDs by compatibility mesh UUID. */
  readonly batches: Record<string, number[]> = {};
  deep: number;

  readonly #native: NativeSelectionBox;

  constructor(camera: Camera, scene: Object3D, deep = Number.MAX_VALUE) {
    this.camera = camera;
    this.scene = scene;
    this.deep = deep;
    this.#native = new NativeSelectionBox(
      camera.native,
      scene.native,
      deep === Number.MAX_VALUE ? Infinity : deep,
    );
  }

  select(startPoint?: Vector3, endPoint?: Vector3): Object3D[] {
    if (startPoint) this.startPoint.copy(startPoint);
    if (endPoint) this.endPoint.copy(endPoint);
    this.#native.camera = this.camera.native;
    this.#native.scene = this.scene.native;
    this.#native.deep = this.deep === Number.MAX_VALUE ? Infinity : this.deep;

    const nativeToCompat = new Map<Node, Object3D>();
    this.scene.traverse((obj) => {
      if (obj instanceof InstancedMesh || obj instanceof BatchedMesh)
        obj.syncResources();
      nativeToCompat.set(obj.native, obj);
    });

    const nativeSelected = this.#native.select(
      { x: this.startPoint.x, y: this.startPoint.y },
      { x: this.endPoint.x, y: this.endPoint.y },
    );
    this.collection = [];
    for (const key of Object.keys(this.instances)) delete this.instances[key];
    for (const key of Object.keys(this.batches)) delete this.batches[key];
    for (const node of nativeSelected) {
      const compat = nativeToCompat.get(node);
      if (compat) this.collection.push(compat);
    }
    for (const [hostNode, ids] of this.#native.instances) {
      const compat =
        nativeToCompat.get(hostNode) ??
        (hostNode.parent && nativeToCompat.get(hostNode.parent));
      if (compat && ids.length > 0) this.instances[compat.uuid] = [...ids];
    }
    for (const [node, ids] of this.#native.batches) {
      // The compatibility mesh owns a native batch child for drawing.
      const compat = node.parent && nativeToCompat.get(node.parent);
      if (compat instanceof BatchedMesh) this.batches[compat.uuid] = ids;
    }
    return this.collection;
  }
}

export { CompatSelectionBox as SelectionBox };
