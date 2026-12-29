import { transformHomogeneousPoint } from "./project-point.js";
import type { Matrix4 } from "./matrix4.js";
import { noteConstruction } from "./alloc-counter.js";
import { Vector3 } from "./vector3.js";

/** JSON encodes infinite coordinates as strings so empty bounds survive a round trip.
 * @inline
 */
type BoundCoordinate = number | "Infinity" | "-Infinity";
function encodeBound(value: number): BoundCoordinate {
  if (value === Infinity) return "Infinity";
  if (value === -Infinity) return "-Infinity";
  return value;
}

/** Axis-aligned bounds with inclusive edges. An empty box accepts its first point anywhere. */
export class Box3 {
  readonly isBox3 = true;

  constructor(
    public min = new Vector3(Infinity, Infinity, Infinity),
    public max = new Vector3(-Infinity, -Infinity, -Infinity),
  ) {
    noteConstruction();
  }

  /** Returns corner arrays, preserving infinite bounds through JSON text. */
  toJSON(): { min: BoundCoordinate[]; max: BoundCoordinate[] } {
    return {
      min: this.min.toArray().map(encodeBound),
      max: this.max.toArray().map(encodeBound),
    };
  }

  /** Restores both corners in place from their JSON representation. */
  fromJSON(data: {
    min: readonly BoundCoordinate[];
    max: readonly BoundCoordinate[];
  }): this {
    this.min.fromArray(data.min.map(Number));
    this.max.fromArray(data.max.map(Number));
    return this;
  }

  /** Copies the two corners into the existing vectors. */
  set(min: Vector3, max: Vector3): this {
    this.min.copy(min);
    this.max.copy(max);
    return this;
  }

  /** Computes the bounding box of a sequence of points. */
  setFromPoints(points: readonly Vector3[]): this {
    this.makeEmpty();
    for (const point of points) this.expandByPoint(point);
    return this;
  }

  /** Computes bounds directly from decoded attribute positions. */
  setFromBufferAttribute(
    attribute: Parameters<Vector3["fromBufferAttribute"]>[0] & {
      readonly count: number;
    },
  ): this {
    this.makeEmpty();
    for (let i = 0; i < attribute.count; i++)
      this.expandByPoint(closest.fromBufferAttribute(attribute, i));
    return this;
  }

  /** Writes the sphere centered at the box midpoint and enclosing its corners. */
  getBoundingSphere<T extends { center: Vector3; radius: number }>(
    target: T,
  ): T {
    this.getCenter(target.center);
    target.radius = this.isEmpty() ? -1 : this.getSize(closest).length() / 2;
    return target;
  }

  /** Sets bounds around a center using full axis lengths. */
  setFromCenterAndSize(center: Vector3, size: Vector3): this {
    const { x, y, z } = center;
    const dx = size.x * 0.5;
    const dy = size.y * 0.5;
    const dz = size.z * 0.5;
    this.min.set(x - dx, y - dy, z - dz);
    this.max.set(x + dx, y + dy, z + dz);
    return this;
  }

  /** Allocates an independent copy of both corners. */
  clone(): Box3 {
    return new Box3(this.min.clone(), this.max.clone());
  }

  /** Copies another box. */
  copy(box: Box3): this {
    return this.set(box.min, box.max);
  }

  /** Resets the corners to the empty-box sentinel. */
  makeEmpty(): this {
    this.min.set(Infinity, Infinity, Infinity);
    this.max.set(-Infinity, -Infinity, -Infinity);
    return this;
  }

  /** Reports whether any axis has reversed bounds. */
  isEmpty(): boolean {
    return (
      this.min.x > this.max.x ||
      this.min.y > this.max.y ||
      this.min.z > this.max.z
    );
  }

  /** Writes the midpoint, or zero for an empty box. */
  getCenter(target: Vector3): Vector3 {
    return this.isEmpty()
      ? target.set(0, 0, 0)
      : target.set(
          (this.min.x + this.max.x) * 0.5,
          (this.min.y + this.max.y) * 0.5,
          (this.min.z + this.max.z) * 0.5,
        );
  }

