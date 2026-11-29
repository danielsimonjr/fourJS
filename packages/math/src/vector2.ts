import type { Matrix3 } from "./matrix3.js";
import { noteConstruction } from "./alloc-counter.js";

/**
 * Default tolerance for {@link Vector2.equalsApprox}. Chosen to sit a little
 * above float32 round-trip error so values that survive a GPU round trip still
 * compare equal, while staying far below any meaningful world-space distance
 * in the default metre unit system (§40).
 */
const DEFAULT_EPSILON = 1e-6;

/**
 * Mutable two-component vector (§7b).
 *
 * Allocation policy (§7b, plan D7): instance methods that produce a
 * "this-shaped" result mutate in place and return `this`; only
 * {@link Vector2.clone} constructs another vector. Array export without a
 * destination and component iteration allocate their respective containers. Scalar queries (`dot`, `lengthSq`,
 * `length`) and `equalsApprox` never allocate and never mutate.
 *
 * Change notification (plan D3): every mutator invokes {@link Vector2.onChanged}
 * after writing, which lets owners such as `Transform` bump their `version`
 * when a member vector is mutated through a method (§7). Direct field writes
 * (`v.x = 1`) bypass the hook by design and require an explicit `markDirty()`
 * on the owner.
 */
export class Vector2 {
  /** Identifies this vector dimension across realms. */
  get isVector2(): true {
    return true;
  }

  x: number;
  y: number;

  /**
   * Optional change hook invoked at the end of every mutator. Engine-internal:
   * owners install it, user code normally leaves it unset. It is intentionally
   * *not* copied by {@link Vector2.copy} or {@link Vector2.clone} — the hook
   * belongs to the owner of the instance, not to the value.
   */
  onChanged?: () => void;

  constructor(x = 0, y = 0) {
    this.x = x;
    this.y = y;
    noteConstruction();
  }

  /** Sets both components. */
  set(x: number, y: number): this {
    this.x = x;
    this.y = y;
    this.onChanged?.();
    return this;
  }

  /** Copies the components of `v` into this vector. The change hook is not copied. */
  copy(v: Vector2): this {
    return this.set(v.x, v.y);
  }

  /**
   * Allocates a new vector with the same components. The clone has no change
   * hook. This is the only method that constructs another vector (§7b).
   */
  clone(): Vector2 {
    return new Vector2(this.x, this.y);
  }

  /** Adds `v` component-wise. */
  add(v: Vector2): this {
    return this.addVectors(this, v);
  }

  /** Subtracts `v` component-wise. */
  sub(v: Vector2): this {
    return this.subVectors(this, v);
  }

  /** Multiplies both components by the scalar `s`. */
  scale(s: number): this {
    return this.set(this.x * s, this.y * s);
  }

  /** Multiplies every component by a scalar. */
  multiplyScalar(s: number): this {
    return this.scale(s);
  }

  /** Divides every component by a scalar. */
  divideScalar(s: number): this {
    return this.scale(1 / s);
  }

  /** Returns the squared Euclidean distance to the other vector. */
  distanceToSquared(v: Vector2): number {
    return this.distanceToSq(v);
  }

  /** Adds a scaled vector component-wise. */
  addScaledVector(v: Vector2, s: number): this {
    return this.addScaled(v, s);
  }

  /** Multiplies every component by a scalar. */
  multiplyScalar(s: number): this {
    return this.scale(s);
  }

  /** Divides every component by a scalar. */
  divideScalar(s: number): this {
    return this.scale(1 / s);
  }

  /** Returns the squared Euclidean distance to the other vector. */
  distanceToSquared(v: Vector2): number {
    return this.distanceToSq(v);
  }

  /** Adds a scaled vector component-wise. */
  addScaledVector(v: Vector2, s: number): this {
    return this.addScaled(v, s);
  }

  /** Dot product with `v`. Does not mutate. */
  dot(v: Vector2): number {
    return this.x * v.x + this.y * v.y;
  }

  /** Squared length. Preferred over {@link Vector2.length} for comparisons. */
  lengthSq(): number {
    return this.x * this.x + this.y * this.y;
  }

  /** Euclidean length. */
  length(): number {
    return Math.sqrt(this.x * this.x + this.y * this.y);
  }

