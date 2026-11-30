import type { StaticBoxContact } from "@fourjs/input";
import {
  StaticTriangleIndex,
  StaticMeshContact,
  type TrianglePickSurface,
  type TriangleCandidateQuery,
} from "@fourjs/input";
import {
  Box3,
  Capsule,
  Vector3,
  type Triangle,
  type Sphere,
} from "@fourjs/math";
import type { Material } from "@fourjs/materials";
import { Renderable } from "@fourjs/render";
import { resolveWorldTransform, type Node } from "@fourjs/scene";

function isRenderable(node: Node): node is Renderable<Material> {
  return node instanceof Renderable;
}

/** A source renderable and its local draw-order face ordinal. */
export interface SceneTriangleSource {
  readonly node: Renderable<Material>;
  readonly faceIndex: number;
}

/** World-space snapshot of the triangle surfaces beneath a scene node.
 * Rebuild after moving or deforming source meshes. Include a predicate to select collision surfaces.
 */
export class SceneCollisionIndex {
  readonly #box = new Box3();
  readonly #index: StaticTriangleIndex;
  readonly #origin = new Vector3();
  readonly #point = new Vector3();
  readonly #capsule = new Capsule();
  readonly #contact = new StaticMeshContact();
  readonly #ranges: {
    start: number;
    end: number;
    node: Renderable<Material>;
  }[] = [];
  constructor(
    root: Node,
    include: (node: Renderable<Material>) => boolean = () => true,
  ) {
    const parts: {
      node: Renderable<Material>;
      geometry: Renderable<Material>["geometry"];
    }[] = [];
    let vertices = 0,
      corners = 0;
    root.traverse((node) => {
      if (!isRenderable(node) || !include(node)) return;
      const geometry = node.geometry;
      if (
        geometry.disposed ||
        geometry.mode !== "triangles" ||
        !geometry.drawCount
      )
        return;
      parts.push({ node, geometry });
      vertices += geometry.vertexCount;
      corners += geometry.drawCount;
    });
    const positions = new Float32Array(vertices * 3),
      indices = new Uint32Array(corners);
    if (parts.length)
      this.#origin.setFromMatrixPosition(resolveWorldTransform(parts[0].node));
    let base = 0,
      start = 0;
    for (const { node, geometry } of parts) {
      // Subtract the world anchor before applying the matrix to retain local detail far from zero.
      const transform = resolveWorldTransform(node).clone();
      transform.elements[12] -= this.#origin.x;
      transform.elements[13] -= this.#origin.y;
      transform.elements[14] -= this.#origin.z;
      for (let v = 0; v < geometry.vertexCount; v++)
        this.#point
          .fromArray(geometry.positions, v * 3)
          .applyMatrix4(transform)
          .toArray(positions, (base + v) * 3);
      for (let i = 0; i < geometry.drawCount; i++)
        indices[start + i] = base + (geometry.indices?.[i] ?? i);
      this.#ranges.push({
        start: start / 3,
        end: (start + geometry.drawCount) / 3,
        node,
      });
      base += geometry.vertexCount;
      start += geometry.drawCount;
    }
    this.#index = new StaticTriangleIndex({ positions, indices });
  }
  /** Finds the source of a mesh contact or ray hit by its snapshot triangle ordinal. */
  sourceOf(index: number): SceneTriangleSource | null {
    if (!Number.isSafeInteger(index) || index < 0) return null;
    let lo = 0,
      hi = this.#ranges.length;
    while (lo < hi) {
      const mid = lo + Math.floor((hi - lo) / 2);
      if (index < this.#ranges[mid].end) hi = mid;
      else lo = mid + 1;
    }
    const range = this.#ranges[lo];
    return range ? { node: range.node, faceIndex: index - range.start } : null;
  }
  /** Enumerates broad-phase candidates in world coordinates with their source mesh and face.
   * The supplied triangle is reused; clone it to retain a copy.
   */
  forEachCandidate(
    query: TriangleCandidateQuery,
    visit: (triangle: Triangle, source: SceneTriangleSource) => void,
  ): void {
    this.#index.forEachCandidate(
      query,
      (triangle, index) => visit(triangle, this.sourceOf(index)!),
      this.#origin,
    );
  }
  /** Returns the nearest forward world ray parameter, or -1 when the ray misses. */
  intersectRay(
    origin: Vector3,
    direction: Vector3,
    surface?: TrianglePickSurface,
  ): number {
    return this.#index.intersectRay(
      this.#point.subVectors(origin, this.#origin),
      direction,
      surface,
    );
  }
  /** Writes the deepest contact, including world-space witness points. On a miss the output is untouched. */
  intersectCapsule(
    capsule: Capsule,
    out: StaticMeshContact,
  ): StaticMeshContact | null {
    this.#capsule.copy(capsule);
    this.#capsule.axis.start.sub(this.#origin);
    this.#capsule.axis.end.sub(this.#origin);
    return this.#worldContact(out);
  }
  /** Writes the deepest individual contact and world-space plane witness. Ties prefer the lowest source face. */
  intersectBox(box: Box3, out: StaticBoxContact): StaticBoxContact | null {
    if (!this.#index.intersectBox(this.#localBox(box), out)) return null;
    out.point.add(this.#origin);
    return out;
  }
  /** Writes the r187 Octree's sequential translation. Touching counts as a hit with zero displacement. */
  resolveBox(box: Box3, translation: Vector3): boolean {
    return this.#index.resolveBox(this.#localBox(box), translation);
  }
  #localBox(box: Box3): Box3 {
    this.#box.min.subVectors(box.min, this.#origin);
    this.#box.max.subVectors(box.max, this.#origin);
    return this.#box;
  }
  /** Tests a world-space sphere against the captured triangles. */
  intersectSphere(
    sphere: Sphere,
    out: StaticMeshContact,
  ): StaticMeshContact | null {
    this.#setLocalSphere(sphere);
    return this.#worldContact(out);
  }
  #setLocalSphere(sphere: Sphere): void {
    this.#point.subVectors(sphere.center, this.#origin);
    this.#capsule.set(this.#point, this.#point, sphere.radius);
  }
  #worldContact(out: StaticMeshContact) {
    if (!this.#index.intersectCapsule(this.#capsule, out)) return null;
    out.pointOnAxis.add(this.#origin);
    out.pointOnTriangle.add(this.#origin);
    return out;
  }
  /** Writes a translation removing penetration from a capsule without moving the input.
   * Returns false if the iteration budget is exhausted or a degenerate triangle has no separating direction.
   * The output retains the correction reached so far.
   */
  resolveCapsule(
    capsule: Capsule,
    translation: Vector3,
    maxIterations = 8,
    tolerance = 1e-7,
  ): boolean {
    this.#capsule.copy(capsule);
    this.#capsule.axis.start.sub(this.#origin);
    this.#capsule.axis.end.sub(this.#origin);
    return this.#resolve(translation, maxIterations, tolerance);
  }
  /** Writes the cumulative world correction for a sphere, leaving its center and radius intact.
   * Returns true once all contacts are within tolerance. A false result retains the partial correction.
   */
  resolveSphere(
    sphere: Sphere,
    translation: Vector3,
    maxIterations = 8,
    tolerance = 1e-7,
  ): boolean {
    this.#setLocalSphere(sphere);
    return this.#resolve(translation, maxIterations, tolerance);
  }
  #resolve(
    translation: Vector3,
    maxIterations: number,
    tolerance: number,
  ): boolean {
    if (
      !Number.isSafeInteger(maxIterations) ||
      maxIterations < 0 ||
      !Number.isFinite(tolerance) ||
      tolerance < 0
    )
      throw new RangeError("Invalid collision resolution limits.");
    translation.set(0, 0, 0);
    for (let i = 0; ; i++) {
      const hit = this.#index.intersectCapsule(this.#capsule, this.#contact);
      if (!hit || hit.depth <= tolerance) return true;
      if (i === maxIterations || hit.normal.lengthSq() === 0) return false;
      this.#point.copy(hit.normal).scale(hit.depth);
      this.#capsule.translate(this.#point);
      translation.add(this.#point);
    }
  }
}