  /** Writes the axis lengths, or zero for an empty box. */
  getSize(target: Vector3): Vector3 {
    return this.isEmpty()
      ? target.set(0, 0, 0)
      : target.set(
          this.max.x - this.min.x,
          this.max.y - this.min.y,
          this.max.z - this.min.z,
        );
  }

  /** Includes a point in the current bounds. */
  expandByPoint(point: Vector3): this {
    this.min.min(point);
    this.max.max(point);
    return this;
  }

  /** Moves both ends outward by the supplied per-axis margins. */
  expandByVector(margin: Vector3): this {
    this.min.sub(margin);
    this.max.add(margin);
    return this;
  }

  /** Moves both ends outward by a uniform margin. */
  expandByScalar(margin: number): this {
    this.min.subScalar(margin);
    this.max.addScalar(margin);
    return this;
  }

  /** Tests all coordinates against the inclusive bounds. */
  containsPoint(point: Vector3): boolean {
    return (
      point.x >= this.min.x &&
      point.x <= this.max.x &&
      point.y >= this.min.y &&
      point.y <= this.max.y &&
      point.z >= this.min.z &&
      point.z <= this.max.z
    );
  }

  /** Tests whether the other box fits inside these bounds. */
  containsBox(box: Box3): boolean {
    return (
      box.min.x >= this.min.x &&
      box.min.y >= this.min.y &&
      box.max.x <= this.max.x &&
      box.max.y <= this.max.y &&
      box.min.z >= this.min.z &&
      box.max.z <= this.max.z
    );
  }

  /** Writes normalized coordinates relative to the two corners. */
  getParameter(point: Vector3, target: Vector3): Vector3 {
    return target.set(
      (point.x - this.min.x) / (this.max.x - this.min.x),
      (point.y - this.min.y) / (this.max.y - this.min.y),
      (point.z - this.min.z) / (this.max.z - this.min.z),
    );
  }

  /** Includes intersections that touch along one edge or at a corner. */
  intersectsBox(box: Box3): boolean {
    return (
      this.min.x <= box.max.x &&
      this.max.x >= box.min.x &&
      this.min.y <= box.max.y &&
      this.max.y >= box.min.y &&
      this.min.z <= box.max.z &&
      this.max.z >= box.min.z
    );
  }

  /** Writes the closest point in the bounds. */
  clampPoint(point: Vector3, target: Vector3): Vector3 {
    return target.set(
      Math.max(this.min.x, Math.min(this.max.x, point.x)),
      Math.max(this.min.y, Math.min(this.max.y, point.y)),
      Math.max(this.min.z, Math.min(this.max.z, point.z)),
    );
  }

  /** Returns zero inside the box and Euclidean distance outside it. */
  distanceToPoint(point: Vector3): number {
    return this.clampPoint(point, closest).distanceTo(point);
  }

  /** Keeps the common volume, canonicalizing a disjoint result to empty. */
  intersect(box: Box3): this {
    this.min.max(box.min);
    this.max.min(box.max);
    return this.isEmpty() ? this.makeEmpty() : this;
  }

  /** Grows the bounds to include the other box. */
  union(box: Box3): this {
    this.min.min(box.min);
    this.max.max(box.max);
    return this;
  }

  /** Moves both corners by the offset. */
  translate(offset: Vector3): this {
    this.min.add(offset);
    this.max.add(offset);
    return this;
  }

  /** Computes bounds of packed xyz vertices, with no intermediate point array. */
  setFromArray(values: ArrayLike<number>): this {
    this.makeEmpty();
    for (let i = 0; i + 2 < values.length; i += 3)
      this.expandByPoint(closest.set(values[i], values[i + 1], values[i + 2]));
    return this;
  }

