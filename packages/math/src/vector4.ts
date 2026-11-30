import { Quaternion } from "./quaternion.js";
import type { Matrix4 } from "./matrix4.js";
import { noteConstruction } from "./alloc-counter.js";

/**
 * Default tolerance for {@link Vector4.equalsApprox}. See `vector2.ts` for the
 * rationale; all three vector types use the same value.
 */
const DEFAULT_EPSILON = 1e-6;

/**
 * Mutable four-component vector (§7b) — homogeneous coordinates, plane
 * equations, RGBA channels, and shader uniforms.
 *
 * Allocation policy (§7b, plan D7): instance methods that produce a
 * "this-shaped" result mutate in place and return `this`; only
 * {@link Vector4.clone} constructs another vector. Array export without a
 * destination and component iteration allocate their respective containers. Scalar queries (`dot`, `lengthSq`,
 * `length`) and `equalsApprox` never allocate and never mutate. All four
 * components — `w` included — participate in every operation; there is no
 * perspective divide here.
 *
 * Change notification (plan D3): every mutator invokes {@link Vector4.onChanged}
 * after writing. Direct field writes (`v.x = 1`) bypass the hook by design.
 */
export class Vector4 {
  /** Identifies this vector dimension across realms. */
  get isVector4(): true {
    return true;
  }

  x: number;
  y: number;
  z: number;
  w: number;

  /**
   * Optional change hook invoked at the end of every mutator. Engine-internal:
   * owners install it, user code normally leaves it unset. It is intentionally
   * *not* copied by {@link Vector4.copy} or {@link Vector4.clone}.
   */
  onChanged?: () => void;

  constructor(x = 0, y = 0, z = 0, w = 0) {
    this.x = x;
    this.y = y;
    this.z = z;
    this.w = w;
    noteConstruction();
  }

  /** Sets all four components. */
  set(x: number, y: number, z: number, w: number): this {
    this.x = x;
    this.y = y;
    this.z = z;
    this.w = w;
    this.onChanged?.();
    return this;
  }

  /** Copies a vector. A three-component source becomes a homogeneous point with W = 1. */
  copy(v: { x: number; y: number; z: number; w?: number }): this {
    return this.set(v.x, v.y, v.z, v.w ?? 1);
  }

  /**
   * Allocates a new vector with the same components. The clone has no change
   * hook. This is the only method that constructs another vector (§7b).
   */
  clone(): Vector4 {
    return new Vector4(this.x, this.y, this.z, this.w);
  }

  /** Adds `v` component-wise. */
  add(v: Vector4): this {
    return this.addVectors(this, v);
  }

  /** Subtracts `v` component-wise. */
  sub(v: Vector4): this {
    return this.subVectors(this, v);
  }

  /** Multiplies every component by the scalar `s`. */
  scale(s: number): this {
    return this.set(this.x * s, this.y * s, this.z * s, this.w * s);
  }

  /** Multiplies every component by a scalar. */
  multiplyScalar(s: number): this {
    return this.scale(s);
  }

  /** Divides every component by a scalar. */
  divideScalar(s: number): this {
    return this.scale(1 / s);
  }

  /** Dot product with `v`, including `w`. Does not mutate. */
  dot(v: Vector4): number {
    return this.x * v.x + this.y * v.y + this.z * v.z + this.w * v.w;
  }

  /** Squared length. Preferred over {@link Vector4.length} for comparisons. */
  lengthSq(): number {
    return (
      this.x * this.x + this.y * this.y + this.z * this.z + this.w * this.w
    );
  }

  /** Euclidean length over all four components. */
  length(): number {
    return Math.sqrt(
      this.x * this.x + this.y * this.y + this.z * this.z + this.w * this.w,
    );
  }

  /**
   * Scales this vector to unit length.
   *
   * Zero-length behaviour (defined here): normalizing a zero-length vector
   * leaves it at `(0, 0, 0, 0)` rather than producing `NaN` or throwing — there
   * is no meaningful direction to pick, and poisoning a hot path with `NaN` is
   * worse than a no-op. The change hook still fires.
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
   *   to `Infinity`, so the reciprocal is `0` and every component becomes `0`.
   * - **Non-finite input.** An infinite component gives `NaN` in that slot and
   *   `0` in the others; a `NaN` component leaves the vector untouched,
   *   because `NaN > 0` is false.
   */
  normalize(): this {
    const lengthSquared =
      this.x * this.x + this.y * this.y + this.z * this.z + this.w * this.w;
    if (lengthSquared > 0) {
      const inverseLength = 1 / Math.sqrt(lengthSquared);
      this.x *= inverseLength;
      this.y *= inverseLength;
      this.z *= inverseLength;
      this.w *= inverseLength;
    }
    this.onChanged?.();
    return this;
  }

