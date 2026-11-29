import type { Quaternion } from "./quaternion.js";
import type { Matrix3 } from "./matrix3.js";
import { noteConstruction } from "./alloc-counter.js";
import type { Matrix4 } from "./matrix4.js";

/**
 * Default tolerance for {@link Vector3.equalsApprox}. See `vector2.ts` for the
 * rationale; all three vector types use the same value.
 */
const DEFAULT_EPSILON = 1e-6;

/**
 * Mutable three-component vector (§7b) — the primary vector type of the engine
 * (§7 transforms, §11 motion, §20+ physics). The world is right-handed with +Y
 * up in both 2D and 3D (§7a).
 *
 * Allocation policy (§7b, plan D7): instance methods that produce a
 * "this-shaped" result mutate in place and return `this`; only
 * {@link Vector3.clone} constructs another vector. Array export without a
 * destination and component iteration allocate their respective containers. Scalar queries (`dot`, `lengthSq`,
 * `length`) and `equalsApprox` never allocate and never mutate.
 *
 * Change notification (plan D3): every mutator invokes {@link Vector3.onChanged}
 * after writing. Direct field writes (`v.x = 1`) bypass the hook by design.
 */
export class Vector3 {
  /** Identifies this vector dimension across realms. */
  get isVector3(): true {
    return true;
  }

  x: number;
  y: number;
  z: number;

  /**
   * Optional change hook invoked at the end of every mutator. Engine-internal:
   * owners install it, user code normally leaves it unset. It is intentionally
   * *not* copied by {@link Vector3.copy} or {@link Vector3.clone}.
   */
  onChanged?: () => void;

  constructor(x = 0, y = 0, z = 0) {
    this.x = x;
    this.y = y;
    this.z = z;
    noteConstruction();
  }

  /** Sets all three components. */
  set(x: number, y: number, z: number): this {
    this.x = x;
    this.y = y;
    this.z = z;
    this.onChanged?.();
    return this;
  }

  /** Copies the components of `v` into this vector. The change hook is not copied. */
  copy(v: Vector3): this {
    this.x = v.x;
    this.y = v.y;
    this.z = v.z;
    this.onChanged?.();
    return this;
  }

  /**
   * Allocates a new vector with the same components. The clone has no change
   * hook. This is the only method that constructs another vector (§7b).
   */
  clone(): Vector3 {
    return new Vector3(this.x, this.y, this.z);
  }

  /** Adds `v` component-wise. */
  add(v: Vector3): this {
    this.x += v.x;
    this.y += v.y;
    this.z += v.z;
    this.onChanged?.();
    return this;
  }

  /** Subtracts `v` component-wise. */
  sub(v: Vector3): this {
    this.x -= v.x;
    this.y -= v.y;
    this.z -= v.z;
    this.onChanged?.();
    return this;
  }

