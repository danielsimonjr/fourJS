import { noteConstruction } from "./alloc-counter.js";
import type { Matrix4 } from "./matrix4.js";
import { lookBack, lookRight, lookUp, type Vector3 } from "./vector3.js";

/** Intrinsic order of the three rotation axes. */
export type EulerOrder = "XYZ" | "YXZ" | "ZXY" | "ZYX" | "YZX" | "XZY";

/** Numeric storage writable by index, including ordinary and typed arrays. */
export type QuaternionArray = { [index: number]: number };

/**
 * Above this dot product the two ends of a {@link Quaternion.slerp} are treated
 * as nearly parallel and normalized linear interpolation (nlerp) is used
 * instead of the trigonometric form.
 *
 * Rationale: the spherical form divides by `sin(theta)`, which goes to zero as
 * the inputs converge, so the quotient loses precision and finally becomes
 * `0 / 0`. At `dot = 0.9995` the half-angle between the quaternions is about
 * 1.8 degrees (a 3.6 degree rotation difference); across an arc that small the
 * nlerp path deviates from the true constant-speed arc by well under 1e-4
 * radians, which is far below any tolerance the engine cares about, while
 * remaining numerically stable all the way to `dot = 1`.
 */
const SLERP_LINEAR_THRESHOLD = 0.9995;

/**
 * Default tolerance for {@link Quaternion.equalsApprox}. See `vector2.ts` for the
 * rationale; every type in the family uses the same value.
 */
const DEFAULT_EPSILON = 1e-6;

/**
 * Writes the rotation described by an **orthonormal, right-handed** basis into
 * `out` and returns it, using Shepperd's method: pick the branch whose divisor
 * is largest so the square root never operates on a value near zero.
 *
 * The nine scalars are the basis **columns** in `Matrix4`'s naming
 * (`m<row><column>`), i.e. column 1 is `(m11, m21, m31)` — the image of local
 * +X — column 2 the image of +Y, and column 3 the image of +Z.
 *
 * Module-internal and deliberately not re-exported from the package barrel: it
 * is the one implementation of the matrix→quaternion conversion, shared by
 * `Matrix4.decompose` (which normalizes its columns first) and by
 * {@link Quaternion.setFromLookDirection} (which builds its columns from cross
 * products). Nothing here validates orthonormality — a caller that passes a
 * sheared or scaled basis gets a meaningless rotation, exactly as it did when
 * each caller carried its own copy.
 *
 * `out` is written through a single `set(...)`, so its change hook fires
 * exactly once.
 */
export function setQuaternionFromBasis(
  out: Quaternion,
  m11: number,
  m21: number,
  m31: number,
  m12: number,
  m22: number,
  m32: number,
  m13: number,
  m23: number,
  m33: number,
): Quaternion {
  const trace = m11 + m22 + m33;
  if (trace > 0) {
    const root = Math.sqrt(trace + 1);
    const s = 0.5 / root;
    out.x = (m32 - m23) * s;
    out.y = (m13 - m31) * s;
    out.z = (m21 - m12) * s;
    out.w = 0.5 * root;
  } else if (m11 > m22 && m11 > m33) {
    const root = Math.sqrt(1 + m11 - m22 - m33);
    const s = 0.5 / root;
    out.x = 0.5 * root;
    out.y = (m12 + m21) * s;
    out.z = (m13 + m31) * s;
    out.w = (m32 - m23) * s;
  } else if (m22 > m33) {
    const root = Math.sqrt(1 + m22 - m11 - m33);
    const s = 0.5 / root;
    out.x = (m12 + m21) * s;
    out.y = 0.5 * root;
    out.z = (m23 + m32) * s;
    out.w = (m13 - m31) * s;
  } else {
    const root = Math.sqrt(1 + m33 - m11 - m22);
    const s = 0.5 / root;
    out.x = (m13 + m31) * s;
    out.y = (m23 + m32) * s;
    out.z = 0.5 * root;
    out.w = (m21 - m12) * s;
  }
  if (out.onChanged !== undefined) out.onChanged();
  return out;
}

