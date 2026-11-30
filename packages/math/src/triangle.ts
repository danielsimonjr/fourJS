import { noteConstruction } from "./alloc-counter.js";
import { Plane } from "./plane.js";
import type { Vector2 } from "./vector2.js";
import type { Vector4 } from "./vector4.js";
import { Vector3 } from "./vector3.js";

const ab = new Vector3(),
  ac = new Vector3(),
  ap = new Vector3(),
  weights = new Vector3(),
  candidate = new Vector3(),
  best = new Vector3();

/** Triangle point queries in 3D; methods write into caller-owned vectors. */
export class Triangle {
  constructor(
    public a = new Vector3(),
    public b = new Vector3(),
    public c = new Vector3(),
  ) {
    noteConstruction();
  }
  /** Sets all three vertices. */
  set(a: Vector3, b: Vector3, c: Vector3): this {
    const bx = b.x,
      by = b.y,
      bz = b.z,
      cx = c.x,
      cy = c.y,
      cz = c.z;
    this.a.copy(a);
    this.b.set(bx, by, bz);
    this.c.set(cx, cy, cz);
    return this;
  }
  /** Copies three indexed points in the supplied winding order. */
  setFromPointsAndIndices(
    points: readonly Vector3[],
    i0: number,
    i1: number,
    i2: number,
  ): this {
    return this.set(points[i0], points[i1], points[i2]);
  }
  /** Decodes three indexed attribute positions in the supplied winding order. */
  setFromAttributeAndIndices(
    attribute: Parameters<Vector3["fromBufferAttribute"]>[0],
    i0: number,
    i1: number,
    i2: number,
  ): this {
    return this.set(
      ab.fromBufferAttribute(attribute, i0),
      ac.fromBufferAttribute(attribute, i1),
      ap.fromBufferAttribute(attribute, i2),
    );
  }
  /** Interpolates decoded indexed attribute components using barycentric weights. */
  static getInterpolatedAttribute<
    T extends { x: number; y: number; set(...components: number[]): unknown },
  >(
    attribute: { getComponent(index: number, component: number): number },
    i0: number,
    i1: number,
    i2: number,
    weights: Vector3,
    target: T,
  ): T {
    const blend = (component: number) =>
      weights.x * attribute.getComponent(i0, component) +
      weights.y * attribute.getComponent(i1, component) +
      weights.z * attribute.getComponent(i2, component);
    const x = blend(0),
      y = blend(1);
    if ("w" in target) target.set(x, y, blend(2), blend(3));
    else if ("z" in target) target.set(x, y, blend(2));
    else target.set(x, y);
    return target;
  }
  /** Copies the vertices from another triangle. */
  copy(other: Triangle): this {
    return this.set(other.a, other.b, other.c);
  }
  /** Creates an independent copy. */
  clone(): Triangle {
    return new Triangle(this.a.clone(), this.b.clone(), this.c.clone());
  }
  /** Uses the vertex order to orient the normal; collinear vertices yield zero. */
  getNormal(target: Vector3): Vector3 {
    ab.subVectors(this.b, this.a);
    ac.subVectors(this.c, this.a);
    return target.crossVectors(ab, ac).normalize();
  }
  /** Computes the unsigned triangle area. */
  getArea(): number {
    return (
      ab
        .subVectors(this.b, this.a)
        .cross(ac.subVectors(this.c, this.a))
        .length() / 2
    );
  }
  /** Returns the centroid of the three vertices. */
  getMidpoint(target: Vector3): Vector3 {
    return target.set(
      (this.a.x + this.b.x + this.c.x) / 3,
      (this.a.y + this.b.y + this.c.y) / 3,
      (this.a.z + this.b.z + this.c.z) / 3,
    );
  }
  /** Writes the oriented plane through the triangle. */
  getPlane(target: Plane): Plane {
    return target.setFromCoplanarPoints(this.a, this.b, this.c);
  }
  /** Computes barycentric coordinates of the projected point in (a,b,c) order. */
  getBarycoord(p: Vector3, target: Vector3): Vector3 | null {
    ab.subVectors(this.b, this.a);
    ac.subVectors(this.c, this.a);
    ap.subVectors(p, this.a);
    const d00 = ab.dot(ab),
      d01 = ab.dot(ac),
      d11 = ac.dot(ac);
    const denom = d00 * d11 - d01 * d01;
    if (denom <= 0) {
      target.set(0, 0, 0);
      return null;
    }
    const d20 = ap.dot(ab),
      d21 = ap.dot(ac);
    const v = (d11 * d20 - d01 * d21) / denom,
      w = (d00 * d21 - d01 * d20) / denom;
    return target.set(1 - v - w, v, w);
  }
  /** Tests the orthogonal projection of a point, including edges. */
  containsPoint(p: Vector3): boolean {
    return (
      this.getBarycoord(p, weights) !== null &&
      weights.x >= 0 &&
      weights.y >= 0 &&
      weights.z >= 0
    );
  }
  /** Whether a ray travelling along the direction approaches the oriented front face. */
  isFrontFacing(direction: Vector3): boolean {
    return this.getNormal(ap).dot(direction) < 0;
  }
  /** Interpolates 2D, 3D or 4D attributes, returning null and zeroing the result for a degenerate triangle. */
  getInterpolation<T extends Vector2 | Vector3 | Vector4>(
    p: Vector3,
    a: T,
    b: T,
    c: T,
    target: T,
  ): T | null {
    if (!this.getBarycoord(p, weights)) {
      target.setScalar(0);
      return null;
    }
    const component = (i: number): number =>
      a.getComponent(i) * weights.x +
      b.getComponent(i) * weights.y +
      c.getComponent(i) * weights.z;
    // Read before writing so interpolation may reuse one of the inputs.
    const x = component(0),
      y = component(1);
    if ("w" in target) target.set(x, y, component(2), component(3));
    else if ("z" in target) target.set(x, y, component(2));
    else target.set(x, y);
    return target;
  }
  /** Closest point on the filled triangle, including collapsed triangles and edges. */
  closestPointToPoint(p: Vector3, target: Vector3): Vector3 {
    if (this.containsPoint(p)) {
      return target.set(
        this.a.x * weights.x + this.b.x * weights.y + this.c.x * weights.z,
        this.a.y * weights.x + this.b.y * weights.y + this.c.y * weights.z,
        this.a.z * weights.x + this.b.z * weights.y + this.c.z * weights.z,
      );
    }
    let distance = Infinity;
    for (let i = 0; i < 3; i++) {
      const start = i === 0 ? this.a : i === 1 ? this.b : this.c;
      const end = i === 0 ? this.b : i === 1 ? this.c : this.a;
      ab.subVectors(end, start);
      const squared = ab.lengthSq();
      const t = squared
        ? Math.max(0, Math.min(1, ap.subVectors(p, start).dot(ab) / squared))
        : 0;
      candidate.copy(start).addScaled(ab, t);
      const next = candidate.distanceToSquared(p);
      if (next < distance) {
        distance = next;
        best.copy(candidate);
      }
    }
    return target.copy(best);
  }
  /** Tests equality with the same vertex ordering. */
  equals(other: Triangle): boolean {
    return (
      this.a.equals(other.a) && this.b.equals(other.b) && this.c.equals(other.c)
    );
  }
}