  /**
   * Scales this vector to unit length.
   *
   * Zero-length behaviour (defined here, no other convention is normative):
   * normalizing a zero-length vector leaves it at `(0, 0)` rather than
   * producing `NaN` or throwing. There is no meaningful direction to pick, and
   * silently poisoning a hot path with `NaN` is worse than a no-op. The change
   * hook still fires, because the method completed as a mutator.
   *
   * Range behaviour — the guard below tests the **squared** length, so three
   * ranges leave this vector non-unit and none of them reports an error
   * (measured from a consumer seat, dogfood cycle 10); `Vector3.normalize`
   * documents the same three with numbers:
   *
   * - **Underflow.** A squared length that rounds to `0` (components below
   *   about `1.57e-162`) takes the zero-length branch, so the vector is left
   *   unchanged and non-unit.
   * - **Overflow.** A component at or above `1.3407807929942597e+154` squares
   *   to `Infinity`, so the reciprocal is `0` and this vector becomes `(0, 0)`.
   * - **Non-finite input.** An infinite component gives `NaN` in that slot and
   *   `0` in the other; a `NaN` component leaves the vector untouched, because
   *   `NaN > 0` is false.
   */
  normalize(): this {
    const lengthSquared = this.x * this.x + this.y * this.y;
    if (lengthSquared > 0) {
      const inverseLength = 1 / Math.sqrt(lengthSquared);
      this.x *= inverseLength;
      this.y *= inverseLength;
    }
    this.onChanged?.();
    return this;
  }

  /**
   * Moves this vector toward `target` by the factor `t`, mutating this vector.
   * `t = 0` leaves it unchanged, `t = 1` makes it equal to `target`. Values
   * outside `[0, 1]` extrapolate; no clamping is applied.
   */
  lerp(target: Vector2, t: number): this {
    return this.lerpVectors(this, target, t);
  }

  /**
   * Component-wise approximate equality: true when every component differs by
   * at most `epsilon` (absolute tolerance).
   */
  equalsApprox(v: Vector2, epsilon: number = DEFAULT_EPSILON): boolean {
    return (
      Math.abs(this.x - v.x) <= epsilon && Math.abs(this.y - v.y) <= epsilon
    );
  }

  /** Euclidean distance to `v`; `sqrt` of the squared sum, never `Math.hypot`, so results are bit-stable per runtime. Does not mutate. */
  distanceTo(v: Vector2): number {
    return Math.sqrt(this.distanceToSq(v));
  }

  /** Squared distance to `v`; preferred over {@link Vector2.distanceTo} for comparisons. Does not mutate. */
  distanceToSq(v: Vector2): number {
    const dx = this.x - v.x;
    const dy = this.y - v.y;
    return dx * dx + dy * dy;
  }

  /** Negates every component in place (reverses direction without allocating). */
  negate(): this {
    return this.scale(-1);
  }

  /** Multiplies by `v` component-wise (Hadamard product), e.g. for non-uniform scale. Alias-safe: `a.multiply(a)` squares. */
  multiply(v: Vector2): this {
    return this.set(this.x * v.x, this.y * v.y);
  }

  /** Replaces each component with the smaller of it and the matching component of `v` (AABB min accumulation). */
  min(v: Vector2): this {
    return this.set(Math.min(this.x, v.x), Math.min(this.y, v.y));
  }

  /** Replaces each component with the larger of it and the matching component of `v` (AABB max accumulation). */
  max(v: Vector2): this {
    return this.set(Math.max(this.x, v.x), Math.max(this.y, v.y));
  }

  /** Adds `v * s` in place (`this += v * s`) — the fused step integrators need, with no temporary vector. */
  addScaled(v: Vector2, s: number): this {
    return this.set(this.x + v.x * s, this.y + v.y * s);
  }

  /** 2D cross product (z of the 3D cross): `this.x * v.y - this.y * v.x`. Positive when `v` is counter-clockwise of this. Does not mutate. */
  cross(v: Vector2): number {
    return this.x * v.y - this.y * v.x;
  }

  /** Sets every component to the same value. */
  setScalar(value: number): this {
    return this.set(value, value);
  }

  /** Sets the x component. */
  setX(value: number): this {
    return this.set(value, this.y);
  }

  /** Sets the y component. */
  setY(value: number): this {
    return this.set(this.x, value);
  }

  /** Applies the scalar sum to each component. */
  addScalar(value: number): this {
    return this.set(this.x + value, this.y + value);
  }

  /** Sets this vector to the component-wise sum of the two operands. */
  addVectors(a: Vector2, b: Vector2): this {
    return this.set(a.x + b.x, a.y + b.y);
  }

  /** Applies the scalar difference to each component. */
  subScalar(value: number): this {
    return this.set(this.x - value, this.y - value);
  }

  /** Sets this vector to the component-wise difference of the two operands. */
  subVectors(a: Vector2, b: Vector2): this {
    return this.set(a.x - b.x, a.y - b.y);
  }

  /** Divides by the corresponding components of the other vector. */
  divide(v: Vector2): this {
    return this.set(this.x / v.x, this.y / v.y);
  }

  /** Clamps each component between its corresponding lower and upper bounds. */
  clamp(min: Vector2, max: Vector2): this {
    return this.set(
      Math.max(min.x, Math.min(max.x, this.x)),
      Math.max(min.y, Math.min(max.y, this.y)),
    );
  }