/**
 * Mutable unit quaternion `(x, y, z, w)` representing a 3D rotation (§7b). The
 * world is right-handed with +Y up (§7a) and **every angle is radians**;
 * quaternions compose with the Hamilton product, so `a.multiply(b)` yields the
 * rotation that applies `b` first and `a` second.
 *
 * The identity rotation is `(0, 0, 0, 1)` — hence `w` defaults to 1 while the
 * vector part defaults to 0.
 *
 * Allocation policy (§7b, plan D7): mutating methods mutate in place and return
 * `this`; only {@link Quaternion.clone} constructs a quaternion. {@link Quaternion.rotateVector3}
 * produces a result that is *not* `this`, so it takes a required `out`
 * parameter and returns it — nothing on that path allocates either.
 *
 * Change notification (plan D3): every mutator invokes {@link Quaternion.onChanged}
 * exactly once, after the last component is written. Direct field writes
 * (`q.x = 1`) bypass the hook by design.
 *
 * Methods assume unit quaternions where the mathematics requires it
 * ({@link Quaternion.conjugate} as inverse, {@link Quaternion.rotateVector3},
 * {@link Quaternion.slerp}); nothing normalizes defensively on those hot paths.
 */
export class Quaternion {
  x: number;
  y: number;
  z: number;
  w: number;

  /**
   * Optional change hook invoked at the end of every mutator. Engine-internal:
   * owners install it, user code normally leaves it unset. It is intentionally
   * *not* copied by {@link Quaternion.copy} or {@link Quaternion.clone}.
   */
  onChanged?: () => void;

  constructor(x = 0, y = 0, z = 0, w = 1) {
    this.x = x;
    this.y = y;
    this.z = z;
    this.w = w;
    noteConstruction();
  }

  /** Identifies a quaternion through the Three.js runtime type marker. */
  get isQuaternion(): true {
    return true;
  }

  /** Loads four consecutive components starting at the given offset. */
  fromArray(source: ArrayLike<number>, offset = 0): this {
    return this.set(
      source[offset],
      source[offset + 1],
      source[offset + 2],
      source[offset + 3],
    );
  }

  /** Writes components in xyzw order into new or caller-owned storage. */
  toArray(): number[];
  toArray<T extends QuaternionArray>(target: T, offset?: number): T;
  toArray(target: QuaternionArray = [], offset = 0): QuaternionArray {
    target[offset] = this.x;
    target[offset + 1] = this.y;
    target[offset + 2] = this.z;
    target[offset + 3] = this.w;
    return target;
  }

  /** Loads the four components at a vertex attribute index. */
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

  /** Serializes this rotation as an [x, y, z, w] JSON array. */
  toJSON(): number[] {
    return this.toArray();
  }

  /** Iterates over components in xyzw order. */
  *[Symbol.iterator](): IterableIterator<number> {
    yield this.x;
    yield this.y;
    yield this.z;
    yield this.w;
  }

  /** Writes a Hamilton product into packed quaternion storage, including overlapping ranges. */
  static multiplyQuaternionsFlat<T extends QuaternionArray>(
    target: T,
    offset: number,
    first: ArrayLike<number>,
    firstOffset: number,
    second: ArrayLike<number>,
    secondOffset: number,
  ): T {
    const ax = first[firstOffset],
      ay = first[firstOffset + 1],
      az = first[firstOffset + 2],
      aw = first[firstOffset + 3];
    const bx = second[secondOffset],
      by = second[secondOffset + 1],
      bz = second[secondOffset + 2],
      bw = second[secondOffset + 3];
    target[offset] = aw * bx + ax * bw + ay * bz - az * by;
    target[offset + 1] = aw * by - ax * bz + ay * bw + az * bx;
    target[offset + 2] = aw * bz + ax * by - ay * bx + az * bw;
    target[offset + 3] = aw * bw - ax * bx - ay * by - az * bz;
    return target;
  }

