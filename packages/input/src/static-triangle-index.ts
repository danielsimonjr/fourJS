import { StaticBoxQuery, type StaticBoxContact } from "./static-box-query.js";
import { FourError } from "@fourjs/core";
import {
  Vector3,
  rayBoxParameter,
  Box3,
  CapsuleTriangleContact,
  Triangle,
  capsuleTriangleContact,
  type Capsule,
  type Matrix4,
  type OBB,
} from "@fourjs/math";
import {
  triangleParameter,
  validateTriangleDrawRange,
  type PickableTriangles,
  type TrianglePickSurface,
  type TrianglePickSide,
} from "./triangle-data.js";

/** Volume or ray that tests a hierarchy node's axis-aligned bounds. */
export type TriangleCandidateQuery =
  Pick<Box3, "intersectsBox"> | Pick<OBB, "intersectsBox3">;

/** Deepest triangle contact of a capsule with a static mesh. All vectors are in the capsule's space. */
export class StaticMeshContact extends CapsuleTriangleContact {
  /** Triangle ordinal in the original indexed or nonindexed draw order. */
  triangleIndex = -1;
}

const nodeBounds = new Box3(),
  capsuleBounds = new Box3();
const triangle = new Triangle(),
  candidate = new CapsuleTriangleContact();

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
  #boxes?: StaticBoxQuery;
  readonly #triangles: PickableTriangles;
  readonly #order: Uint32Array;
  readonly #root: BoundsNode;
  #lastTriangleTests = 0;

  /** Number of nonempty bounding boxes in the hierarchy, including the root. */
  readonly nodeCount: number;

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
      drawRange: source.drawRange,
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
    let nodes = 0;
    const build = (start: number, end: number): BoundsNode => {
      nodes++;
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
    this.nodeCount = count === 0 ? 0 : nodes;
  }

  /**
   * Visits nonempty local bounds in depth-first order, starting at depth zero.
   * The callback receives a reusable box. Clone it to retain a snapshot.
   */
  forEachBounds(
    visit: (box: Box3, depth: number, leaf: boolean) => void,
  ): void {
    if (!this.nodeCount) return;
    const box = new Box3();
    const walk = (node: BoundsNode, depth: number): void => {
      visit(box.set(node.min, node.max), depth, !node.left);
      if (node.left && node.right) {
        walk(node.left, depth + 1);
        walk(node.right, depth + 1);
      }
    };
    walk(this.#root, 0);
  }

  /** Visits each candidate face once. Leaf boxes are conservative, so the caller performs its own
   * exact triangle test. The optional translation places both bounds and vertices in query space.
   * The triangle is reused for this traversal; clone it to retain its vertices.
   */
  forEachCandidate(
    query: TriangleCandidateQuery,
    visit: (triangle: Triangle, faceIndex: number) => void,
    translation?: Vector3,
  ): void {
    if (!this.nodeCount) return;
    const bounds = new Box3(),
      face = new Triangle(),
      { positions, indices } = this.#triangles;
    const read = (out: Vector3, corner: number) => {
      out.fromArray(positions, 3 * (indices?.[corner] ?? corner));
      if (translation) out.add(translation);
    };
    const walk = (node: BoundsNode): void => {
      bounds.set(node.min, node.max);
      if (translation) bounds.translate(translation);
      if (
        !("intersectsBox" in query
          ? query.intersectsBox(bounds)
          : query.intersectsBox3(bounds))
      )
        return;
      if (node.left && node.right) {
        walk(node.left);
        walk(node.right);
        return;
      }
      for (let i = node.start; i < node.end; i++) {
        const index = this.#order[i],
          corner = 3 * index;
        read(face.a, corner);
        read(face.b, corner + 1);
        read(face.c, corner + 2);
        visit(face, index);
      }
    };
    walk(this.#root);
  }
  /** Number of exact triangle tests performed by the most recent query. */
  get lastTriangleTests(): number {
    return this.#lastTriangleTests;
  }

  /** Returns the nearest forward hit parameter or -1. Direction may be non-unit. The optional [start, end) interval is in index or vertex elements. On a hit, optionally writes its source triangle and weights. */
  intersectRay(
    origin: Vector3,
    direction: Vector3,
    surface?: TrianglePickSurface,
    side: TrianglePickSide = "double",
    start = 0,
    end = Infinity,
  ): number {
    if (
      !Number.isSafeInteger(start) ||
      start < 0 ||
      !(Number.isSafeInteger(end) || end === Infinity)
    )
      throw new RangeError(
        "Triangle query intervals require a nonnegative integral start and an integral or infinite end.",
      );
    this.#lastTriangleTests = 0;
    const root = this.#root;
    if (rayBoxParameter(origin, direction, root.min, root.max) < 0) return -1;
    const range = this.#triangles.drawRange;
    if (range) {
      validateTriangleDrawRange(range);
      start = Math.max(start, range.start);
      end = Math.min(end, range.start + range.count);
    }
    end = Math.min(end, this.#order.length * 3);
    if (start % 3 !== 0) {
      // A shifted draw assembles different triples from the indexed BVH leaves.
      let best = Infinity;
      for (let corner = start; corner + 2 < end; corner += 3) {
        this.#lastTriangleTests++;
        const t = triangleParameter(
          this.#triangles,
          corner,
          origin,
          direction,
          surface,
          best,
          side,
        );
        if (t >= 0 && t < best) best = t;
      }
      return best === Infinity ? -1 : best;
    }
    const hit = this.#visit(
      root,
      origin,
      direction,
      Infinity,
      surface,
      side,
      start,
      end,
    );
    return hit === Infinity ? -1 : hit;
  }

  /**
   * Finds the deepest individual triangle contact. Ties select the lower source
   * triangle ordinal. The optional affine matrix maps mesh vertices into the
   * capsule's space, including shear, reflection and singular transforms.
   * On a miss the supplied contact is left untouched.
   */
  intersectCapsule(
    capsule: Capsule,
    out: StaticMeshContact,
    worldMatrix?: Matrix4,
  ): StaticMeshContact | null {
    this.#lastTriangleTests = 0;
    if (capsule.radius < 0 || this.#root.end === 0) return null;
    capsule.getBoundingBox(capsuleBounds);
    let best = -1,
      bestIndex = Infinity;
    const { positions, indices } = this.#triangles;
    const read = (v: Vector3, corner: number) => {
      v.fromArray(positions, 3 * (indices?.[corner] ?? corner));
      if (worldMatrix) v.applyMatrix4(worldMatrix);
    };
    const visit = (node: BoundsNode): void => {
      nodeBounds.set(node.min, node.max);
      if (worldMatrix) nodeBounds.applyMatrix4(worldMatrix);
      if (
        !capsuleBounds.intersectsBox(nodeBounds) ||
        !capsule.intersectsBox(nodeBounds)
      )
        return;
      if (node.left && node.right) {
        visit(node.left);
        visit(node.right);
        return;
      }
      for (let i = node.start; i < node.end; i++) {
        const index = this.#order[i],
          first = index * 3;
        read(triangle.a, first);
        read(triangle.b, first + 1);
        read(triangle.c, first + 2);
        this.#lastTriangleTests++;
        if (
          capsuleTriangleContact(capsule, triangle, candidate) &&
          (candidate.depth > best ||
            (candidate.depth === best && index < bestIndex))
        ) {
          best = candidate.depth;
          bestIndex = index;
          out.copy(candidate);
          out.triangleIndex = index;
        }
      }
    };
    visit(this.#root);
    return best < 0 ? null : out;
  }

  /** Writes the deepest single contact between a local box and this static mesh. */
  intersectBox(box: Box3, out: StaticBoxContact): StaticBoxContact | null {
    return this.#queryBox(box, out) ? out : null;
  }
  /** Writes the ordered r187 Octree correction, returning true for penetrating or touching boxes. */
  resolveBox(box: Box3, translation: Vector3): boolean {
    return this.#queryBox(box.clone(), translation);
  }
  #queryBox(box: Box3, out: StaticBoxContact | Vector3): boolean {
    const boxes = (this.#boxes ??= new StaticBoxQuery(this.#triangles));
    const hit = boxes.query(box, out);
    this.#lastTriangleTests = boxes.lastTriangleTests;
    return hit;
  }

  #visit(
    node: BoundsNode,
    origin: Vector3,
    direction: Vector3,
    best: number,
    surface?: TrianglePickSurface,
    side: TrianglePickSide = "double",
    start = 0,
    end = Infinity,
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
        best = this.#visit(
          first,
          origin,
          direction,
          best,
          surface,
          side,
          start,
          end,
        );
      if (t2 >= 0 && t2 <= best)
        best = this.#visit(
          second,
          origin,
          direction,
          best,
          surface,
          side,
          start,
          end,
        );
    } else {
      for (let k = node.start; k < node.end; k++) {
        const corner = this.#order[k] * 3;
        if (corner < start || corner + 2 >= end) continue;
        this.#lastTriangleTests++;
        const t = triangleParameter(
          this.#triangles,
          corner,
          origin,
          direction,
          surface,
          best,
          side,
        );
        if (t >= 0 && t < best) best = t;
      }
    }
    return best;
  }
}