  /** Clamps all components to a common interval. */
  clampScalar(min: number, max: number): this {
    return this.set(
      Math.max(min, Math.min(max, this.x)),
      Math.max(min, Math.min(max, this.y)),
    );
  }

  /** Rounds each component down. */
  floor(): this {
    return this.set(Math.floor(this.x), Math.floor(this.y));
  }

  /** Rounds each component up. */
  ceil(): this {
    return this.set(Math.ceil(this.x), Math.ceil(this.y));
  }

  /** Rounds each component to its nearest integer. */
  round(): this {
    return this.set(Math.round(this.x), Math.round(this.y));
  }

  /** Truncates each component toward zero. */
  roundToZero(): this {
    return this.set(Math.trunc(this.x), Math.trunc(this.y));
  }

  /** Returns the sum of absolute component magnitudes. */
  manhattanLength(): number {
    return Math.abs(this.x) + Math.abs(this.y);
  }

  /** Returns the sum of absolute component differences. */
  manhattanDistanceTo(v: Vector2): number {
    return Math.abs(this.x - v.x) + Math.abs(this.y - v.y);
  }

  /** Returns the unsigned angle in radians, or π/2 if either vector is zero. */
  angleTo(v: Vector2): number {
    const denominator = Math.sqrt(this.lengthSq() * v.lengthSq());
    if (denominator === 0) return Math.PI / 2;
    return Math.acos(Math.max(-1, Math.min(1, this.dot(v) / denominator)));
  }

  /** Scales to the requested Euclidean length. Zero vectors stay zero. */
  setLength(length: number): this {
    const inverseLength = 1 / (this.length() || 1);
    return this.set(
      this.x * inverseLength * length,
      this.y * inverseLength * length,
    );
  }

  /** Scales the length into the inclusive interval while preserving direction. */
  clampLength(min: number, max: number): this {
    const currentLength = this.length();
    const inverseLength = 1 / (currentLength || 1);
    const length = Math.max(min, Math.min(max, currentLength));
    return this.set(
      this.x * inverseLength * length,
      this.y * inverseLength * length,
    );
  }

  /** Writes the linear interpolation between two vectors. Both inputs may alias this vector. */
  lerpVectors(a: Vector2, b: Vector2, t: number): this {
    return this.set(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
  }

  /** Compares every component using strict numeric equality. */
  equals(v: Vector2): boolean {
    return this.x === v.x && this.y === v.y;
  }

  /** Returns the angle from the positive x axis in radians. */
  angle(): number {
    return Math.atan2(-this.y, -this.x) + Math.PI;
  }

  /** Rotates this point about the supplied center in radians. */
  rotateAround(center: Vector2, angle: number): this {
    const x = this.x - center.x;
    const y = this.y - center.y;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    return this.set(x * cos - y * sin + center.x, x * sin + y * cos + center.y);
  }

  /** Reads a zero-based component and throws for an invalid index. */
  getComponent(index: number): number {
    switch (index) {
      case 0:
        return this.x;
      case 1:
        return this.y;
      default:
        throw new Error(`index is out of range: ${index}`);
    }
  }

  /** Sets a zero-based component and throws for an invalid index. */
  setComponent(index: number, value: number): this {
    switch (index) {
      case 0:
        return this.setX(value);
      case 1:
        return this.setY(value);
      default:
        throw new Error(`index is out of range: ${index}`);
    }
  }
  /** Dimension alias for the x component. */
  get width(): number {
    return this.x;
  }
  set width(value: number) {
    this.setX(value);
  }

  /** Dimension alias for the y component. */
  get height(): number {
    return this.y;
  }
  set height(value: number) {
    this.setY(value);
  }

  /** Reads consecutive components from an array or typed array. */
  fromArray(array: ArrayLike<number>, offset = 0): this {
    return this.set(array[offset], array[offset + 1]);
  }

  /** Writes to a supplied array or typed array. Omitting the destination creates a new array. */
  toArray(array?: undefined, offset?: number): number[];
  toArray<T extends { [index: number]: number }>(array: T, offset?: number): T;
  toArray(
    array: { [index: number]: number } = [],
    offset = 0,
  ): { [index: number]: number } {
    array[offset] = this.x;
    array[offset + 1] = this.y;
    return array;
  }

  /** Reads already-decoded components from one buffer attribute element. */
  fromBufferAttribute(
    attribute: {
      getX(index: number): number;
      getY(index: number): number;
    },
    index: number,
  ): this {
    return this.set(attribute.getX(index), attribute.getY(index));
  }

  /** Iterates over components in index order. */
  *[Symbol.iterator](): IterableIterator<number> {
    yield this.x;
    yield this.y;
  }

  /** Applies a column-major homogeneous 2D transform with an implicit third component of one. */
  applyMatrix3(m: Matrix3): this {
    const { x, y } = this;
    const e = m.elements;
    return this.set(e[0] * x + e[3] * y + e[6], e[1] * x + e[4] * y + e[7]);
  }
}