  /** Interpolates two packed unit rotations into a possibly overlapping output range. */
  static slerpFlat(
    target: QuaternionArray,
    offset: number,
    first: ArrayLike<number>,
    firstOffset: number,
    second: ArrayLike<number>,
    secondOffset: number,
    t: number,
  ): void {
    const ax = first[firstOffset],
      ay = first[firstOffset + 1],
      az = first[firstOffset + 2],
      aw = first[firstOffset + 3];
    const bx = second[secondOffset],
      by = second[secondOffset + 1],
      bz = second[secondOffset + 2],
      bw = second[secondOffset + 3];
    let x = ax,
      y = ay,
      z = az,
      w = aw;
    if (ax !== bx || ay !== by || az !== bz || aw !== bw) {
      const dot = ax * bx + ay * by + az * bz + aw * bw;
      const cosine = Math.abs(dot);
      let startWeight = 1 - t,
        endWeight = t;
      if (cosine < SLERP_LINEAR_THRESHOLD) {
        const angle = Math.acos(cosine);
        const sine = Math.sin(angle);
        startWeight = Math.sin(startWeight * angle) / sine;
        endWeight = Math.sin(endWeight * angle) / sine;
      }
      if (dot < 0) endWeight = -endWeight;
      x = startWeight * ax + endWeight * bx;
      y = startWeight * ay + endWeight * by;
      z = startWeight * az + endWeight * bz;
      w = startWeight * aw + endWeight * bw;
      if (cosine >= SLERP_LINEAR_THRESHOLD) {
        const inverseLength = 1 / Math.sqrt(x * x + y * y + z * z + w * w);
        x *= inverseLength;
        y *= inverseLength;
        z *= inverseLength;
        w *= inverseLength;
      }
    }
    target[offset] = x;
    target[offset + 1] = y;
    target[offset + 2] = z;
    target[offset + 3] = w;
  }

  /** Sets all four components. */
  set(x: number, y: number, z: number, w: number): this {
    this.x = x;
    this.y = y;
    this.z = z;
    this.w = w;
    if (this.onChanged !== undefined) this.onChanged();
    return this;
  }

  /** Copies the components of `q` into this quaternion. The change hook is not copied. */
  copy(q: Quaternion): this {
    this.x = q.x;
    this.y = q.y;
    this.z = q.z;
    this.w = q.w;
    if (this.onChanged !== undefined) this.onChanged();
    return this;
  }

  /**
   * Uses the same constructor with the original components. The source
   * change hook is not copied. This is the only method constructing a quaternion (§7b).
   */
  clone(): this {
    const Rotation = this.constructor as new (
      ...args: ConstructorParameters<typeof Quaternion>
    ) => this;
    return new Rotation(this.x, this.y, this.z, this.w);
  }

  /** Resets this quaternion to the identity rotation `(0, 0, 0, 1)`. */
  identity(): this {
    this.x = 0;
    this.y = 0;
    this.z = 0;
    this.w = 1;
    if (this.onChanged !== undefined) this.onChanged();
    return this;
  }

  /**
   * Sets this quaternion to the rotation of `angleRadians` about `axis`,
   * counter-clockwise when looking down the axis toward the origin
   * (right-handed, §7a). Angles are radians (§7a) — there is no degree overload.
   *
   * `axis` need not be unit length: it is normalized from plain scalars, with
   * no temporary vector. A zero-length axis has no direction to rotate about,
   * so it produces the identity rotation rather than `NaN` (defined here; the
   * same "no-op beats poisoning the frame" reasoning as `Vector3.normalize`).
   * The change hook fires in either case.
   */
  setFromAxisAngle(axis: Vector3, angleRadians: number): this {
    const lengthSquared = axis.x * axis.x + axis.y * axis.y + axis.z * axis.z;
    if (lengthSquared > 0) {
      const inverseLength = 1 / Math.sqrt(lengthSquared);
      const halfAngle = angleRadians * 0.5;
      const sinHalf = Math.sin(halfAngle);
      this.x = axis.x * inverseLength * sinHalf;
      this.y = axis.y * inverseLength * sinHalf;
      this.z = axis.z * inverseLength * sinHalf;
      this.w = Math.cos(halfAngle);
    } else {
      this.x = 0;
      this.y = 0;
      this.z = 0;
      this.w = 1;
    }
    this.onChanged?.();
    return this;
  }