  /** Encloses all eight transformed corners, including the homogeneous divide for projective matrices. Bounds describe projected corners; boxes crossing w=0 may have unbounded interiors. */
  applyMatrix4(matrix: Matrix4): this {
    if (this.isEmpty()) return this;
    const x0 = this.min.x,
      y0 = this.min.y,
      z0 = this.min.z;
    const x1 = this.max.x,
      y1 = this.max.y,
      z1 = this.max.z;
    const e = matrix.elements;
    if (
      e[3] === 0 &&
      e[7] === 0 &&
      e[11] === 0 &&
      e[15] === 1 &&
      Number.isFinite(x0) &&
      Number.isFinite(y0) &&
      Number.isFinite(z0) &&
      Number.isFinite(x1) &&
      Number.isFinite(y1) &&
      Number.isFinite(z1)
    ) {
      // Arvo's method for affine matrices on finite bounds.
      let minX = e[12],
        maxX = e[12];
      let minY = e[13],
        maxY = e[13];
      let minZ = e[14],
        maxZ = e[14];

      const e0 = e[0];
      if (e0 >= 0) {
        minX += e0 * x0;
        maxX += e0 * x1;
      } else {
        minX += e0 * x1;
        maxX += e0 * x0;
      }
      const e4 = e[4];
      if (e4 >= 0) {
        minX += e4 * y0;
        maxX += e4 * y1;
      } else {
        minX += e4 * y1;
        maxX += e4 * y0;
      }
      const e8 = e[8];
      if (e8 >= 0) {
        minX += e8 * z0;
        maxX += e8 * z1;
      } else {
        minX += e8 * z1;
        maxX += e8 * z0;
      }

      const e1 = e[1];
      if (e1 >= 0) {
        minY += e1 * x0;
        maxY += e1 * x1;
      } else {
        minY += e1 * x1;
        maxY += e1 * x0;
      }
      const e5 = e[5];
      if (e5 >= 0) {
        minY += e5 * y0;
        maxY += e5 * y1;
      } else {
        minY += e5 * y1;
        maxY += e5 * y0;
      }
      const e9 = e[9];
      if (e9 >= 0) {
        minY += e9 * z0;
        maxY += e9 * z1;
      } else {
        minY += e9 * z1;
        maxY += e9 * z0;
      }

      const e2 = e[2];
      if (e2 >= 0) {
        minZ += e2 * x0;
        maxZ += e2 * x1;
      } else {
        minZ += e2 * x1;
        maxZ += e2 * x0;
      }
      const e6 = e[6];
      if (e6 >= 0) {
        minZ += e6 * y0;
        maxZ += e6 * y1;
      } else {
        minZ += e6 * y1;
        maxZ += e6 * y0;
      }
      const e10 = e[10];
      if (e10 >= 0) {
        minZ += e10 * z0;
        maxZ += e10 * z1;
      } else {
        minZ += e10 * z1;
        maxZ += e10 * z0;
      }

      this.min.set(minX, minY, minZ);
      this.max.set(maxX, maxY, maxZ);
      return this;
    }
    this.makeEmpty();
    for (let i = 0; i < 8; i++)
      this.expandByPoint(
        transformHomogeneousPoint(
          closest.set(i & 1 ? x1 : x0, i & 2 ? y1 : y0, i & 4 ? z1 : z0),
          matrix,
        ),
      );
    return this;
  }

  /** Tests a sphere against the closest point on the box. */
  intersectsSphere(sphere: {
    readonly center: Vector3;
    readonly radius: number;
  }): boolean {
    return (
      sphere.radius >= 0 &&
      !this.isEmpty() &&
      this.clampPoint(sphere.center, closest).distanceToSquared(
        sphere.center,
      ) <=
        sphere.radius * sphere.radius
    );
  }

  /** Compares the exact coordinates of both corners. */
  equals(box: Box3): boolean {
    return (
      this.min.x === box.min.x &&
      this.min.y === box.min.y &&
      this.max.x === box.max.x &&
      this.max.y === box.max.y &&
      this.min.z === box.min.z &&
      this.max.z === box.max.z
    );
  }
}

const closest = /* @__PURE__ */ new Vector3();