  /** Multiplies every component by the scalar `s`. */
  scale(s: number): this {
    this.x *= s;
    this.y *= s;
    this.z *= s;
    this.onChanged?.();
    return this;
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
  distanceToSquared(v: Vector3): number {
    return this.distanceToSq(v);
  }

  /** Adds a scaled vector component-wise. */
  addScaledVector(v: Vector3, s: number): this {
    return this.addScaled(v, s);
  }

  /** Dot product with `v`. Does not mutate. */
  dot(v: Vector3): number {
    return this.x * v.x + this.y * v.y + this.z * v.z;
  }

  /**
   * Right-handed cross product, mutating this vector to `this × v` (this
   * vector is the left operand). Reading the result requires the temporaries
   * below because two components are overwritten before the third is read.
   *
   * Aliasing-safe: `v` may be `this`. **Both** operands are read into scalars
   * first, not just the receiver — reading `v` live while writing `this` is
   * the whole bug when the two are the same object, and `a.cross(a)` must be
   * the zero vector.
   */
  cross(v: Vector3): this {
    const { x, y, z } = this;
    const { x: vx, y: vy, z: vz } = v;
    this.x = y * vz - z * vy;
    this.y = z * vx - x * vz;
    this.z = x * vy - y * vx;
    this.onChanged?.();
    return this;
  }

  /** Squared length. Preferred over {@link Vector3.length} for comparisons. */
  lengthSq(): number {
    return this.x * this.x + this.y * this.y + this.z * this.z;
  }

  /** Euclidean length. */
  length(): number {
    return Math.sqrt(this.x * this.x + this.y * this.y + this.z * this.z);
  }

  /**
   * Scales this vector to unit length.
   *
   * Zero-length behaviour (defined here): normalizing a zero-length vector
   * leaves it at `(0, 0, 0)` rather than producing `NaN` or throwing — there is
   * no meaningful direction to pick, and poisoning a hot path with `NaN` is
   * worse than a no-op. The change hook still fires.
   *
   * Range behaviour — the guard below tests the **squared** length, so three
   * ranges leave this vector non-unit and none of them reports an error
   * (measured from a consumer seat, dogfood cycle 10):
   *
   * - **Underflow.** A vector whose squared length rounds to `0` — every
   *   component below about `1.57e-162` — takes the zero-length branch and is
   *   left unchanged, non-unit. Just above that bound the square is denormal
   *   and has lost most of its mantissa, so the result can be as far off as
   *   `0.707` in length.
   * - **Overflow.** A component at or above `1.3407807929942597e+154` squares
   *   to `Infinity`, so `1 / Math.sqrt(lengthSquared)` is `0` and every
   *   component is written as `0`: a large finite vector normalizes to the
   *   **zero vector**.
   * - **Non-finite input.** An infinite component gives `NaN` in that slot and
   *   `0` in the others. A `NaN` component leaves the vector untouched,
   *   because `NaN > 0` is false. The zero-length promise above covers a zero
   *   input, not a non-finite one — `normalize()` does produce `NaN` here.
   *
   * Nothing clamps and nothing throws (§85, §61): a hot path that can see such
   * magnitudes scales into range before normalizing.
   */
  normalize(): this {
    const lengthSquared = this.x * this.x + this.y * this.y + this.z * this.z;
    if (lengthSquared > 0) {
      const inverseLength = 1 / Math.sqrt(lengthSquared);
      this.x *= inverseLength;
      this.y *= inverseLength;
      this.z *= inverseLength;
    }
    this.onChanged?.();
    return this;
  }

  /**
   * Moves this vector toward `target` by the factor `t`, mutating this vector.
   * `t = 0` leaves it unchanged, `t = 1` makes it equal to `target`. Values
   * outside `[0, 1]` extrapolate; no clamping is applied.
   */
  lerp(target: Vector3, t: number): this {
    this.x += (target.x - this.x) * t;
    this.y += (target.y - this.y) * t;
    this.z += (target.z - this.z) * t;
    this.onChanged?.();
    return this;
  }

  /**
   * Component-wise approximate equality: true when every component differs by
   * at most `epsilon` (absolute tolerance).
   */
  equalsApprox(v: Vector3, epsilon: number = DEFAULT_EPSILON): boolean {
    return (
      Math.abs(this.x - v.x) <= epsilon &&
      Math.abs(this.y - v.y) <= epsilon &&
      Math.abs(this.z - v.z) <= epsilon
    );
  }

  /** Euclidean distance to `v`; `sqrt` of the squared sum, never `Math.hypot`, so results are bit-stable per runtime. Does not mutate. */
  distanceTo(v: Vector3): number {
    return Math.sqrt(this.distanceToSq(v));
  }

  /** Squared distance to `v`; preferred over {@link Vector3.distanceTo} for comparisons. Does not mutate. */
  distanceToSq(v: Vector3): number {
    const dx = this.x - v.x;
    const dy = this.y - v.y;
    const dz = this.z - v.z;
    return dx * dx + dy * dy + dz * dz;
  }

  /** Negates every component in place (reverses direction without allocating). */
  negate(): this {
    this.x = -this.x;
    this.y = -this.y;
    this.z = -this.z;
    this.onChanged?.();
    return this;
  }

  /** Multiplies by `v` component-wise (Hadamard product), e.g. for non-uniform scale. Alias-safe: `a.multiply(a)` squares. */
  multiply(v: Vector3): this {
    this.x *= v.x;
    this.y *= v.y;
    this.z *= v.z;
    this.onChanged?.();
    return this;
  }

  /** Replaces each component with the smaller of it and the matching component of `v` (AABB min accumulation). */
  min(v: Vector3): this {
    this.x = Math.min(this.x, v.x);
    this.y = Math.min(this.y, v.y);
    this.z = Math.min(this.z, v.z);
    this.onChanged?.();
    return this;
  }

  /** Replaces each component with the larger of it and the matching component of `v` (AABB max accumulation). */
  max(v: Vector3): this {
    this.x = Math.max(this.x, v.x);
    this.y = Math.max(this.y, v.y);
    this.z = Math.max(this.z, v.z);
    this.onChanged?.();
    return this;
  }

  /** Adds `v * s` in place (`this += v * s`) — the fused step integrators need, with no temporary vector. */
  addScaled(v: Vector3, s: number): this {
    this.x += v.x * s;
    this.y += v.y * s;
    this.z += v.z * s;
    this.onChanged?.();
    return this;
  }

  /**
   * Transforms this vector as a **point** by the affine matrix `m`: columns
   * 0-2 plus translation `e[12..14]`. Affine `m` only — the homogeneous row
   * is ignored (use {@link Vector3.applyProjection} for projections).
   * Operands are read into scalars first, so it is alias-safe.
   */
  applyMatrix4(m: Matrix4): this {
    const e = m.elements;
    const x = this.x;
    const y = this.y;
    const z = this.z;
    this.x = e[0] * x + e[4] * y + e[8] * z + e[12];
    this.y = e[1] * x + e[5] * y + e[9] * z + e[13];
    this.z = e[2] * x + e[6] * y + e[10] * z + e[14];
    this.onChanged?.();
    return this;
  }

  /**
   * Transforms this vector as a **direction** by the upper-left 3x3 of `m`
   * (translation ignored). The result is **not renormalized**: callers such
   * as ray picking need the scaled length to stay meaningful under scale.
   */
  transformDirection(m: Matrix4): this {
    const e = m.elements;
    const x = this.x;
    const y = this.y;
    const z = this.z;
    this.x = e[0] * x + e[4] * y + e[8] * z;
    this.y = e[1] * x + e[5] * y + e[9] * z;
    this.z = e[2] * x + e[6] * y + e[10] * z;
    this.onChanged?.();
    return this;
  }

  /**
   * Transforms this vector as a point by the full homogeneous matrix `m` and
   * divides by `w`. When `w === 0` the result is `(0, 0, 0)` rather than
   * `Infinity`/`NaN`, mirroring the unproject policy in `pick.ts` and
   * `Matrix4.invert`'s refusal of singular input.
   */
  applyProjection(m: Matrix4): this {
    const e = m.elements;
    const x = this.x;
    const y = this.y;
    const z = this.z;
    const w = e[3] * x + e[7] * y + e[11] * z + e[15];
    if (w === 0) {
      this.x = 0;
      this.y = 0;
      this.z = 0;
    } else {
      const inverseW = 1 / w;
      this.x = (e[0] * x + e[4] * y + e[8] * z + e[12]) * inverseW;
      this.y = (e[1] * x + e[5] * y + e[9] * z + e[13]) * inverseW;
      this.z = (e[2] * x + e[6] * y + e[10] * z + e[14]) * inverseW;
    }
    this.onChanged?.();
    return this;
  }

  /** Sets every component to the same value. */
  setScalar(value: number): this {
    return this.set(value, value, value);
  }

  /** Sets the x component. */
  setX(value: number): this {
    this.x = value;
    this.onChanged?.();
    return this;
  }

  /** Sets the y component. */
  setY(value: number): this {
    this.y = value;
    this.onChanged?.();
    return this;
  }

  /** Sets the z component. */
  setZ(value: number): this {
    this.z = value;
    this.onChanged?.();
    return this;
  }

  /** Applies the scalar sum to each component. */
  addScalar(value: number): this {
    return this.set(this.x + value, this.y + value, this.z + value);
  }

  /** Sets this vector to the component-wise sum of the two operands. */
  addVectors(a: Vector3, b: Vector3): this {
    return this.set(a.x + b.x, a.y + b.y, a.z + b.z);
  }

  /** Applies the scalar difference to each component. */
  subScalar(value: number): this {
    return this.set(this.x - value, this.y - value, this.z - value);
  }

  /** Sets this vector to the component-wise difference of the two operands. */
  subVectors(a: Vector3, b: Vector3): this {
    return this.set(a.x - b.x, a.y - b.y, a.z - b.z);
  }

  /** Divides by the corresponding components of the other vector. */
  divide(v: Vector3): this {
    return this.set(this.x / v.x, this.y / v.y, this.z / v.z);
  }

  /** Writes the component-wise product of the two vectors. */
  multiplyVectors(a: Vector3, b: Vector3): this {
    return this.set(a.x * b.x, a.y * b.y, a.z * b.z);
  }

  /** Clamps each component between its corresponding lower and upper bounds. */
  clamp(min: Vector3, max: Vector3): this {
    return this.set(
      Math.max(min.x, Math.min(max.x, this.x)),
      Math.max(min.y, Math.min(max.y, this.y)),
      Math.max(min.z, Math.min(max.z, this.z)),
    );
  }

  /** Clamps all components to a common interval. */
  clampScalar(min: number, max: number): this {
    return this.set(
      Math.max(min, Math.min(max, this.x)),
      Math.max(min, Math.min(max, this.y)),
      Math.max(min, Math.min(max, this.z)),
    );
  }

  /** Rounds each component down. */
  floor(): this {
    return this.set(Math.floor(this.x), Math.floor(this.y), Math.floor(this.z));
  }

  /** Rounds each component up. */
  ceil(): this {
    return this.set(Math.ceil(this.x), Math.ceil(this.y), Math.ceil(this.z));
  }

  /** Rounds each component to its nearest integer. */
  round(): this {
    return this.set(Math.round(this.x), Math.round(this.y), Math.round(this.z));
  }

  /** Truncates each component toward zero. */
  roundToZero(): this {
    return this.set(Math.trunc(this.x), Math.trunc(this.y), Math.trunc(this.z));
  }

  /** Returns the sum of absolute component magnitudes. */
  manhattanLength(): number {
    return Math.abs(this.x) + Math.abs(this.y) + Math.abs(this.z);
  }

  /** Returns the sum of absolute component differences. */
  manhattanDistanceTo(v: Vector3): number {
    return (
      Math.abs(this.x - v.x) + Math.abs(this.y - v.y) + Math.abs(this.z - v.z)
    );
  }

  /** Returns the unsigned angle in radians, or π/2 if either vector is zero. */
  angleTo(v: Vector3): number {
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
      this.z * inverseLength * length,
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
    );
  }

