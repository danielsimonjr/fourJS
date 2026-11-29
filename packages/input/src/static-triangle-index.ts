import { FourError } from "@fourjs/core";
import { Vector3, rayBoxParameter } from "@fourjs/math";
import { triangleParameter, type PickableTriangles } from "./triangle-data.js";

interface BoundsNode {
  min: Vector3;
  max: Vector3;
  start: number;
  end: number;
  left?: BoundsNode;
  right?: BoundsNode;
}

/**
 * A local-space bounding volume hierarchy for picking a static triangle mesh.
 * Construction snapshots the supplied arrays. Share the index across transformed
 * instances, and construct a new one when the mesh's local vertices change.
 */
export class StaticTriangleIndex {
  readonly #triangles: PickableTriangles;
  readonly #order: Uint32Array;
  readonly #root: BoundsNode;
  #lastTriangleTests = 0;

  /** Builds a median-split hierarchy with at most eight triangles per leaf. */
  constructor(source: PickableTriangles) {
    const { positions, indices } = source;
    const corners = indices?.length ?? positions.length / 3;
    if (
      positions.length % 3 !== 0 ||
      corners % 3 !== 0 ||
      indices?.some((i) => i >= positions.length / 3) ||
      !positions.every(Number.isFinite)
    )
      throw new FourError(
        "INVALID_APPLICATION_STATE",
        "Static triangle picking requires finite position triples and complete triangles with valid vertex indices.",
      );
    this.#triangles = {
      positions: positions.slice(),
      indices: indices?.slice(),
    };
    const count = corners / 3;
    this.#order = Uint32Array.from({ length: count }, (_, i) => i);
    // Bounds and centroids are needed only while constructing the tree.
    const bounds = new Float64Array(count * 6);
    for (let i = 0; i < count; i++) {
      const offset = i * 6;
      for (let axis = 0; axis < 3; axis++) {
        const a = positions[3 * (indices?.[3 * i] ?? 3 * i) + axis];
        const b = positions[3 * (indices?.[3 * i + 1] ?? 3 * i + 1) + axis];
        const c = positions[3 * (indices?.[3 * i + 2] ?? 3 * i + 2) + axis];
        bounds[offset + axis] = Math.min(a, b, c);
        bounds[offset + axis + 3] = Math.max(a, b, c);
      }
    }
    const build = (start: number, end: number): BoundsNode => {
      const min = new Vector3(Infinity, Infinity, Infinity),
        max = new Vector3(-Infinity, -Infinity, -Infinity);
      for (let k = start; k < end; k++) {
        const at = this.#order[k] * 6;
        min.x = Math.min(min.x, bounds[at]);
        min.y = Math.min(min.y, bounds[at + 1]);
        min.z = Math.min(min.z, bounds[at + 2]);
        max.x = Math.max(max.x, bounds[at + 3]);
        max.y = Math.max(max.y, bounds[at + 4]);
        max.z = Math.max(max.z, bounds[at + 5]);
      }
      const node: BoundsNode = { min, max, start, end };
      if (end - start > 8) {
        const x = max.x - min.x,
          y = max.y - min.y,
          z = max.z - min.z;
        const axis = x >= y && x >= z ? 0 : y >= z ? 1 : 2;
        const center = (i: number) =>
          bounds[i * 6 + axis] + bounds[i * 6 + axis + 3];
        this.#order
          .subarray(start, end)
          .sort((a, b) => center(a) - center(b) || a - b);
        const mid = start + Math.floor((end - start) / 2);
        node.left = build(start, mid);
        node.right = build(mid, end);
      }
      return node;
    };
    this.#root = build(0, count);
  }

  /** Number of exact triangle tests performed by the most recent query. */
  get lastTriangleTests(): number {
    return this.#lastTriangleTests;
  }

  /** Returns the nearest forward hit parameter or -1. Direction may be non-unit. */
  intersectRay(origin: Vector3, direction: Vector3): number {
    this.#lastTriangleTests = 0;
    const root = this.#root;
    if (rayBoxParameter(origin, direction, root.min, root.max) < 0) return -1;
    const hit = this.#visit(root, origin, direction, Infinity);
    return hit === Infinity ? -1 : hit;
  }

  #visit(
    node: BoundsNode,
    origin: Vector3,
    direction: Vector3,
    best: number,
  ): number {
    if (node.left && node.right) {
      let first = node.left,
        second = node.right;
      let t1 = rayBoxParameter(origin, direction, first.min, first.max);
      let t2 = rayBoxParameter(origin, direction, second.min, second.max);
      if (t2 >= 0 && (t1 < 0 || t2 < t1)) {
        const temp = first;
        first = second;
        second = temp;
        const t = t1;
        t1 = t2;
        t2 = t;
      }
      if (t1 >= 0 && t1 <= best)
        best = this.#visit(first, origin, direction, best);
      if (t2 >= 0 && t2 <= best)
        best = this.#visit(second, origin, direction, best);
    } else {
      for (let k = node.start; k < node.end; k++) {
        this.#lastTriangleTests++;
        const t = triangleParameter(
          this.#triangles,
          this.#order[k],
          origin,
          direction,
        );
        if (t >= 0 && t < best) best = t;
      }
    }
    return best;
  }
}
