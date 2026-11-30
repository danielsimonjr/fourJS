import { noteConstruction } from "./alloc-counter.js";
import { Box3 } from "./box3.js";
import type { Matrix4 } from "./matrix4.js";
import { Vector3 } from "./vector3.js";

const delta = /* @__PURE__ */ new Vector3();
const bounds = /* @__PURE__ */ new Box3();

/** A closed 3D sphere. A negative radius represents the empty set. */
export class Sphere {
  readonly isSphere = true;
  constructor(
    public center = new Vector3(),
    public radius = -1,
  ) {
    noteConstruction();
  }

  /** Returns independent JSON data for the sphere. */
  toJSON(): { center: number[]; radius: number } {
    return { center: this.center.toArray(), radius: this.radius };
  }

  /** Restores the sphere while retaining its center vector. */
  fromJSON(data: { center: ArrayLike<number>; radius: number }): this {
    this.center.fromArray(data.center);
    this.radius = data.radius;
    return this;
  }

  /** Sets a center and radius while retaining the existing center vector. */
  set(center: Vector3, radius: number): this {
    this.center.copy(center);
    this.radius = radius;
    return this;
  }
  /** Copies another sphere. */
  copy(other: Sphere): this {
    return this.set(other.center, other.radius);
  }
  /** Returns an independently mutable copy. */
  clone(): Sphere {
    return new Sphere(this.center.clone(), this.radius);
  }
  /** Clears the volume. */
  makeEmpty(): this {
    this.center.set(0, 0, 0);
    this.radius = -1;
    return this;
  }
  /** Reports whether this sphere contains no points. */
  isEmpty(): boolean {
    return this.radius < 0;
  }
  /** Encloses the supplied points around their bounds midpoint or a specified center. */
  setFromPoints(points: readonly Vector3[], center?: Vector3): this {
    if (!points.length) return this.makeEmpty();
    if (center) this.center.copy(center);
    else bounds.setFromPoints(points).getCenter(this.center);
    let squared = 0;
    for (const point of points)
      squared = Math.max(squared, this.center.distanceToSquared(point));
    this.radius = Math.sqrt(squared);
    return this;
  }
  /** Tests a point against the inclusive surface. */
  containsPoint(point: Vector3): boolean {
    return (
      !this.isEmpty() &&
      this.center.distanceToSquared(point) <= this.radius * this.radius
    );
  }
  /** Signed distance to the surface, negative inside and infinite for an empty sphere. */
  distanceToPoint(point: Vector3): number {
    return this.isEmpty()
      ? Infinity
      : this.center.distanceTo(point) - this.radius;
  }
  /** Tests whether the two closed spheres have a point in common. */
  intersectsSphere(other: Sphere): boolean {
    return (
      !this.isEmpty() &&
      !other.isEmpty() &&
      this.center.distanceToSquared(other.center) <=
        (this.radius + other.radius) ** 2
    );
  }
  /** Tests an axis-aligned box. */
  intersectsBox(box: Box3): boolean {
    return box.intersectsSphere(this);
  }
  /** Projects exterior points onto the surface. Empty spheres return the input point. */
  clampPoint(point: Vector3, target: Vector3): Vector3 {
    if (this.isEmpty() || this.containsPoint(point)) return target.copy(point);
    delta
      .subVectors(point, this.center)
      .normalize()
      .multiplyScalar(this.radius);
    return target.copy(this.center).add(delta);
  }
  /** Writes the enclosing axis-aligned box. */
  getBoundingBox(target: Box3): Box3 {
    return this.isEmpty()
      ? target.makeEmpty()
      : target.set(this.center, this.center).expandByScalar(this.radius);
  }
  /** Moves the center by an offset. */
  translate(offset: Vector3): this {
    this.center.add(offset);
    return this;
  }
  /** Transforms an affine sphere conservatively, including sheared transforms. */
  applyMatrix4(matrix: Matrix4): this {
    this.center.applyMatrix4(matrix);
    if (!this.isEmpty()) {
      const m = matrix.elements;
      const dot = (a: number, b: number) =>
        m[a] * m[b] + m[a + 1] * m[b + 1] + m[a + 2] * m[b + 2];
      const xy = Math.abs(dot(0, 4)),
        xz = Math.abs(dot(0, 8)),
        yz = Math.abs(dot(4, 8));
      // The largest row sum of AᵀA bounds its largest eigenvalue. For a
      // rotated diagonal scale this equals the squared longest axis.
      this.radius *= Math.sqrt(
        Math.max(dot(0, 0) + xy + xz, dot(4, 4) + xy + yz, dot(8, 8) + xz + yz),
      );
    }
    return this;
  }
  /** Grows just enough to enclose a point, moving the center as needed. */
  expandByPoint(point: Vector3): this {
    if (this.isEmpty()) return this.set(point, 0);
    delta.subVectors(point, this.center);
    const length = delta.length();
    if (length > this.radius) {
      const extra = (length - this.radius) / 2;
      this.center.addScaled(delta, extra / length);
      this.radius += extra;
    }
    return this;
  }
  /** Replaces this sphere by the smallest sphere enclosing both inputs. */
  union(other: Sphere): this {
    if (other.isEmpty()) return this;
    if (this.isEmpty()) return this.copy(other);
    delta.subVectors(other.center, this.center);
    const length = delta.length();
    if (this.radius >= length + other.radius) return this;
    if (other.radius >= length + this.radius) return this.copy(other);
    const radius = (length + this.radius + other.radius) / 2;
    this.center.addScaled(delta, (radius - this.radius) / length);
    this.radius = radius;
    return this;
  }
  /** Compares the exact center and radius. */
  equals(other: Sphere): boolean {
    return this.center.equals(other.center) && this.radius === other.radius;
  }
}