  /**
   * Moves this vector toward `target` by the factor `t`, mutating this vector.
   * `t = 0` leaves it unchanged, `t = 1` makes it equal to `target`. Values
   * outside `[0, 1]` extrapolate; no clamping is applied.
   */
  lerp(target: Vector4, t: number): this {
    return this.lerpVectors(this, target, t);
  }

  /**
   * Component-wise approximate equality: true when every component differs by
   * at most `epsilon` (absolute tolerance).
   */
  equalsApprox(v: Vector4, epsilon: number = DEFAULT_EPSILON): boolean {
    return (
      Math.abs(this.x - v.x) <= epsilon &&
      Math.abs(this.y - v.y) <= epsilon &&
      Math.abs(this.z - v.z) <= epsilon &&
      Math.abs(this.w - v.w) <= epsilon
    );
  }

  /** Sets every component to the same value. */
  setScalar(value: number): this {
    return this.set(value, value, value, value);
  }

  /** Sets the x component. */
  setX(value: number): this {
    return this.set(value, this.y, this.z, this.w);
  }

  /** Sets the y component. */
  setY(value: number): this {
    return this.set(this.x, value, this.z, this.w);
  }

  /** Sets the z component. */
  setZ(value: number): this {
    return this.set(this.x, this.y, value, this.w);
  }

  /** Sets the w component. */
  setW(value: number): this {
    return this.set(this.x, this.y, this.z, value);
  }

  /** Applies the scalar sum to each component. */
  addScalar(value: number): this {
    return this.set(
      this.x + value,
      this.y + value,
      this.z + value,
      this.w + value,
    );
  }

  /** Sets this vector to the component-wise sum of the two operands. */
  addVectors(a: Vector4, b: Vector4): this {
    return this.set(a.x + b.x, a.y + b.y, a.z + b.z, a.w + b.w);
  }

  /** Applies the scalar difference to each component. */
  subScalar(value: number): this {
    return this.set(
      this.x - value,
      this.y - value,
      this.z - value,
      this.w - value,
    );
  }

  /** Sets this vector to the component-wise difference of the two operands. */
  subVectors(a: Vector4, b: Vector4): this {
    return this.set(a.x - b.x, a.y - b.y, a.z - b.z, a.w - b.w);
  }

  /** Divides by the corresponding components of the other vector. */
  divide(v: Vector4): this {
    return this.set(this.x / v.x, this.y / v.y, this.z / v.z, this.w / v.w);
  }

  /** Multiplies by the corresponding components of the other vector. */
  multiply(v: Vector4): this {
    return this.set(this.x * v.x, this.y * v.y, this.z * v.z, this.w * v.w);
  }

  /** Adds the other vector multiplied by the scalar. */
  addScaledVector(v: Vector4, s: number): this {
    return this.set(
      this.x + v.x * s,
      this.y + v.y * s,
      this.z + v.z * s,
      this.w + v.w * s,
    );
  }

  /** Reverses all four component signs. */
  negate(): this {
    return this.scale(-1);
  }

  /** Keeps the component-wise minimum. */
  min(v: Vector4): this {
    return this.set(
      Math.min(this.x, v.x),
      Math.min(this.y, v.y),
      Math.min(this.z, v.z),
      Math.min(this.w, v.w),
    );
  }

  /** Keeps the component-wise maximum. */
  max(v: Vector4): this {
    return this.set(
      Math.max(this.x, v.x),
      Math.max(this.y, v.y),
      Math.max(this.z, v.z),
      Math.max(this.w, v.w),
    );
  }

  /** Clamps each component between its corresponding lower and upper bounds. */
  clamp(min: Vector4, max: Vector4): this {
    return this.set(
      Math.max(min.x, Math.min(max.x, this.x)),
      Math.max(min.y, Math.min(max.y, this.y)),
      Math.max(min.z, Math.min(max.z, this.z)),
      Math.max(min.w, Math.min(max.w, this.w)),
    );
  }

  /** Clamps all components to a common interval. */
  clampScalar(min: number, max: number): this {
    return this.set(
      Math.max(min, Math.min(max, this.x)),
      Math.max(min, Math.min(max, this.y)),
      Math.max(min, Math.min(max, this.z)),
      Math.max(min, Math.min(max, this.w)),
    );
  }

  /** Rounds each component down. */
  floor(): this {
    return this.set(
      Math.floor(this.x),
      Math.floor(this.y),
      Math.floor(this.z),
      Math.floor(this.w),
    );
  }

  /** Rounds each component up. */
  ceil(): this {
    return this.set(
      Math.ceil(this.x),
      Math.ceil(this.y),
      Math.ceil(this.z),
      Math.ceil(this.w),
    );
  }

