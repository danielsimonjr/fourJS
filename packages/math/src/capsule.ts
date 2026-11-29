import type { Box3 } from "./box3.js";
import { Line3 } from "./line3.js";
import { Vector3 } from "./vector3.js";

const point = new Vector3();
const dimensions = ["x", "y", "z"] as const;

/** A closed sphere swept along a finite segment. A negative radius denotes an empty capsule. */
export class Capsule {
  /** Central segment, including the centers of both end caps. */
  readonly axis: Line3;

  constructor(
    start = new Vector3(),
    end = new Vector3(0, 1, 0),
    public radius = 1,
  ) {
    this.axis = new Line3(start, end);
  }

  /** Copies the central segment coordinates and radius. */
  set(start: Vector3, end: Vector3, radius: number): this {
    this.axis.set(start, end);
    this.radius = radius;
    return this;
  }

  /** Copies another capsule into existing endpoint storage. */
  copy(other: Capsule): this {
    return this.set(other.axis.start, other.axis.end, other.radius);
  }

  /** Creates a capsule with independent endpoint storage. */
  clone(): Capsule {
    return new Capsule().copy(this);
  }

  /** Writes the center of symmetry. */
  getCenter(out: Vector3): Vector3 {
    return this.axis.getCenter(out);
  }

  /** Translates both ends in place. */
  translate(offset: Vector3): this {
    const { x, y, z } = offset;
    const { start, end } = this.axis;
    start.set(start.x + x, start.y + y, start.z + z);
    if (end !== start) end.set(end.x + x, end.y + y, end.z + z);
    return this;
  }

  /** Writes the tight axis-aligned bounds. */
  getBoundingBox(out: Box3): Box3 {
    out.makeEmpty();
    if (this.radius >= 0)
      out
        .expandByPoint(this.axis.start)
        .expandByPoint(this.axis.end)
        .expandByScalar(this.radius);
    return out;
  }

  /** Tests whether a point lies inside or touches the capsule. */
  containsPoint(value: Vector3): boolean {
    return (
      this.radius >= 0 &&
      this.axis.closestPointToPoint(value, true, point).distanceToSq(value) <=
        this.radius * this.radius
    );
  }

  /** Tests overlap including tangent contact between the swept segments. */
  intersectsCapsule(other: Capsule): boolean {
    return (
      this.radius >= 0 &&
      other.radius >= 0 &&
      this.axis.distanceSqToLine3(other.axis) <=
        (this.radius + other.radius) ** 2
    );
  }

  /** Tests exact contact with a closed axis-aligned box, including rounded edges and corners. */
  intersectsBox(box: Box3): boolean {
    if (this.radius < 0 || box.isEmpty()) return false;
    const { start, end } = this.axis;
    // Between consecutive face crossings, squared point-to-box distance is a quadratic in t.
    // Minimize it on each closed interval, visiting at most seven intervals.
    let lower = 0;
    while (lower < 1) {
      let upper = 1;
      for (const k of dimensions) {
        const delta = end[k] - start[k];
        if (delta === 0) continue;
        const entry = (box.min[k] - start[k]) / delta,
          exit = (box.max[k] - start[k]) / delta;
        if (entry > lower && entry < upper) upper = entry;
        if (exit > lower && exit < upper) upper = exit;
      }
      const mid = (lower + upper) * 0.5;
      let quadratic = 0,
        linear = 0;
      for (const k of dimensions) {
        const delta = end[k] - start[k],
          coordinate = start[k] + delta * mid;
        if (coordinate >= box.min[k] && coordinate <= box.max[k]) continue;
        const face = coordinate < box.min[k] ? box.min[k] : box.max[k];
        quadratic += delta * delta;
        linear += delta * (start[k] - face);
      }
      const t =
        quadratic === 0
          ? mid
          : Math.max(lower, Math.min(upper, -linear / quadratic));
      this.axis.at(t, point);
      if (box.distanceToPoint(point) <= this.radius) return true;
      lower = upper;
    }
    return false;
  }
}
