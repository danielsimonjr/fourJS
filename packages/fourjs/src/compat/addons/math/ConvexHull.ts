import { ConvexHull as NativeHull, type Point3D } from "@fourjs/geometry";
import { Triangle, type Ray, type Vector3 as NativeVector } from "@fourjs/math";
import { Vector3 } from "../../math.js";
import type { Object3D } from "../../object3d.js";
import { worldPoints } from "./spatial-geometry.js";

const maxPoints = 16384;

/** A point and links used by an ordered list of hull vertices. */
export class VertexNode {
  prev: VertexNode | null = null;
  next: VertexNode | null = null;
  face: Face | null = null;
  constructor(public point: Vector3) {}
}

/** Intrusive vertex list. Removing a range retains the links inside that range. */
export class VertexList {
  head: VertexNode | null = null;
  tail: VertexNode | null = null;
  first() {
    return this.head;
  }
  last() {
    return this.tail;
  }
  isEmpty() {
    return this.head === null;
  }
  clear() {
    this.head = this.tail = null;
    return this;
  }
  #link(a: VertexNode | null, b: VertexNode | null) {
    if (a) a.next = b;
    else this.head = b;
    if (b) b.prev = a;
    else this.tail = a;
  }
  insertBefore(reference: VertexNode, node: VertexNode) {
    this.#link(reference.prev, node);
    this.#link(node, reference);
    return this;
  }
  insertAfter(reference: VertexNode, node: VertexNode) {
    this.#link(node, reference.next);
    this.#link(reference, node);
    return this;
  }
  append(node: VertexNode) {
    this.#link(this.tail, node);
    this.#link(node, null);
    return this;
  }
  appendChain(first: VertexNode) {
    let last = first;
    const seen = new Set<VertexNode>();
    while (last.next) {
      if (seen.has(last) || seen.size >= maxPoints)
        throw new RangeError("Invalid hull vertex chain.");
      seen.add(last);
      last = last.next;
    }
    this.#link(this.tail, first);
    this.tail = last;
    return this;
  }
  remove(node: VertexNode) {
    return this.removeSubList(node, node);
  }
  removeSubList(first: VertexNode, last: VertexNode) {
    this.#link(first.prev, last.next);
    first.prev = null;
    last.next = null;
    return this;
  }
}

/** Directed edge. The head belongs to this edge and the tail to its predecessor. */
export class HalfEdge {
  prev!: HalfEdge;
  next!: HalfEdge;
  twin!: HalfEdge;
  constructor(
    public vertex: VertexNode,
    public face: Face,
  ) {}
  head() {
    return this.vertex;
  }
  tail() {
    return this.prev?.vertex ?? null;
  }
  length() {
    return this.prev
      ? this.prev.vertex.point.distanceTo(this.vertex.point)
      : -1;
  }
  lengthSquared() {
    return this.prev
      ? this.prev.vertex.point.distanceToSquared(this.vertex.point)
      : -1;
  }
  setTwin(other: HalfEdge) {
    this.twin = other;
    other.twin = this;
    return this;
  }
}

/** Outward triangular facet with three cyclic half-edges. */
export class Face {
  readonly normal = new Vector3();
  readonly midpoint = new Vector3();
  area = 0;
  constant = 0;
  outside: VertexNode | null = null;
  mark = 0;
  edge!: HalfEdge;
  static create(a: VertexNode, b: VertexNode, c: VertexNode) {
    const face = new Face();
    const edges = [a, b, c].map((vertex) => new HalfEdge(vertex, face));
    for (let i = 0; i < 3; i++) {
      edges[i].prev = edges[(i + 2) % 3];
      edges[i].next = edges[(i + 1) % 3];
    }
    face.edge = edges[0];
    return face.compute();
  }
  get a() {
    return this.edge.vertex.point;
  }
  get b() {
    return this.edge.next.vertex.point;
  }
  get c() {
    return this.edge.prev.vertex.point;
  }
  getEdge(i: number) {
    if (!Number.isSafeInteger(i))
      throw new RangeError("Invalid hull edge index.");
    return [this.edge, this.edge.next, this.edge.prev][((i % 3) + 3) % 3];
  }
  compute() {
    const triangle = new Triangle(this.a, this.b, this.c);
    triangle.getNormal(this.normal);
    triangle.getMidpoint(this.midpoint);
    this.area = triangle.getArea();
    this.constant = this.normal.dot(this.midpoint);
    return this;
  }
  distanceToPoint(point: NativeVector) {
    return this.normal.dot(point) - this.constant;
  }
}

const key = ({ x, y, z }: Point3D) => [x, y, z].join(",");

/** Editable hull builder over fourJS's robust, immutable convex hull snapshots. */
export class ConvexHull {
  faces: Face[] = [];
  vertices: VertexNode[] = [];
  tolerance = -1;
  #native?: NativeHull;
  get native() {
    return this.#native;
  }
  makeEmpty() {
    this.#native = undefined;
    this.faces = [];
    this.vertices = [];
    this.tolerance = -1;
    return this;
  }
  /** Snapshot finite positions. A failed rebuild keeps the previous complete hull. */
  setFromPoints(points: readonly Point3D[]) {
    if (points.length > maxPoints)
      throw new RangeError("Convex hull exceeds 16,384 points.");
    const source = points.map(({ x, y, z }) => new Vector3(x, y, z));
    const hull = new NativeHull(source);
    const vertices = source.map((point) => new VertexNode(point));
    const indices = new Map(source.map((point, i) => [key(point), i]));
    const pending = new Map<number, HalfEdge>();
    const faces = hull.faces.map(({ a, b, c, normal }) => {
      const ids = [a, b, c].map((point) => indices.get(key(point))!);
      const face = Face.create(
        vertices[ids[0]],
        vertices[ids[1]],
        vertices[ids[2]],
      );
      // Preserve the native predicate's unit normal for near-coplanar inputs.
      face.normal.set(normal.x, normal.y, normal.z);
      face.constant = face.normal.dot(face.a);
      for (let i = 0; i < 3; i++) {
        const start = ids[(i + 2) % 3],
          end = ids[i];
        const edge = face.getEdge(i),
          reverse = end * maxPoints + start;
        const other = pending.get(reverse);
        if (other) {
          edge.setTwin(other);
          pending.delete(reverse);
        } else pending.set(start * maxPoints + end, edge);
      }
      return face;
    });
    if (pending.size) throw new Error("Convex hull boundary is not closed.");
    let x = 0,
      y = 0,
      z = 0;
    for (const point of source) {
      x = Math.max(x, Math.abs(point.x));
      y = Math.max(y, Math.abs(point.y));
      z = Math.max(z, Math.abs(point.z));
    }
    this.tolerance =
      3 * Number.EPSILON * x + 3 * Number.EPSILON * y + 3 * Number.EPSILON * z;
    this.vertices = vertices;
    this.faces = faces;
    this.#native = hull;
    return this;
  }
  setFromObject(object: Object3D) {
    return this.setFromPoints(worldPoints(object, maxPoints));
  }
  containsPoint(point: Point3D) {
    return this.#native?.containsPoint(point) ?? false;
  }
  intersectsRay(ray: Ray) {
    return this.#native?.intersectsRay(ray) ?? false;
  }
  intersectRay<T extends NativeVector>(ray: Ray, target: T): T | null {
    return this.#native?.intersectRay(ray, target) ? target : null;
  }
}