  /** Rounds each component to its nearest integer. */
  round(): this {
    return this.set(
      Math.round(this.x),
      Math.round(this.y),
      Math.round(this.z),
      Math.round(this.w),
    );
  }

  /** Truncates each component toward zero. */
  roundToZero(): this {
    return this.set(
      Math.trunc(this.x),
      Math.trunc(this.y),
      Math.trunc(this.z),
      Math.trunc(this.w),
    );
  }

  /** Returns the sum of absolute component magnitudes. */
  manhattanLength(): number {
    return (
      Math.abs(this.x) + Math.abs(this.y) + Math.abs(this.z) + Math.abs(this.w)
    );
  }

  /** Scales to the requested Euclidean length. Zero vectors stay zero. */
  setLength(length: number): this {
    const inverseLength = 1 / (this.length() || 1);
    return this.set(
      this.x * inverseLength * length,
      this.y * inverseLength * length,
      this.z * inverseLength * length,
      this.w * inverseLength * length,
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
      this.z * inverseLength * length,
      this.w * inverseLength * length,
    );
  }

  /** Writes the linear interpolation between two vectors. Both inputs may alias this vector. */
  lerpVectors(a: Vector4, b: Vector4, t: number): this {
    return this.set(
      a.x + (b.x - a.x) * t,
      a.y + (b.y - a.y) * t,
      a.z + (b.z - a.z) * t,
      a.w + (b.w - a.w) * t,
    );
  }

  /** Compares every component using strict numeric equality. */
  equals(v: Vector4): boolean {
    return this.x === v.x && this.y === v.y && this.z === v.z && this.w === v.w;
  }

  /** Transforms all four homogeneous coordinates by a column-major matrix. */
  applyMatrix4(m: Matrix4): this {
    const e = m.elements;
    const { x, y, z, w } = this;
    return this.set(
      e[0] * x + e[4] * y + e[8] * z + e[12] * w,
      e[1] * x + e[5] * y + e[9] * z + e[13] * w,
      e[2] * x + e[6] * y + e[10] * z + e[14] * w,
      e[3] * x + e[7] * y + e[11] * z + e[15] * w,
    );
  }

  /** Reads a zero-based component and throws for an invalid index. */
  getComponent(index: number): number {
    switch (index) {
      case 0:
        return this.x;
      case 1:
        return this.y;
      case 2:
        return this.z;
      case 3:
        return this.w;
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
      case 2:
        return this.setZ(value);
      case 3:
        return this.setW(value);
      default:
        throw new Error(`index is out of range: ${index}`);
    }
  }
  /** Dimension alias for the z component. */
  get width(): number {
    return this.z;
  }
  set width(value: number) {
    this.setZ(value);
  }

  /** Dimension alias for the w component. */
  get height(): number {
    return this.w;
  }
  set height(value: number) {
    this.setW(value);
  }

  /** Reads consecutive components from an array or typed array. */
  fromArray(array: ArrayLike<number>, offset = 0): this {
    return this.set(
      array[offset],
      array[offset + 1],
      array[offset + 2],
      array[offset + 3],
    );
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
    array[offset + 2] = this.z;
    array[offset + 3] = this.w;
    return array;
  }

  /** Reads already-decoded components from one buffer attribute element. */
  fromBufferAttribute(
    attribute: {
      getX(index: number): number;
      getY(index: number): number;
      getZ(index: number): number;
      getW(index: number): number;
    },
    index: number,
  ): this {
    return this.set(
      attribute.getX(index),
      attribute.getY(index),
      attribute.getZ(index),
      attribute.getW(index),
    );
  }

  /** Iterates over components in index order. */
  *[Symbol.iterator](): IterableIterator<number> {
    yield this.x;
    yield this.y;
    yield this.z;
    yield this.w;
  }

  /** Copies the translation column from a homogeneous transform. */
  setFromMatrixPosition(m: Matrix4): this {
    return this.fromArray(m.elements, 12);
  }

  /** Extracts a rotation axis and angle in radians from a unit quaternion. */
  setAxisAngleFromQuaternion(q: Quaternion): this {
    const length = Math.hypot(q.x, q.y, q.z);
    const angle = 2 * Math.atan2(length, q.w);
    if (length === 0) return this.set(1, 0, 0, angle);
    return this.set(q.x / length, q.y / length, q.z / length, angle);
  }

  /** Extracts the shortest axis-angle rotation from the upper 3×3 of a pure rotation matrix. */
  setAxisAngleFromRotationMatrix(matrix: Matrix4): this {
    const q = rotation.setFromRotationMatrix(matrix);
    // q and -q encode the same rotation. Positive w selects an angle at most π.
    if (q.w < 0) q.set(-q.x, -q.y, -q.z, -q.w);
    return this.setAxisAngleFromQuaternion(q);
  }
}

const rotation = /* @__PURE__ */ new Quaternion();