  /** Converts intrinsic Euler angles in radians using the supplied axis order.
   * Pass `update = false` when synchronizing coupled Euler and quaternion properties.
   */
  setFromEuler(
    euler: {
      x: number;
      y: number;
      z: number;
      order: EulerOrder;
    },
    update = true,
  ): this {
    const { x, y, z, order } = euler;
    const sx = Math.sin(x / 2),
      cx = Math.cos(x / 2);
    const sy = Math.sin(y / 2),
      cy = Math.cos(y / 2);
    const sz = Math.sin(z / 2),
      cz = Math.cos(z / 2);
    // In the Hamilton product, Y×Z = X, Z×X = Y, X×Y = Z. Reversing
    // the order of a pair reverses the sign of its contribution.
    const xIndex = order.indexOf("X");
    const yIndex = order.indexOf("Y");
    const zIndex = order.indexOf("Z");
    const yz = yIndex < zIndex ? 1 : -1;
    const zx = zIndex < xIndex ? 1 : -1;
    const xy = xIndex < yIndex ? 1 : -1;
    this.x = sx * cy * cz + yz * cx * sy * sz;
    this.y = cx * sy * cz + zx * sx * cy * sz;
    this.z = cx * cy * sz + xy * sx * sy * cz;
    this.w = cx * cy * cz + yz * zx * xy * sx * sy * sz;
    if (update) this.onChanged?.();
    return this;
  }

  /** Reads a pure rotation from the upper-left 3×3 basis of a column-major matrix. */
  setFromRotationMatrix(matrix: Matrix4): this {
    const e = matrix.elements;
    setQuaternionFromBasis(
      this,
      e[0],
      e[1],
      e[2],
      e[4],
      e[5],
      e[6],
      e[8],
      e[9],
      e[10],
    );
    return this;
  }

  /** Builds the shortest rotation carrying one normalized direction to another. */
  setFromUnitVectors(from: Vector3, to: Vector3): this {
    const scalar = 1 + from.dot(to);
    if (scalar < 1e-8) {
      // Opposite directions admit many half-turns. Choose a stable perpendicular axis.
      if (Math.abs(from.x) > Math.abs(from.z)) {
        const radius = Math.hypot(from.x, from.y);
        return this.set(-from.y / radius, from.x / radius, 0, 0);
      }
      const radius = Math.hypot(from.z, from.y);
      return this.set(0, -from.z / radius, from.y / radius, 0);
    }
    const x = from.y * to.z - from.z * to.y;
    const y = from.z * to.x - from.x * to.z;
    const z = from.x * to.y - from.y * to.x;
    const inverseLength = 1 / Math.hypot(x, y, z, scalar);
    return this.set(
      x * inverseLength,
      y * inverseLength,
      z * inverseLength,
      scalar * inverseLength,
    );
  }

  /** Returns the shortest angular separation in radians between unit rotations. */
  angleTo(q: Quaternion): number {
    return 2 * Math.acos(Math.min(1, Math.abs(this.dot(q))));
  }

  /** Rotates toward a unit quaternion by at most `step` radians. */
  rotateTowards(q: Quaternion, step: number): this {
    const angle = this.angleTo(q);
    if (angle === 0) return this;
    return this.slerp(q, Math.min(1, step / angle));
  }

  /** Returns the squared four-dimensional Euclidean length. */
  lengthSq(): number {
    return this.dot(this);
  }

