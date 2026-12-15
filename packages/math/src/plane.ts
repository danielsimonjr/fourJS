import { noteConstruction } from "./alloc-counter.js";
import type { Line3 } from "./line3.js";
import { Matrix3 } from "./matrix3.js";
import type { Matrix4 } from "./matrix4.js";
import { Vector3 } from "./vector3.js";

const edge = new Vector3();
const point = new Vector3();
const normalMatrix = new Matrix3();

/** The oriented plane normal·point + constant = 0. Distance and projection accept non-unit normals. */
export class Plane {
  readonly isPlane = true;
  constructor(
    public normal = new Vector3(1, 0, 0),
    public constant = 0,
  ) {
    noteConstruction();
  }
  /** Returns independent JSON data for the plane. */
  toJSON(): { normal: number[]; constant: number } {
    return { normal: this.normal.toArray(), constant: this.constant };
  }

  /** Restores the plane while retaining its normal vector. */
  fromJSON(data: { normal: ArrayLike<number>; constant: number }): this {
    this.normal.fromArray(data.normal);
    this.constant = data.constant;
    return this;
  }

  /** Copies the equation coefficients. */
  set(normal: Vector3, constant: number): this {
    this.normal.copy(normal);
    this.constant = constant;
    return this;
  }
  /** Sets nx, ny, nz and the additive plane constant. */
  setComponents(x: number, y: number, z: number, constant: number): this {
    this.normal.set(x, y, z);
    this.constant = constant;
    return this;
  }
  /** Defines the plane through a point with the given oriented normal. */
  setFromNormalAndCoplanarPoint(normal: Vector3, p: Vector3): this {
    return this.set(normal, -p.dot(normal));
  }
  /** Uses the right-handed orientation of three points. Collinear inputs produce a zero plane. */
  setFromCoplanarPoints(a: Vector3, b: Vector3, c: Vector3): this {
    point.subVectors(b, a).cross(edge.subVectors(c, a)).normalize();
    return this.setFromNormalAndCoplanarPoint(point, a);
  }
  /** Copies another plane. */
  copy(other: Plane): this {
    return this.set(other.normal, other.constant);
  }
  /** Returns an independent plane. */
  clone(): Plane {
    return new Plane(this.normal.clone(), this.constant);
  }
  /** Scales the coefficients to a unit normal without changing the plane. */
  normalize(): this {
    const length = this.normal.length();
    if (length) {
      this.normal.divideScalar(length);
      this.constant /= length;
    }
    return this;
  }
  /** Reverses orientation. */
  negate(): this {
    this.normal.negate();
    this.constant = -this.constant;
    return this;
  }
  /** Signed perpendicular distance to a point. A zero normal has no defined distance. */
  distanceToPoint(p: Vector3): number {
    return (this.normal.dot(p) + this.constant) / this.normal.length();
  }
  /** Signed distance to the nearest surface of a sphere on the positive side. */
  distanceToSphere(sphere: {
    readonly center: Vector3;
    readonly radius: number;
  }): number {
    return this.distanceToPoint(sphere.center) - sphere.radius;
  }
  /** Projects a point orthogonally onto the plane. */
  projectPoint(p: Vector3, target: Vector3): Vector3 {
    const scale =
      -(this.normal.dot(p) + this.constant) / this.normal.lengthSq();
    return target.set(
      p.x + this.normal.x * scale,
      p.y + this.normal.y * scale,
      p.z + this.normal.z * scale,
    );
  }
  /** Writes the coplanar point closest to the origin. */
  coplanarPoint(target: Vector3): Vector3 {
    return target
      .copy(this.normal)
      .multiplyScalar(-this.constant / this.normal.lengthSq());
  }
  /** Returns the first point of intersection with a closed segment; a coplanar segment returns its start. */
  intersectLine(line: Line3, target: Vector3): Vector3 | null {
    const denominator = this.normal.dot(line.delta(edge));
    const distance = this.normal.dot(line.start) + this.constant;
    if (!denominator) return distance === 0 ? target.copy(line.start) : null;
    const t = -distance / denominator;
    return t >= 0 && t <= 1 ? line.at(t, target) : null;
  }
  /**
   * Tests whether a segment touches or crosses a nondegenerate plane.
   * Set includeContact to false to require a strict crossing, as in r187.
   */
  intersectsLine(line: Line3, includeContact = true): boolean {
    if (includeContact) {
      return (
        this.normal.lengthSq() > 0 && this.intersectLine(line, point) !== null
      );
    }
    const start = this.normal.dot(line.start) + this.constant;
    const end = this.normal.dot(line.end) + this.constant;
    return (start < 0 && end > 0) || (start > 0 && end < 0);
  }
  /** Tests an axis-aligned volume using its two support points along the normal. */
  intersectsBox(box: {
    readonly min: Vector3;
    readonly max: Vector3;
  }): boolean {
    const { min, max } = box;
    if (min.x > max.x || min.y > max.y || min.z > max.z) return false;
    let lo = 0,
      hi = 0;
    for (const axis of ["x", "y", "z"] as const) {
      const n = this.normal[axis];
      if (n === 0) continue;
      const a = n * min[axis],
        b = n * max[axis];
      lo += Math.min(a, b);
      hi += Math.max(a, b);
    }
    return lo <= -this.constant && hi >= -this.constant;
  }
  /** Tests whether a sphere touches either side. */
  intersectsSphere(sphere: {
    readonly center: Vector3;
    readonly radius: number;
  }): boolean {
    return Math.abs(this.distanceToPoint(sphere.center)) <= sphere.radius;
  }
  /** Applies an affine transform using the inverse-transpose normal matrix. */
  applyMatrix4(m: Matrix4, n = normalMatrix.getNormalMatrix(m)): this {
    this.coplanarPoint(point).applyMatrix4(m);
    this.normal.applyNormalMatrix(n);
    return this.setFromNormalAndCoplanarPoint(this.normal, point);
  }
  /** Translates the plane in world space. */
  translate(offset: Vector3): this {
    this.constant -= offset.dot(this.normal);
    return this;
  }
  /** Compares the exact oriented equation coefficients. */
  equals(other: Plane): boolean {
    return this.normal.equals(other.normal) && this.constant === other.constant;
  }
}