  /** Writes the linear interpolation between two vectors. Both inputs may alias this vector. */
  lerpVectors(a: Vector3, b: Vector3, t: number): this {
    return this.set(
      a.x + (b.x - a.x) * t,
      a.y + (b.y - a.y) * t,
      a.z + (b.z - a.z) * t,
    );
  }

  /** Compares every component using strict numeric equality. */
  equals(v: Vector3): boolean {
    return this.x === v.x && this.y === v.y && this.z === v.z;
  }

  /** Writes the right-handed cross product of the two operands. */
  crossVectors(a: Vector3, b: Vector3): this {
    return this.set(
      a.y * b.z - a.z * b.y,
      a.z * b.x - a.x * b.z,
      a.x * b.y - a.y * b.x,
    );
  }

  /** Projects onto the supplied vector, returning zero for a zero direction. */
  projectOnVector(v: Vector3): this {
    const lengthSq = v.lengthSq();
    if (lengthSq === 0) return this.set(0, 0, 0);
    const factor = this.dot(v) / lengthSq;
    return this.set(v.x * factor, v.y * factor, v.z * factor);
  }

  /** Projects onto the plane through the origin perpendicular to the supplied normal. */
  projectOnPlane(normal: Vector3): this {
    const lengthSq = normal.lengthSq();
    const factor = lengthSq === 0 ? 0 : -this.dot(normal) / lengthSq;
    return this.addScaled(normal, factor);
  }