  /** Returns the four-dimensional Euclidean length. */
  length(): number {
    return Math.sqrt(this.lengthSq());
  }

  /** Compares all four components exactly, including their signs. */
  equals(q: Quaternion): boolean {
    return this.x === q.x && this.y === q.y && this.z === q.z && this.w === q.w;
  }

  /**
   * Sets this quaternion to the rotation that aims the **−Z axis** along
   * `direction` while keeping the +Y axis as close to `up` as the aim allows
   * (§7a: right-handed, +Y up; §7b: radians and mutable math types).
   *
   * −Z is the engine's one "forward" for every node, not a camera special case:
   * `Matrix4.setPerspective` projects down −Z (plan D8), `Camera.viewMatrix` is
   * the inverse of a world matrix built on that basis, and a directional or
   * spot light shines along its node's −Z (§68). One convention means a rig
   * aims a camera and a light with the same call.
   *
   * Neither argument need be unit length and `up` need not be perpendicular to
   * `direction`: the basis is built as
   *
   * ```text
   * zAxis = normalize(−direction)      // local +Z, opposite the aim
   * xAxis = normalize(up × zAxis)      // local +X
   * yAxis = zAxis × xAxis              // local +Y, already unit
   * ```
   *
   * and converted with Shepperd's method, so the result is a unit quaternion
   * built from an exactly orthonormal basis. Allocates nothing — the basis
   * uses reusable vectors — and writes through a single `set(...)`, so the
   * change hook fires exactly once.
   *
   * ## Degenerate input leaves this quaternion **unchanged**
   *
   * A zero-length `direction`, a zero-length `up`, an `up` parallel to
   * `direction`, or a non-finite component of either leaves every component
   * alone and does **not** fire the change hook: there is no rotation those
   * inputs describe, and the two rejected alternatives are both worse.
   * Resetting to the identity substitutes a different, plausible-looking
   * orientation for the failure (the reasoning `Matrix4.invert` already gives
   * for refusing a singular matrix); picking a fallback `up` silently rewrites
   * the aim the caller asked for. Leaving the previous aim in place is the only
   * outcome that neither invents nor destroys information.
   *
   * The math package validates nothing (see `Matrix4.setPerspective`), so this
   * method reports nothing either. `Node.lookAt` in `@fourjs/scene` is the policy
   * layer: it makes the same two tests on its own inputs and throws, so a scene
   * node never reaches the silent branch.
   */
  setFromLookDirection(direction: Vector3, up: Vector3): this {
    lookBack.set(-direction.x, -direction.y, -direction.z);
    const backLengthSquared = lookBack.lengthSq();
    if (!(backLengthSquared > 0)) return this;
    lookBack.scale(1 / Math.sqrt(backLengthSquared));
    lookRight.crossVectors(up, lookBack);
    const rightLengthSquared = lookRight.lengthSq();
    if (!(rightLengthSquared > 0)) return this;
    lookRight.scale(1 / Math.sqrt(rightLengthSquared));
    lookUp.crossVectors(lookBack, lookRight);
    setQuaternionFromBasis(
      this,
      lookRight.x,
      lookRight.y,
      lookRight.z,
      lookUp.x,
      lookUp.y,
      lookUp.z,
      lookBack.x,
      lookBack.y,
      lookBack.z,
    );
    return this;
  }

  /**
   * Hamilton product `this = this * q`: the resulting rotation applies `q`
   * first and this quaternion second. Aliasing-safe — `q` may be `this`.
   */
  multiply(q: Quaternion): this {
    const ax = this.x;
    const ay = this.y;
    const az = this.z;
    const aw = this.w;
    const bx = q.x;
    const by = q.y;
    const bz = q.z;
    const bw = q.w;
    this.x = aw * bx + ax * bw + ay * bz - az * by;
    this.y = aw * by - ax * bz + ay * bw + az * bx;
    this.z = aw * bz + ax * by - ay * bx + az * bw;
    this.w = aw * bw - ax * bx - ay * by - az * bz;
    if (this.onChanged !== undefined) this.onChanged();
    return this;
  }

