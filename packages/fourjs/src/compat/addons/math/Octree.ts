import {
  CapsuleTriangleContact,
  capsuleTriangleContact,
  type Capsule,
  type Ray,
  type Sphere,
} from "@fourjs/math";
import { Layers } from "../../events.js";
import { Box3, Triangle, Vector3 } from "../../math.js";
import type { Object3D } from "../../object3d.js";
import { worldPoints } from "./spatial-geometry.js";

const maxTriangles = 131072;
const maxDepth = 16;
interface Budget {
  nodes: number;
  references: number;
}
interface Hit {
  normal: Vector3;
  depth: number;
}
interface Contact extends Hit {
  point: Vector3;
}
interface RayHit {
  triangle: Triangle;
  position: Vector3;
  distance: number;
}

function expand(bounds: Box3, triangle: Triangle) {
  for (const v of [triangle.a, triangle.b, triangle.c]) {
    if (!Number.isFinite(v.x) || !Number.isFinite(v.y) || !Number.isFinite(v.z))
      throw new RangeError("Expected finite triangle vertices.");
  }
  bounds
    .expandByPoint(triangle.a)
    .expandByPoint(triangle.b)
    .expandByPoint(triangle.c);
}

function correction(offset: Vector3): Hit | false {
  const depth = offset.length();
  return depth > 0 ? { depth, normal: offset.divideScalar(depth) } : false;
}

/**
 * Static triangle octree. Nodes that would exhaust the shared subdivision budget
 * stay as exact, unsplit leaves. Rebuild after changing triangle coordinates.
 */
export class Octree {
  readonly layers = new Layers();
  readonly bounds = new Box3();
  trianglesPerLeaf = 8;
  maxLevel = maxDepth;
  readonly subTrees: Octree[] = [];
  readonly triangles: Triangle[] = [];
  #count = 0;
  // Preserve insertion order across rebuilds, independently of leaf traversal.
  #source: Triangle[] = [];
  constructor(public box = new Box3()) {}