  /** Reflects across a plane through the origin with the supplied unit normal. */
  reflect(normal: Vector3): this {
    return this.addScaled(normal, -2 * this.dot(normal));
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
      default:
        throw new Error(`index is out of range: ${index}`);
    }
  }

  /** Sets Cartesian coordinates from spherical radius, polar angle and azimuth. */
  setFromSpherical(s: { radius: number; phi: number; theta: number }): this {
    return this.setFromSphericalCoords(s.radius, s.phi, s.theta);
  }

  /** Converts angles in radians measured from +Y (polar) and +Z toward +X (azimuth). */
  setFromSphericalCoords(radius: number, phi: number, theta: number): this {
    const horizontalRadius = Math.sin(phi) * radius;
    return this.set(
      horizontalRadius * Math.sin(theta),
      radius * Math.cos(phi),
      horizontalRadius * Math.cos(theta),
    );
  }

  /** Sets Cartesian coordinates from cylindrical radius, azimuth and height. */
  setFromCylindrical(c: { radius: number; theta: number; y: number }): this {
    return this.setFromCylindricalCoords(c.radius, c.theta, c.y);
  }

  /** Converts a horizontal radius, azimuth in radians from +Z toward +X, and height. */
  setFromCylindricalCoords(radius: number, theta: number, y: number): this {
    return this.set(radius * Math.sin(theta), y, radius * Math.cos(theta));
  }
  /** Reads consecutive components from an array or typed array. */
  fromArray(array: ArrayLike<number>, offset = 0): this {
    return this.set(array[offset], array[offset + 1], array[offset + 2]);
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
    return array;
  }

  /** Reads already-decoded components from one buffer attribute element. */
  fromBufferAttribute(
    attribute: {
      getX(index: number): number;
      getY(index: number): number;
      getZ(index: number): number;
    },
    index: number,
  ): this {
    return this.set(
      attribute.getX(index),
      attribute.getY(index),
      attribute.getZ(index),
    );
  }

  /** Iterates over components in index order. */
  *[Symbol.iterator](): IterableIterator<number> {
    yield this.x;
    yield this.y;
    yield this.z;
  }

  /** Copies the translation column from a homogeneous transform. */
  setFromMatrixPosition(m: Matrix4): this {
    return this.fromArray(m.elements, 12);
  }

  /** Applies a column-major linear 3D transform. */
  applyMatrix3(m: Matrix3): this {
    const { x, y, z } = this;
    const e = m.elements;
    return this.set(
      e[0] * x + e[3] * y + e[6] * z,
      e[1] * x + e[4] * y + e[7] * z,
      e[2] * x + e[5] * y + e[8] * z,
    );
  }

  /** Applies a normal matrix and normalizes the transformed normal. */
  applyNormalMatrix(m: Matrix3): this {
    const { x, y, z } = this;
    const e = m.elements;
    const nx = e[0] * x + e[3] * y + e[6] * z;
    const ny = e[1] * x + e[4] * y + e[7] * z;
    const nz = e[2] * x + e[5] * y + e[8] * z;
    const inverseLength = 1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1);
    return this.set(nx * inverseLength, ny * inverseLength, nz * inverseLength);
  }

  /** Rotates this vector in place with a unit quaternion. */
  applyQuaternion(q: Quaternion): this {
    q.rotateVector3(this, this);
    return this;
  }

  /** Reads the lengths of the three basis columns, ignoring translation and handedness. */
  setFromMatrixScale(m: Matrix4): this {
    const e = m.elements;
    return this.set(
      Math.sqrt(e[0] * e[0] + e[1] * e[1] + e[2] * e[2]),
      Math.sqrt(e[4] * e[4] + e[5] * e[5] + e[6] * e[6]),
      Math.sqrt(e[8] * e[8] + e[9] * e[9] + e[10] * e[10]),
    );
  }

  /** Reads the first three components of a column of a 4×4 matrix. */
  setFromMatrixColumn(m: Matrix4, index: number): this {
    return this.fromArray(m.elements, 4 * index);
  }

  /** Reads one column of a 3×3 matrix. */
  setFromMatrix3Column(m: Matrix3, index: number): this {
    return this.fromArray(m.elements, 3 * index);
  }

  /** Stores Euler angle components in radians, independent of rotation order. */
  setFromEuler(e: { x: number; y: number; z: number }): this {
    return this.set(e.x, e.y, e.z);
  }

  /** Copies RGB channel values into XYZ components without converting color spaces. */
  setFromColor(c: { r: number; g: number; b: number }): this {
    return this.set(c.r, c.g, c.b);
  }
}