  /** Composes the rotation on the left, applying this quaternion first. */
  premultiply(q: Quaternion): this {
    return this.multiplyQuaternions(q, this);
  }

  /** Writes the Hamilton product of two quaternions. Either input may be the receiver. */
  multiplyQuaternions(a: Quaternion, b: Quaternion): this {
    const ax = a.x;
    const ay = a.y;
    const az = a.z;
    const aw = a.w;
    const bx = b.x;
    const by = b.y;
    const bz = b.z;
    const bw = b.w;
    this.x = aw * bx + ax * bw + ay * bz - az * by;
    this.y = aw * by - ax * bz + ay * bw + az * bx;
    this.z = aw * bz + ax * by - ay * bx + az * bw;
    this.w = aw * bw - ax * bx - ay * by - az * bz;
    if (this.onChanged !== undefined) this.onChanged();
    return this;
  }

  /**
   * Negates the vector part, giving the conjugate. For a **unit** quaternion
   * this is the inverse rotation; for a non-unit quaternion it is not (the
   * inverse would also divide by the squared length).
   */
  conjugate(): this {
    this.x = -this.x;
    this.y = -this.y;
    this.z = -this.z;
    if (this.onChanged !== undefined) this.onChanged();
    return this;
  }

  /**
   * Scales this quaternion to unit length.
   *
   * Zero-length behaviour (defined here): a zero-length quaternion is not a
   * rotation at all and cannot be scaled into one, so it is reset to the
   * identity rather than producing `NaN`. This differs from `Vector3.normalize`,
   * which leaves the zero vector alone — the zero *vector* is a legitimate
   * value downstream, the zero *quaternion* never is. The change hook fires in
   * either case.
   *
   * Range behaviour — the guard below tests the **squared** length, so three
   * ranges do not produce a unit quaternion and none of them reports an error
   * (measured from a consumer seat, dogfood cycle 10):
   *
   * - **Underflow.** A squared length that rounds to `0` (components below
   *   about `1.57e-162`) is read as zero length, so the quaternion is **reset
   *   to the identity** — a tiny but real rotation is discarded silently.
   * - **Overflow.** A component at or above `1.3407807929942597e+154` squares
   *   to `Infinity`, so the reciprocal is `0` and every component becomes `0`,
   *   including `w`. Unlike the zero-length branch, this leaves the **zero**
   *   quaternion rather than the identity.
   * - **Non-finite input.** A `NaN` component makes `lengthSquared > 0` false,
   *   so the quaternion is reset to the identity; an infinite component gives
   *   `NaN` in that slot and `0` in the others.
   */
  normalize(): this {
    const x = this.x;
    const y = this.y;
    const z = this.z;
    const w = this.w;
    const lengthSquared = x * x + y * y + z * z + w * w;
    if (lengthSquared > 0) {
      const inverseLength = 1 / Math.sqrt(lengthSquared);
      this.x = x * inverseLength;
      this.y = y * inverseLength;
      this.z = z * inverseLength;
      this.w = w * inverseLength;
    } else {
      this.x = 0;
      this.y = 0;
      this.z = 0;
      this.w = 1;
    }
    if (this.onChanged !== undefined) this.onChanged();
    return this;
  }

