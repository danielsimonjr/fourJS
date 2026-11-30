import type { Material } from "@fourjs/materials";
import { Frustum, Matrix4, Vector3, type DepthRange } from "@fourjs/math";
import {
  copyCameraProjection,
  resolveWorldTransform,
  type Camera,
} from "@fourjs/scene";
import { posedGeometryForQuery } from "./subtree-geometry.js";
import { computeWorldBoundingSphere } from "./bounds.js";
import type { Renderable } from "./renderable.js";
import type { Sprite } from "./sprite.js";

/** A native viewport camera with an optional per-view projection depth convention. */
export interface FrustumView {
  readonly camera: Camera;
  readonly depthRange?: DepthRange;
}

/** A union of camera frusta. Cached planes and world-bounds scratch persist across updates. */
export class FrustumArray {
  readonly #pool: Frustum[] = [];
  readonly #matrix = new Matrix4();
  readonly #bound = { center: new Vector3(), radius: 0 };
  #count = 0;

  /** Number of active views, excluding surplus pooled entries. */
  get count(): number {
    return this.#count;
  }

  /** Caches world-space planes from each camera's authored projection and current parent-aware view. Accepts native cameras or viewports. */
  setFromCameras(
    views: readonly (Camera | FrustumView)[],
    depthRange?: DepthRange,
  ): this {
    for (let i = 0; i < views.length; i++) {
      const view = views[i];
      const camera = "camera" in view ? view.camera : view;
      const range =
        ("camera" in view ? view.depthRange : undefined) ??
        depthRange ??
        camera.projectionDepthRange;
      camera.updateViewMatrix();
      copyCameraProjection(camera, this.#matrix, range).multiply(
        camera.viewMatrix,
      );
      (this.#pool[i] ??= new Frustum()).setFromViewProjection(
        this.#matrix,
        range,
      );
    }
    this.#count = views.length;
    return this;
  }

  /** Gets a cached entry. Shrinking the view count retains surplus entries for reuse. */
  getFrustum(index: number): Frustum | undefined {
    return this.#pool[index];
  }

  /** Whether any active view contains the world-space point. */
  containsPoint(point: Vector3): boolean {
    for (let i = 0; i < this.#count; i++)
      if (this.#pool[i].containsPoint(point)) return true;
    return false;
  }

  /** Whether a world-space sphere touches at least one active view. */
  intersectsSphere(center: Vector3, radius: number): boolean {
    for (let i = 0; i < this.#count; i++)
      if (this.#pool[i].intersectsSphere(center, radius)) return true;
    return false;
  }

  /** Whether a world-space axis-aligned box touches at least one active view. */
  intersectsBox(min: Vector3, max: Vector3): boolean {
    for (let i = 0; i < this.#count; i++)
      if (this.#pool[i].intersectsBox(min, max)) return true;
    return false;
  }

  /** Resolves the geometry's bounds and full world transform once before querying the active views. */
  intersectsObject(object: Renderable<Material>): boolean {
    if (!this.#count) return false;
    if (
      !computeWorldBoundingSphere(
        posedGeometryForQuery(object),
        resolveWorldTransform(object),
        this.#bound,
      )
    )
      return true;
    return this.intersectsSphere(this.#bound.center, this.#bound.radius);
  }

  /** Tests the native sprite quad, including its authored size, anchor, and inherited transforms. */
  intersectsSprite(sprite: Sprite): boolean {
    return this.intersectsObject(sprite);
  }

  /** Copies active frusta while retaining this instance's existing pool. */
  copy(source: FrustumArray): this {
    for (let i = 0; i < source.#count; i++)
      (this.#pool[i] ??= new Frustum()).copy(source.#pool[i]);
    this.#count = source.#count;
    return this;
  }

  /** Creates an independent copy of the active views. */
  clone(): FrustumArray {
    return new FrustumArray().copy(this);
  }
}
