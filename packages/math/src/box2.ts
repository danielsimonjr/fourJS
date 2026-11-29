import { noteConstruction } from "./alloc-counter.js";
import { Vector2 } from "./vector2.js";

/** Axis-aligned bounds with inclusive edges. An empty box accepts its first point anywhere. */
export class Box2 {
  readonly isBox2 = true;

  constructor(
    public min = new Vector2(Infinity, Infinity),
    public max = new Vector2(-Infinity, -Infinity),
  ) {
    noteConstruction();
  }

  /** Copies the two corners into the existing vectors. */
  set(min: Vector2, max: Vector2): this {
    this.min.copy(min);
    this.max.copy(max);
    return this;
  }

  /** Computes the bounding box of a sequence of points. */
  setFromPoints(points: readonly Vector2[]): this {
    this.makeEmpty();
    for (const point of points) this.expandByPoint(point);
    return this;
  }

  /** Sets bounds around a center using full axis lengths. */
  setFromCenterAndSize(center: Vector2, size: Vector2): this {
    const { x, y } = center;
    const dx = size.x * 0.5;
    const dy = size.y * 0.5;
    this.min.set(x - dx, y - dy);
    this.max.set(x + dx, y + dy);
    return this;
  }

  /** Allocates an independent copy of both corners. */
  clone(): Box2 {
    return new Box2(this.min.clone(), this.max.clone());
  }

  /** Copies another box. */
  copy(box: Box2): this {
    return this.set(box.min, box.max);
  }

  /** Resets the corners to the empty-box sentinel. */
  makeEmpty(): this {
    this.min.set(Infinity, Infinity);
    this.max.set(-Infinity, -Infinity);
    return this;
  }

  /** Reports whether either axis has reversed bounds. */
  isEmpty(): boolean {
    return this.min.x > this.max.x || this.min.y > this.max.y;
  }

  /** Writes the midpoint, or zero for an empty box. */
  getCenter(target: Vector2): Vector2 {
    return this.isEmpty()
      ? target.set(0, 0)
      : target.set(
          (this.min.x + this.max.x) * 0.5,
          (this.min.y + this.max.y) * 0.5,
        );
  }

  /** Writes the axis lengths, or zero for an empty box. */
  getSize(target: Vector2): Vector2 {
    return this.isEmpty()
      ? target.set(0, 0)
      : target.set(this.max.x - this.min.x, this.max.y - this.min.y);
  }

  /** Includes a point in the current bounds. */
  expandByPoint(point: Vector2): this {
    this.min.min(point);
    this.max.max(point);
    return this;
  }

  /** Moves both ends outward by the supplied per-axis margins. */
  expandByVector(margin: Vector2): this {
    this.min.sub(margin);
    this.max.add(margin);
    return this;
  }

  /** Moves both ends outward by a uniform margin. */
  expandByScalar(margin: number): this {
    this.min.set(this.min.x - margin, this.min.y - margin);
    this.max.set(this.max.x + margin, this.max.y + margin);
    return this;
  }

  /** Tests both coordinates against the inclusive bounds. */
  containsPoint(point: Vector2): boolean {
    return (
      point.x >= this.min.x &&
      point.x <= this.max.x &&
      point.y >= this.min.y &&
      point.y <= this.max.y
    );
  }

  /** Tests whether the other box fits inside these bounds. */
  containsBox(box: Box2): boolean {
    return (
      box.min.x >= this.min.x &&
      box.min.y >= this.min.y &&
      box.max.x <= this.max.x &&
      box.max.y <= this.max.y
    );
  }

  /** Writes normalized coordinates relative to the two corners. */
  getParameter(point: Vector2, target: Vector2): Vector2 {
    return target.set(
      (point.x - this.min.x) / (this.max.x - this.min.x),
      (point.y - this.min.y) / (this.max.y - this.min.y),
    );
  }

  /** Includes intersections that touch along one edge or at a corner. */
  intersectsBox(box: Box2): boolean {
    return (
      this.min.x <= box.max.x &&
      this.max.x >= box.min.x &&
      this.min.y <= box.max.y &&
      this.max.y >= box.min.y
    );
  }

  /** Writes the closest point in the bounds. */
  clampPoint(point: Vector2, target: Vector2): Vector2 {
    return target.set(
      Math.max(this.min.x, Math.min(this.max.x, point.x)),
      Math.max(this.min.y, Math.min(this.max.y, point.y)),
    );
  }

  /** Returns zero inside the box and Euclidean distance outside it. */
  distanceToPoint(point: Vector2): number {
    return this.clampPoint(point, closest).distanceTo(point);
  }

  /** Keeps the common area, canonicalizing a disjoint result to empty. */
  intersect(box: Box2): this {
    this.min.max(box.min);
    this.max.min(box.max);
    return this.isEmpty() ? this.makeEmpty() : this;
  }

  /** Grows the bounds to include the other box. */
  union(box: Box2): this {
    this.min.min(box.min);
    this.max.max(box.max);
    return this;
  }

  /** Moves both corners by the offset. */
  translate(offset: Vector2): this {
    this.min.add(offset);
    this.max.add(offset);
    return this;
  }

  /** Compares the exact coordinates of both corners. */
  equals(box: Box2): boolean {
    return (
      this.min.x === box.min.x &&
      this.min.y === box.min.y &&
      this.max.x === box.max.x &&
      this.max.y === box.max.y
    );
  }
}

const closest = new Vector2();