  /**
   * Spherically interpolates this quaternion toward `target` by `t`, mutating
   * this quaternion. `t = 0` leaves it unchanged, `t = 1` makes it equal to
   * `target` (up to sign — see below). Values outside `[0, 1]` extrapolate
   * along the same arc; no clamping is applied. Both inputs are assumed unit
   * length.
   *
   * Shortest arc (plan D8): `q` and `-q` denote the same rotation, so when the
   * dot product is negative the *target's* components are negated for the
   * interpolation. The result then travels the short way round, and at `t = 1`
   * equals `-target` — the same rotation as `target`, with opposite components.
   *
   * Nearly parallel inputs (dot above `SLERP_LINEAR_THRESHOLD`, 0.9995)
   * fall back to normalized linear interpolation, which avoids dividing by
   * `sin(theta)` as `theta` goes to zero. See that constant for the error
   * bound.
   */
  slerp(target: Quaternion, t: number): this {
    const ax = this.x;
    const ay = this.y;
    const az = this.z;
    const aw = this.w;
    let bx = target.x;
    let by = target.y;
    let bz = target.z;
    let bw = target.w;

    let cosHalfTheta = ax * bx + ay * by + az * bz + aw * bw;
    if (cosHalfTheta < 0) {
      bx = -bx;
      by = -by;
      bz = -bz;
      bw = -bw;
      cosHalfTheta = -cosHalfTheta;
    }

    if (cosHalfTheta > SLERP_LINEAR_THRESHOLD) {
      const scaleFrom = 1 - t;
      const x = ax * scaleFrom + bx * t;
      const y = ay * scaleFrom + by * t;
      const z = az * scaleFrom + bz * t;
      const w = aw * scaleFrom + bw * t;
      const lengthSquared = x * x + y * y + z * z + w * w;
      if (lengthSquared > 0) {
        const inverseLength = 1 / Math.sqrt(lengthSquared);
        this.x = x * inverseLength;
        this.y = y * inverseLength;
        this.z = z * inverseLength;
        this.w = w * inverseLength;
      } else {
        this.x = 0;
        this.y = 0;
        this.z = 0;
        this.w = 1;
      }
    } else {
      const halfTheta = Math.acos(cosHalfTheta);
      const tHalfTheta = t * halfTheta;
      const scaleTo =
        Math.sin(tHalfTheta) / Math.sqrt(1 - cosHalfTheta * cosHalfTheta);
      const scaleFrom = Math.cos(tHalfTheta) - cosHalfTheta * scaleTo;
      this.x = ax * scaleFrom + bx * scaleTo;
      this.y = ay * scaleFrom + by * scaleTo;
      this.z = az * scaleFrom + bz * scaleTo;
      this.w = aw * scaleFrom + bw * scaleTo;
    }
    if (this.onChanged !== undefined) this.onChanged();
    return this;
  }

  /** Interpolates along the shortest arc between two unit quaternions into this receiver. */
  slerpQuaternions(start: Quaternion, target: Quaternion, t: number): this {
    const ax = start.x;
    const ay = start.y;
    const az = start.z;
    const aw = start.w;
    let bx = target.x;
    let by = target.y;
    let bz = target.z;
    let bw = target.w;

    let cosHalfTheta = ax * bx + ay * by + az * bz + aw * bw;
    if (cosHalfTheta < 0) {
      bx = -bx;
      by = -by;
      bz = -bz;
      bw = -bw;
      cosHalfTheta = -cosHalfTheta;
    }

    if (cosHalfTheta > SLERP_LINEAR_THRESHOLD) {
      const scaleFrom = 1 - t;
      const x = ax * scaleFrom + bx * t;
      const y = ay * scaleFrom + by * t;
      const z = az * scaleFrom + bz * t;
      const w = aw * scaleFrom + bw * t;
      const lengthSquared = x * x + y * y + z * z + w * w;
      if (lengthSquared > 0) {
        const inverseLength = 1 / Math.sqrt(lengthSquared);
        this.x = x * inverseLength;
        this.y = y * inverseLength;
        this.z = z * inverseLength;
        this.w = w * inverseLength;
      } else {
        this.x = 0;
        this.y = 0;
        this.z = 0;
        this.w = 1;
      }
    } else {
      const halfTheta = Math.acos(cosHalfTheta);
      const tHalfTheta = t * halfTheta;
      const scaleTo =
        Math.sin(tHalfTheta) / Math.sqrt(1 - cosHalfTheta * cosHalfTheta);
      const scaleFrom = Math.cos(tHalfTheta) - cosHalfTheta * scaleTo;
      this.x = ax * scaleFrom + bx * scaleTo;
      this.y = ay * scaleFrom + by * scaleTo;
      this.z = az * scaleFrom + bz * scaleTo;
      this.w = aw * scaleFrom + bw * scaleTo;
    }
    if (this.onChanged !== undefined) this.onChanged();
    return this;
  }