  clear() {
    this.bounds.makeEmpty();
    this.box = new Box3();
    this.#source.length =
      this.subTrees.length =
      this.triangles.length =
      this.#count =
        0;
    return this;
  }
  addTriangle(triangle: Triangle) {
    if (this.#count >= maxTriangles)
      throw new RangeError("Octree exceeds 131,072 triangles.");
    expand(this.bounds, triangle);
    this.triangles.push(triangle);
    this.#count++;
    return this;
  }
  calcBox() {
    this.box = this.bounds.clone();
    // Give planar meshes a non-zero span along their collapsed axis.
    this.box.min.addScalar(-0.01);
    return this;
  }

  /** Refit and partition all triangles, including additions to a previously built tree. */
  build() {
    const all = new Set<Triangle>(this.#source);
    this.#collect(all);
    const bounds = new Box3();
    for (const triangle of all) expand(bounds, triangle);
    this.#validate(0);
    this.clear();
    this.bounds.copy(bounds);
    this.#count = all.size;
    for (const triangle of all) this.triangles.push(triangle);
    return this.calcBox().split(0);
  }
  #validate(level: number) {
    if (
      !Number.isInteger(this.trianglesPerLeaf) ||
      this.trianglesPerLeaf < 1 ||
      !Number.isInteger(this.maxLevel) ||
      this.maxLevel < 0 ||
      this.maxLevel > maxDepth ||
      !Number.isInteger(level) ||
      level < 0 ||
      level > maxDepth
    )
      throw new RangeError("Invalid octree depth or leaf capacity.");
  }
  split(level = 0) {
    this.#validate(level);
    if (this.subTrees.length || this.#source.length) return this;
    this.#source = this.triangles.slice();
    this.#partition(level, {
      nodes: 32768,
      references: 8 * this.triangles.length + 512,
    });
    return this;
  }
  #partition(level: number, budget: Budget) {
    if (
      !this.triangles.length ||
      level >= this.maxLevel ||
      budget.nodes < 8 ||
      budget.references < this.triangles.length ||
      this.box.isEmpty()
    )
      return;
    const { min, max } = this.box,
      center = new Vector3();
    this.box.getCenter(center);
    const children: Octree[] = [];
    for (let i = 0; i < 8; i++) {
      const child = new Octree(
        new Box3(
          new Vector3(
            i & 4 ? center.x : min.x,
            i & 2 ? center.y : min.y,
            i & 1 ? center.z : min.z,
          ),
          new Vector3(
            i & 4 ? max.x : center.x,
            i & 2 ? max.y : center.y,
            i & 1 ? max.z : center.z,
          ),
        ),
      );
      child.maxLevel = this.maxLevel;
      child.trianglesPerLeaf = this.trianglesPerLeaf;
      children.push(child);
    }
    let references = 0;
    // Split in reverse insertion order, matching the order-sensitive native box resolver.
    for (let i = this.triangles.length - 1; i >= 0; i--) {
      const triangle = this.triangles[i];
      let found = false;
      for (const child of children) {
        if (!child.box.intersectsTriangle(triangle)) continue;
        if (++references > budget.references) return;
        child.addTriangle(triangle);
        found = true;
      }
      // Keep the original leaf if roundoff prevented reliable placement.
      if (!found) return;
    }
    const occupied = children.filter((child) => child.triangles.length);
    const count = this.triangles.length;
    if (occupied.every((child) => child.triangles.length === count)) {
      this.triangles.reverse();
      return;
    }
    budget.nodes -= occupied.length;
    budget.references -= references;
    this.triangles.length = 0;
    for (const child of occupied) {
      this.subTrees.push(child);
      if (
        child.triangles.length > this.trianglesPerLeaf &&
        child.triangles.length < count
      )
        child.#partition(level + 1, budget);
    }
  }

  /** Replace the snapshot with transformed mesh triangles on the selected layers. */
  fromGraphNode(root: Object3D) {
    this.#validate(0);
    const points = worldPoints(root, maxTriangles * 3, this.layers);
    const staged = new Octree();
    for (let i = 0; i < points.length; i += 3)
      staged.addTriangle(new Triangle(points[i], points[i + 1], points[i + 2]));
    this.clear();
    this.bounds.copy(staged.bounds);
    this.#count = staged.#count;
    for (const triangle of staged.triangles) this.triangles.push(triangle);
    return this.calcBox().split(0);
  }

  #collect(
    seen: Set<Triangle>,
    shape?: Ray | Sphere | Capsule | Box3,
    out?: Triangle[],
    scratch?: Box3,
  ) {
    for (const triangle of this.triangles) {
      if (seen.has(triangle)) continue;
      seen.add(triangle);
      // A large overlapping leaf can use up the subdivision budget. Retain
      // a tight broad phase in that case, using one temporary box per query.
      if (
        shape &&
        !(shape instanceof Box3) &&
        scratch &&
        this.triangles.length > this.trianglesPerLeaf
      ) {
        scratch
          .makeEmpty()
          .expandByPoint(triangle.a)
          .expandByPoint(triangle.b)
          .expandByPoint(triangle.c);
        if (!shape.intersectsBox(scratch)) continue;
      }
      out?.push(triangle);
    }
    for (const child of this.subTrees)
      if (!shape || shape.intersectsBox(child.box))
        child.#collect(seen, shape, out, scratch);
  }
  #candidates(shape: Ray | Sphere | Capsule | Box3, out: Triangle[]) {
    if (this.box.isEmpty() || shape.intersectsBox(this.box))
      this.#collect(new Set(out), shape, out, new Box3());
    return out;
  }
  getBoxTriangles(box: Box3, out: Triangle[] = []) {
    return box.isEmpty() ? out : this.#candidates(box, out);
  }
  getRayTriangles(ray: Ray, out: Triangle[] = []) {
    return this.#candidates(ray, out);
  }
  getSphereTriangles(sphere: Sphere, out: Triangle[] = []) {
    return this.#candidates(sphere, out);
  }
  getCapsuleTriangles(capsule: Capsule, out: Triangle[] = []) {
    return this.#candidates(capsule, out);
  }
  /** Nearest front-facing triangle. Distance is measured in world units. */
  rayIntersect(ray: Ray): RayHit | false {
    if (ray.direction.lengthSq() === 0) return false;
    const point = new Vector3();
    let hit: RayHit | false = false;
    for (const triangle of this.getRayTriangles(ray)) {
      if (
        !ray.intersectTriangle(triangle.a, triangle.b, triangle.c, true, point)
      )
        continue;
      const distance = point.distanceTo(ray.origin);
      if (!hit || distance < hit.distance)
        hit = { triangle, position: new Vector3().copy(point), distance };
    }
    return hit;
  }
  /** Project the support corner opposite the triangle normal onto its plane. */
  triangleBoxIntersect(box: Box3, triangle: Triangle): Contact | false {
    if (!box.intersectsTriangle(triangle)) return false;
    const normal = new Vector3();
    triangle.getNormal(normal);
    const point = new Vector3(
      normal.x > 0 ? box.min.x : box.max.x,
      normal.y > 0 ? box.min.y : box.max.y,
      normal.z > 0 ? box.min.z : box.max.z,
    );
    const depth = Math.max(0, normal.dot(triangle.a) - normal.dot(point));
    return { normal, point: point.addScaledVector(normal, depth), depth };
  }
  /** Resolve ordered contacts, preserving tangent hits and the input box. */
  boxIntersect(box: Box3): Hit | false {
    const current = box.clone(),
      offset = new Vector3();
    let touched = false;
    for (const triangle of this.getBoxTriangles(box)) {
      const hit = this.triangleBoxIntersect(current, triangle);
      if (!hit) continue;
      touched = true;
      current.translate(hit.normal.multiplyScalar(hit.depth));
      offset.add(hit.normal);
    }
    return touched
      ? { depth: offset.length(), normal: offset.normalize() }
      : false;
  }
  triangleSphereIntersect(sphere: Sphere, triangle: Triangle): Contact | false {
    const { center, radius } = sphere,
      normal = new Vector3(),
      point = new Vector3();
    triangle.getNormal(normal);
    const height = normal.dot(point.subVectors(center, triangle.a));
    if (Math.abs(height) > radius) return false;
    if (triangle.containsPoint(center)) {
      point.copy(center).addScaledVector(normal, -height);
      return { normal, point, depth: radius - height };
    }
    triangle.closestPointToPoint(center, point);
    const depth = radius - normal.subVectors(center, point).length();
    return depth > 0 ? { normal: normal.normalize(), point, depth } : false;
  }
  triangleCapsuleIntersect(
    capsule: Capsule,
    triangle: Triangle,
  ): Contact | false {
    const { axis, radius } = capsule,
      normal = new Vector3(),
      point = new Vector3();
    triangle.getNormal(normal);
    const start = normal.dot(point.subVectors(axis.start, triangle.a));
    const end = normal.dot(point.subVectors(axis.end, triangle.a));
    if (radius < 0 || Math.min(start, end) > radius || Math.max(start, end) < 0)
      return false;
    const a = Math.abs(start - radius),
      b = Math.abs(end - radius);
    axis.at(a + b === 0 ? 0 : a / (a + b), point);
    if (triangle.containsPoint(point))
      return { normal, point, depth: radius - Math.min(start, end) };
    const edge = capsuleTriangleContact(
      capsule,
      triangle,
      new CapsuleTriangleContact(),
    );
    if (!edge || edge.depth <= 0) return false;
    return {
      normal: normal.copy(edge.normal),
      point: point.copy(edge.pointOnTriangle),
      depth: edge.depth,
    };
  }
  /** Resolve contacts in a single pass without moving the caller's sphere. */
  sphereIntersect(sphere: Sphere): Hit | false {
    const current = sphere.clone(),
      offset = new Vector3();
    for (const triangle of this.getSphereTriangles(sphere)) {
      const hit = this.triangleSphereIntersect(current, triangle);
      if (hit) {
        current.center.addScaledVector(hit.normal, hit.depth);
        offset.addScaledVector(hit.normal, hit.depth);
      }
    }
    return correction(offset);
  }
  /** Resolve contacts in a single pass without moving the caller's capsule. */
  capsuleIntersect(capsule: Capsule): Hit | false {
    const current = capsule.clone(),
      offset = new Vector3();
    for (const triangle of this.getCapsuleTriangles(capsule)) {
      const hit = this.triangleCapsuleIntersect(current, triangle);
      if (hit) {
        current.translate(hit.normal.multiplyScalar(hit.depth));
        offset.add(hit.normal);
      }
    }
    return correction(offset);
  }
}