  /**
   * Rotates `v` by this (unit) quaternion and writes the result into `out`,
   * which is **required** (plan D7: the result is not `this`, so the caller
   * owns the storage — nothing here allocates). Returns `out`.
   *
   * Aliasing-safe: `v` and `out` may be the same vector; `v` is read into
   * scalars before `out` is written. This quaternion is not modified and its
   * change hook does not fire; `out` is written through `Vector3.set`, so
   * `out`'s hook fires exactly once.
   *
   * Uses `v' = v + 2 * w * (u x v) + 2 * (u x (u x v))` with `u = (x, y, z)`,
   * the standard expansion of `q * v * q⁻¹` for unit `q`.
   */
  rotateVector3(v: Vector3, out: Vector3): Vector3 {
    const qx = this.x;
    const qy = this.y;
    const qz = this.z;
    const qw = this.w;
    const vx = v.x;
    const vy = v.y;
    const vz = v.z;

    // t = 2 * (u x v)
    const tx = 2 * (qy * vz - qz * vy);
    const ty = 2 * (qz * vx - qx * vz);
    const tz = 2 * (qx * vy - qy * vx);

    out.x = vx + qw * tx + (qy * tz - qz * ty);
    out.y = vy + qw * ty + (qz * tx - qx * tz);
    out.z = vz + qw * tz + (qx * ty - qy * tx);
    if (out.onChanged !== undefined) out.onChanged();
    return out;
  }

  /** Four-component dot product with `q`. Does not mutate; `|dot| = 1` for equal rotations of unit quaternions. */
  dot(q: Quaternion): number {
    return this.x * q.x + this.y * q.y + this.z * q.z + this.w * q.w;
  }

  /**
   * Inverts this quaternion: the conjugate divided by `lengthSq`, so it is
   * correct for non-unit input too (unlike {@link Quaternion.conjugate}).
   * Zero-length input becomes the identity, the same policy as
   * {@link Quaternion.normalize}. Fires the change hook once.
   */
  invert(): this {
    const lengthSquared =
      this.x * this.x + this.y * this.y + this.z * this.z + this.w * this.w;
    if (lengthSquared > 0) {
      const inverseLengthSquared = 1 / lengthSquared;
      this.x = -this.x * inverseLengthSquared;
      this.y = -this.y * inverseLengthSquared;
      this.z = -this.z * inverseLengthSquared;
      this.w *= inverseLengthSquared;
    } else {
      this.x = 0;
      this.y = 0;
      this.z = 0;
      this.w = 1;
    }
    this.onChanged?.();
    return this;
  }

  /**
   * Sign-insensitive approximate equality: true when every component matches
   * `q` within `epsilon`, **or** every component matches `-q`, because `q` and
   * `-q` encode the same rotation.
   */
  equalsApprox(q: Quaternion, epsilon: number = DEFAULT_EPSILON): boolean {
    const direct =
      Math.abs(this.x - q.x) <= epsilon &&
      Math.abs(this.y - q.y) <= epsilon &&
      Math.abs(this.z - q.z) <= epsilon &&
      Math.abs(this.w - q.w) <= epsilon;
    if (direct) {
      return true;
    }
    return (
      Math.abs(this.x + q.x) <= epsilon &&
      Math.abs(this.y + q.y) <= epsilon &&
      Math.abs(this.z + q.z) <= epsilon &&
      Math.abs(this.w + q.w) <= epsilon
    );
  }
}
