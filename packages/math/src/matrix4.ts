import type { Matrix3 } from "./matrix3.js";
import { noteConstruction } from "./alloc-counter.js";
import { Quaternion } from "./quaternion.js";
import {
  axisLengthSquared,
  lookBack,
  lookRight,
  lookUp,
  Vector3,
} from "./vector3.js";

/**
 * Default tolerance for {@link Matrix4.equalsApprox}. See `vector2.ts` for the
 * rationale; every type in the family uses the same value.
 */
const DEFAULT_EPSILON = 1e-6;

/** Three.js coordinate system for WebGL projection matrices. */
export const WebGLCoordinateSystem = 2000;
/** Three.js coordinate system for WebGPU projection matrices. */
export const WebGPUCoordinateSystem = 2001;

function projectionDepthRange(coordinateSystem: number): DepthRange {
  if (coordinateSystem === WebGLCoordinateSystem) return "negative-one-to-one";
  if (coordinateSystem === WebGPUCoordinateSystem) return "zero-to-one";
  throw new RangeError(
    "Unknown projection coordinate system: " + coordinateSystem,
  );
}

const origin = new Vector3();
const unitScale = new Vector3(1, 1, 1);
const eulerRotation = new Quaternion();

/**
 * Clip-space depth convention of a projection matrix (plan D8).
 *
 * - `"negative-one-to-one"` — OpenGL/WebGL 2 clip space, where the near plane
 *   maps to `z = -1` and the far plane to `z = +1`.
 * - `"zero-to-one"` — WebGPU (and Direct3D/Vulkan) clip space, where the near
 *   plane maps to `z = 0` and the far plane to `z = +1`.
 * - `"reversed-zero-to-one"` maps the near plane to 1 and the far plane to 0.
 *   Pass the same convention to queries that consume the projection.
 */
export type DepthRange =
  "negative-one-to-one" | "zero-to-one" | "reversed-zero-to-one";

/**
 * Mutable 4×4 matrix stored **column-major** in a `Float64Array(16)` (§7b) —
 * the transform type of the scene graph (§7) and of camera projections (§47).
 *
 * Element layout — `elements[column * 4 + row]`, the order GPU APIs and
 * `WebGL2RenderingContext.uniformMatrix4fv` expect; for an affine transform the
 * translation therefore lives in `e[12..14]`:
 *
 * ```text
 * | e[0] e[4] e[ 8] e[12] |
 * | e[1] e[5] e[ 9] e[13] |
 * | e[2] e[6] e[10] e[14] |
 * | e[3] e[7] e[11] e[15] |
 * ```
 *
 * `Float64Array` (not `Float32Array`) is deliberate: the scene graph does its
 * arithmetic in double precision and narrows to float only at the backend
 * boundary (§62), so accumulated transform error stays below anything the
 * determinism tiers (§33) care about.
 *
 * Allocation policy (§7b, plan D7): every method mutates in place and returns
 * `this`; {@link Matrix4.clone} allocates a matrix and {@link Matrix4.toArray} can allocate its output. {@link Matrix4.decompose}
 * produces three results that are not `this`, so it takes three **required**
 * out objects and allocates nothing either.
 *
 * Change notification (plan D3): every mutator invokes {@link Matrix4.onChanged}
 * exactly once, after the last element is written. Writing `elements` directly
 * bypasses the hook by design — the same rule as `v.x = 1` on the vector types.
 */
export class Matrix4 {
  /**
   * The sixteen elements in column-major order. The array itself is never
   * replaced, so views taken by a renderer stay valid for the matrix's
   * lifetime; only its contents change.
   */
  readonly elements: Float64Array;

  /**
   * Optional change hook invoked at the end of every mutator that actually
   * writes elements. Engine-internal: owners install it, user code normally
   * leaves it unset. It is intentionally *not* copied by {@link Matrix4.copy}
   * or {@link Matrix4.clone}.
   */
  onChanged?: () => void;

  /** Identifies this matrix to Three.js consumers across module boundaries. */
  get isMatrix4(): true {
    return true;
  }

  /** Constructs an identity matrix, or reads all elements in row-major order. */
  constructor(...rows: [] | Parameters<Matrix4["set"]>) {
    const e = new Float64Array(16);
    e[0] = 1;
    e[5] = 1;
    e[10] = 1;
    e[15] = 1;
    this.elements = e;
    if (rows.length === 16) this.set(...rows);
    noteConstruction();
  }

  /** Embeds the supplied linear transformation in homogeneous coordinates. */
  setFromMatrix3(m: Matrix3): this {
    const e = m.elements;
    return this.set(
      e[0],
      e[3],
      e[6],
      0,
      e[1],
      e[4],
      e[7],
      0,
      e[2],
      e[5],
      e[8],
      0,
      0,
      0,
      0,
      1,
    );
  }

  /** Replaces the translation column and preserves all other elements. */
  setPosition(position: Vector3): this;
  setPosition(x: number, y: number, z: number): this;
  setPosition(x: Vector3 | number, y?: number, z?: number): this {
    if (typeof x !== "number") return this.setPosition(x.x, x.y, x.z);
    const e = this.elements;
    e[12] = x;
    e[13] = y!;
    e[14] = z!;
    this.onChanged?.();
    return this;
  }

  /** Copies only the translation from the supplied matrix. */
  copyPosition(m: Matrix4): this {
    const e = m.elements;
    return this.setPosition(e[12], e[13], e[14]);
  }

  /** Builds a homogeneous translation matrix. */
  makeTranslation(offset: Vector3): this;
  makeTranslation(x: number, y: number, z: number): this;
  makeTranslation(x: number | Vector3, y?: number, z?: number): this {
    if (typeof x !== "number") return this.makeTranslation(x.x, x.y, x.z);
    return this.set(1, 0, 0, x, 0, 1, 0, y!, 0, 0, 1, z!, 0, 0, 0, 1);
  }

  /** Builds a diagonal scale matrix. */
  makeScale(x: number, y: number, z: number): this {
    return this.set(x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1);
  }

  /** Builds a shear matrix from the six axis contributions. */
  makeShear(
    xy: number,
    xz: number,
    yx: number,
    yz: number,
    zx: number,
    zy: number,
  ): this {
    return this.set(1, yx, zx, 0, xy, 1, zy, 0, xz, yz, 1, 0, 0, 0, 0, 1);
  }

  /** Builds a transform whose columns are the three supplied basis vectors. */
  makeBasis(x: Vector3, y: Vector3, z: Vector3): this {
    return this.set(
      x.x,
      y.x,
      z.x,
      0,
      x.y,
      y.y,
      z.y,
      0,
      x.z,
      y.z,
      z.z,
      0,
      0,
      0,
      0,
      1,
    );
  }

  /** Returns the largest length among the first three axis columns. */
  getMaxScaleOnAxis(): number {
    const e = this.elements;
    const x = axisLengthSquared(e, 0);
    const y = axisLengthSquared(e, 4);
    const z = axisLengthSquared(e, 8);
    return Math.sqrt(Math.max(x, y, z));
  }

  /** Builds a right-handed rotation about the X axis in radians. */
  makeRotationX(angle: number): this {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    return this.set(1, 0, 0, 0, 0, c, -s, 0, 0, s, c, 0, 0, 0, 0, 1);
  }

  /** Builds a right-handed rotation about the Y axis in radians. */
  makeRotationY(angle: number): this {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    return this.set(c, 0, s, 0, 0, 1, 0, 0, -s, 0, c, 0, 0, 0, 0, 1);
  }

  /** Builds a right-handed rotation about the Z axis in radians. */
  makeRotationZ(angle: number): this {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    return this.set(c, -s, 0, 0, s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1);
  }

  /** Writes column-major elements into an optional target at the given offset. */
  toArray(): number[];
  toArray<T extends { [index: number]: number }>(target: T, offset?: number): T;
  toArray(
    target: { [index: number]: number } = [],
    offset = 0,
  ): { [index: number]: number } {
    const e = this.elements;
    target[offset] = e[0];
    target[offset + 1] = e[1];
    target[offset + 2] = e[2];
    target[offset + 3] = e[3];
    target[offset + 4] = e[4];
    target[offset + 5] = e[5];
    target[offset + 6] = e[6];
    target[offset + 7] = e[7];
    target[offset + 8] = e[8];
    target[offset + 9] = e[9];
    target[offset + 10] = e[10];
    target[offset + 11] = e[11];
    target[offset + 12] = e[12];
    target[offset + 13] = e[13];
    target[offset + 14] = e[14];
    target[offset + 15] = e[15];
    return target;
  }

  /** Determinant of the upper-left linear 3×3 transformation. */
  determinantAffine(): number {
    const e = this.elements;
    return (
      e[0] * (e[5] * e[10] - e[9] * e[6]) -
      e[4] * (e[1] * e[10] - e[9] * e[2]) +
      e[8] * (e[1] * e[6] - e[5] * e[2])
    );
  }

  /** Writes the basis columns, using the canonical axes for a singular transform. */
  extractBasis(xAxis: Vector3, yAxis: Vector3, zAxis: Vector3): this {
    const e = this.elements;
    if (this.determinantAffine() === 0) {
      xAxis.set(1, 0, 0);
      yAxis.set(0, 1, 0);
      zAxis.set(0, 0, 1);
    } else {
      xAxis.set(e[0], e[1], e[2]);
      yAxis.set(e[4], e[5], e[6]);
      zAxis.set(e[8], e[9], e[10]);
    }
    return this;
  }

  /** Normalizes the linear basis columns, using identity for a singular transform. */
  extractRotation(m: Matrix4): this {
    if (m.determinantAffine() === 0) return this.identity();
    const e = m.elements;
    const x = 1 / Math.sqrt(axisLengthSquared(e, 0));
    const y = 1 / Math.sqrt(axisLengthSquared(e, 4));
    const z = 1 / Math.sqrt(axisLengthSquared(e, 8));
    return this.set(
      e[0] * x,
      e[4] * y,
      e[8] * z,
      0,
      e[1] * x,
      e[5] * y,
      e[9] * z,
      0,
      e[2] * x,
      e[6] * y,
      e[10] * z,
      0,
      0,
      0,
      0,
      1,
    );
  }

  /** Right-multiplies by a scale, preserving the translation column. */
  scale(factors: Vector3): this {
    const e = this.elements;
    for (let i = 0; i < 4; i++) {
      e[i] *= factors.x;
      e[4 + i] *= factors.y;
      e[8 + i] *= factors.z;
    }
    this.onChanged?.();
    return this;
  }

  /** Builds a rotation about a unit axis using Rodrigues' formula. */
  makeRotationAxis(axis: Vector3, angle: number): this {
    const { x, y, z } = axis;
    const c = Math.cos(angle),
      s = Math.sin(angle),
      t = 1 - c;
    return this.set(
      t * x * x + c,
      t * x * y - s * z,
      t * x * z + s * y,
      0,
      t * x * y + s * z,
      t * y * y + c,
      t * y * z - s * x,
      0,
      t * x * z - s * y,
      t * y * z + s * x,
      t * z * z + c,
      0,
      0,
      0,
      0,
      1,
    );
  }

  /** Builds the rotation represented by a unit quaternion. */
  makeRotationFromQuaternion(q: Quaternion): this {
    return this.compose(origin, q, unitScale);
  }

  /** Builds the rotation represented by intrinsic Euler angles in radians. */
  makeRotationFromEuler(
    euler: Parameters<Quaternion["setFromEuler"]>[0],
  ): this {
    return this.makeRotationFromQuaternion(eulerRotation.setFromEuler(euler));
  }

  /** Sets the three orientation columns so the negative Z axis faces the target. */
  lookAt(eye: Vector3, target: Vector3, up: Vector3): this {
    lookBack.subVectors(eye, target);
    if (lookBack.lengthSq() === 0) lookBack.z = 1;
    lookBack.normalize();
    lookRight.crossVectors(up, lookBack);
    if (lookRight.lengthSq() === 0) {
      // Perturb the view axis when a parallel up vector leaves roll ambiguous.
      if (Math.abs(up.z) === 1) lookBack.x += 0.0001;
      else lookBack.z += 0.0001;
      lookBack.normalize();
      lookRight.crossVectors(up, lookBack);
    }
    lookRight.normalize();
    lookUp.crossVectors(lookBack, lookRight);
    const e = this.elements;
    e[0] = lookRight.x;
    e[1] = lookRight.y;
    e[2] = lookRight.z;
    e[4] = lookUp.x;
    e[5] = lookUp.y;
    e[6] = lookUp.z;
    e[8] = lookBack.x;
    e[9] = lookBack.y;
    e[10] = lookBack.z;
    this.onChanged?.();
    return this;
  }

  /** Builds an off-center perspective projection. A positive infinite far plane keeps arbitrarily distant geometry visible. */
  makePerspective(
    left: number,
    right: number,
    top: number,
    bottom: number,
    near: number,
    far: number,
    coordinateSystem: number = WebGLCoordinateSystem,
    reversedDepth = false,
  ): this {
    return this.setPerspectiveFrustum(
      left,
      right,
      bottom,
      top,
      near,
      far,
      reversedDepth
        ? "reversed-zero-to-one"
        : projectionDepthRange(coordinateSystem),
    );
  }

  /** Builds an off-center perspective frustum in the renderer's clip-depth convention. */
  setPerspectiveFrustum(
    left: number,
    right: number,
    bottom: number,
    top: number,
    near: number,
    far: number,
    depthRange: DepthRange = "negative-one-to-one",
  ): this {
    const width = right - left,
      height = top - bottom,
      depth = far - near;
    const nearRatio = near / depth;
    const farRatio = far === Infinity ? 1 : far / depth;
    let zScale: number, zOffset: number;
    if (depthRange === "reversed-zero-to-one") {
      zScale = nearRatio;
      zOffset = near * farRatio;
    } else if (depthRange === "zero-to-one") {
      zScale = -farRatio;
      zOffset = -near * farRatio;
    } else {
      zScale = -(farRatio + nearRatio);
      zOffset = -2 * near * farRatio;
    }
    return this.set(
      (2 * near) / width,
      0,
      (right + left) / width,
      0,
      0,
      (2 * near) / height,
      (top + bottom) / height,
      0,
      0,
      0,
      zScale,
      zOffset,
      0,
      0,
      -1,
      0,
    );
  }

  /** Builds an orthographic projection with configurable depth convention. */
  makeOrthographic(
    left: number,
    right: number,
    top: number,
    bottom: number,
    near: number,
    far: number,
    coordinateSystem: number = WebGLCoordinateSystem,
    reversedDepth = false,
  ): this {
    return this.setOrthographic(
      left,
      right,
      bottom,
      top,
      near,
      far,
      reversedDepth
        ? "reversed-zero-to-one"
        : projectionDepthRange(coordinateSystem),
    );
  }

  /** Sets all elements in row-major argument order. */
  set(
    n11: number,
    n12: number,
    n13: number,
    n14: number,
    n21: number,
    n22: number,
    n23: number,
    n24: number,
    n31: number,
    n32: number,
    n33: number,
    n34: number,
    n41: number,
    n42: number,
    n43: number,
    n44: number,
  ): this {
    const e = this.elements;
    e[0] = n11;
    e[4] = n12;
    e[8] = n13;
    e[12] = n14;
    e[1] = n21;
    e[5] = n22;
    e[9] = n23;
    e[13] = n24;
    e[2] = n31;
    e[6] = n32;
    e[10] = n33;
    e[14] = n34;
    e[3] = n41;
    e[7] = n42;
    e[11] = n43;
    e[15] = n44;
    if (this.onChanged !== undefined) this.onChanged();
    return this;
  }

  /** Multiplies every element by the scalar. */
  multiplyScalar(scalar: number): this {
    const e = this.elements;
    for (let i = 0; i < e.length; i++) {
      e[i] *= scalar;
    }
    this.onChanged?.();
    return this;
  }

  /** Returns whether every corresponding element is exactly equal. */
  equals(m: Matrix4): boolean {
    const e = this.elements;
    for (let i = 0; i < e.length; i++) {
      if (e[i] !== m.elements[i]) return false;
    }
    return true;
  }

  /** Resets this matrix to the identity. */
  identity(): this {
    return this.set(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1);
  }

  /** Copies the elements of `m` into this matrix. The change hook is not copied. */
  copy(m: Matrix4): this {
    const a = this.elements;
    const b = m.elements;
    a[0] = b[0];
    a[1] = b[1];
    a[2] = b[2];
    a[3] = b[3];
    a[4] = b[4];
    a[5] = b[5];
    a[6] = b[6];
    a[7] = b[7];
    a[8] = b[8];
    a[9] = b[9];
    a[10] = b[10];
    a[11] = b[11];
    a[12] = b[12];
    a[13] = b[13];
    a[14] = b[14];
    a[15] = b[15];
    if (this.onChanged !== undefined) this.onChanged();
    return this;
  }

  /**
   * Reads sixteen **column-major** elements starting at `offset`. This is the
   * inverse of reading {@link Matrix4.elements} and the entry point used by
   * serialization (§79), by `matrixAutoUpdate = false` authoring (§7), and by
   * tests that build matrices from raw numbers.
   */
  fromArray(values: ArrayLike<number>, offset = 0): this {
    const e = this.elements;
    e[0] = values[offset];
    e[1] = values[offset + 1];
    e[2] = values[offset + 2];
    e[3] = values[offset + 3];
    e[4] = values[offset + 4];
    e[5] = values[offset + 5];
    e[6] = values[offset + 6];
    e[7] = values[offset + 7];
    e[8] = values[offset + 8];
    e[9] = values[offset + 9];
    e[10] = values[offset + 10];
    e[11] = values[offset + 11];
    e[12] = values[offset + 12];
    e[13] = values[offset + 13];
    e[14] = values[offset + 14];
    e[15] = values[offset + 15];
    if (this.onChanged !== undefined) this.onChanged();
    return this;
  }

  /**
   * Allocates a new matrix with the same elements. The clone has no change
   * hook. This is the only allocating method on the type (§7b).
   */
  clone(): Matrix4 {
    return new Matrix4().copy(this);
  }

  /**
   * Matrix product `this = this * m` — this matrix is the left operand, so the
   * combined transform applies `m` first and this matrix second (the same
   * ordering as `Quaternion.multiply`, and the ordering the §7 composition
   * formula is written in). Aliasing-safe: `m` may be `this`.
   */
  multiply(m: Matrix4): this {
    return this.multiplyMatrices(this, m);
  }

  /** Left-multiplies this matrix by the supplied matrix. */
  premultiply(m: Matrix4): this {
    return this.multiplyMatrices(m, this);
  }

  /** Replaces this matrix with left times right. Either input may be the receiver. */
  multiplyMatrices(left: Matrix4, right: Matrix4): this {
    const a = left.elements;
    const b = right.elements;
    const result = this.elements;

    const a41 = a[3];
    const a42 = a[7];
    const a43 = a[11];
    const a44 = a[15];
    const b41 = b[3];
    const b42 = b[7];
    const b43 = b[11];
    const b44 = b[15];

    if (
      b41 === 0 &&
      b42 === 0 &&
      b43 === 0 &&
      b44 === 1 &&
      a41 === 0 &&
      a42 === 0 &&
      a43 === 0 &&
      a44 === 1
    ) {
      // Unrolled affine 4x4 multiply: 36 muls + 27 adds, evaluated row-by-row
      // against cached `b` so peak live locals fit within 16 FP registers while
      // remaining safe for any aliasing including `m.multiply(m)`.
      const b11 = b[0],
        b21 = b[1],
        b31 = b[2];
      const b12 = b[4],
        b22 = b[5],
        b32 = b[6];
      const b13 = b[8],
        b23 = b[9],
        b33 = b[10];
      const b14 = b[12],
        b24 = b[13],
        b34 = b[14];

      const a11 = a[0],
        a12 = a[4],
        a13 = a[8],
        a14 = a[12];
      result[0] = a11 * b11 + a12 * b21 + a13 * b31;
      result[4] = a11 * b12 + a12 * b22 + a13 * b32;
      result[8] = a11 * b13 + a12 * b23 + a13 * b33;
      result[12] = a11 * b14 + a12 * b24 + a13 * b34 + a14;

      const a21 = a[1],
        a22 = a[5],
        a23 = a[9],
        a24 = a[13];
      result[1] = a21 * b11 + a22 * b21 + a23 * b31;
      result[5] = a21 * b12 + a22 * b22 + a23 * b32;
      result[9] = a21 * b13 + a22 * b23 + a23 * b33;
      result[13] = a21 * b14 + a22 * b24 + a23 * b34 + a24;

      const a31 = a[2],
        a32 = a[6],
        a33 = a[10],
        a34 = a[14];
      result[2] = a31 * b11 + a32 * b21 + a33 * b31;
      result[6] = a31 * b12 + a32 * b22 + a33 * b32;
      result[10] = a31 * b13 + a32 * b23 + a33 * b33;
      result[14] = a31 * b14 + a32 * b24 + a33 * b34 + a34;

      result[3] = 0;
      result[7] = 0;
      result[11] = 0;
      result[15] = 1;
    } else {
      const b11 = b[0],
        b21 = b[1],
        b31 = b[2];
      const b12 = b[4],
        b22 = b[5],
        b32 = b[6];
      const b13 = b[8],
        b23 = b[9],
        b33 = b[10];
      const b14 = b[12],
        b24 = b[13],
        b34 = b[14];

      const a11 = a[0],
        a12 = a[4],
        a13 = a[8],
        a14 = a[12];
      const a21 = a[1],
        a22 = a[5],
        a23 = a[9],
        a24 = a[13];
      const a31 = a[2],
        a32 = a[6],
        a33 = a[10],
        a34 = a[14];

      result[0] = a11 * b11 + a12 * b21 + a13 * b31 + a14 * b41;
      result[4] = a11 * b12 + a12 * b22 + a13 * b32 + a14 * b42;
      result[8] = a11 * b13 + a12 * b23 + a13 * b33 + a14 * b43;
      result[12] = a11 * b14 + a12 * b24 + a13 * b34 + a14 * b44;

      result[1] = a21 * b11 + a22 * b21 + a23 * b31 + a24 * b41;
      result[5] = a21 * b12 + a22 * b22 + a23 * b32 + a24 * b42;
      result[9] = a21 * b13 + a22 * b23 + a23 * b33 + a24 * b43;
      result[13] = a21 * b14 + a22 * b24 + a23 * b34 + a24 * b44;

      result[2] = a31 * b11 + a32 * b21 + a33 * b31 + a34 * b41;
      result[6] = a31 * b12 + a32 * b22 + a33 * b32 + a34 * b42;
      result[10] = a31 * b13 + a32 * b23 + a33 * b33 + a34 * b43;
      result[14] = a31 * b14 + a32 * b24 + a33 * b34 + a34 * b44;

      result[3] = a41 * b11 + a42 * b21 + a43 * b31 + a44 * b41;
      result[7] = a41 * b12 + a42 * b22 + a43 * b32 + a44 * b42;
      result[11] = a41 * b13 + a42 * b23 + a43 * b33 + a44 * b43;
      result[15] = a41 * b14 + a42 * b24 + a43 * b34 + a44 * b44;
    }

    if (this.onChanged !== undefined) this.onChanged();
    return this;
  }

  /** Determinant of this matrix. Does not mutate and does not allocate. */
  determinant(): number {
    const e = this.elements;
    const n41 = e[3];
    const n42 = e[7];
    const n43 = e[11];
    const n44 = e[15];
    if (n41 === 0 && n42 === 0 && n43 === 0 && n44 === 1) {
      return (
        e[0] * (e[5] * e[10] - e[9] * e[6]) -
        e[4] * (e[1] * e[10] - e[9] * e[2]) +
        e[8] * (e[1] * e[6] - e[5] * e[2])
      );
    }

    const n11 = e[0];
    const n21 = e[1];
    const n31 = e[2];
    const n12 = e[4];
    const n22 = e[5];
    const n32 = e[6];
    const n13 = e[8];
    const n23 = e[9];
    const n33 = e[10];
    const n14 = e[12];
    const n24 = e[13];
    const n34 = e[14];

    // Cofactors of the first column, expanded once and reused: the same four
    // terms that open `invert()`.
    const t11 =
      n23 * n34 * n42 -
      n24 * n33 * n42 +
      n24 * n32 * n43 -
      n22 * n34 * n43 -
      n23 * n32 * n44 +
      n22 * n33 * n44;
    const t12 =
      n14 * n33 * n42 -
      n13 * n34 * n42 -
      n14 * n32 * n43 +
      n12 * n34 * n43 +
      n13 * n32 * n44 -
      n12 * n33 * n44;
    const t13 =
      n13 * n24 * n42 -
      n14 * n23 * n42 +
      n14 * n22 * n43 -
      n12 * n24 * n43 -
      n13 * n22 * n44 +
      n12 * n23 * n44;
    const t14 =
      n14 * n23 * n32 -
      n13 * n24 * n32 -
      n14 * n22 * n33 +
      n12 * n24 * n33 +
      n13 * n22 * n34 -
      n12 * n23 * n34;

    return n11 * t11 + n21 * t12 + n31 * t13 + n41 * t14;
  }

  /**
   * Inverts this matrix in place (general inverse via the adjugate — no
   * assumption that the matrix is affine, orthogonal, or uniformly scaled, so
   * it also inverts projection matrices, §47's `inverseProjectionMatrix`).
   *
   * Singular behaviour (defined here, plan §1 rule 12): a matrix whose
   * determinant is exactly `0` has no inverse, so this method **leaves the
   * elements unchanged, returns `this`, and does not fire the change hook** —
   * the hook reports a change, and nothing changed. Callers that must
   * distinguish "inverted" from "left alone" check `m.determinant() !== 0`
   * first. Resetting to the identity was rejected: it silently substitutes a
   * different, plausible-looking transform for the failure, which is the
   * hardest kind of bug to trace. Throwing was rejected because inversion sits
   * on per-frame paths (§43, §47) where an exception would take down the frame.
   *
   * A *nearly* singular matrix still inverts, producing large elements; this
   * method deliberately applies no epsilon, since the right threshold depends
   * on the caller's units (§40).
   */
  invert(): this {
    const e = this.elements;
    const n41 = e[3];
    const n42 = e[7];
    const n43 = e[11];
    const n44 = e[15];

    if (n41 === 0 && n42 === 0 && n43 === 0 && n44 === 1) {
      // Unrolled affine 3x3 + translation inverse (~27 muls instead of >100).
      const n11 = e[0],
        n21 = e[1],
        n31 = e[2];
      const n12 = e[4],
        n22 = e[5],
        n32 = e[6];
      const n13 = e[8],
        n23 = e[9],
        n33 = e[10];

      const c11 = n22 * n33 - n32 * n23;
      const c12 = n32 * n13 - n12 * n33;
      const c13 = n12 * n23 - n22 * n13;

      const determinant = n11 * c11 + n21 * c12 + n31 * c13;
      if (determinant === 0) {
        return this;
      }
      const invDet = 1 / determinant;

      const i11 = c11 * invDet;
      const i12 = c12 * invDet;
      const i13 = c13 * invDet;
      const i21 = (n31 * n23 - n21 * n33) * invDet;
      const i22 = (n11 * n33 - n31 * n13) * invDet;
      const i23 = (n21 * n13 - n11 * n23) * invDet;
      const i31 = (n21 * n32 - n31 * n22) * invDet;
      const i32 = (n31 * n12 - n11 * n32) * invDet;
      const i33 = (n11 * n22 - n21 * n12) * invDet;

      const tx = e[12];
      const ty = e[13];
      const tz = e[14];

      e[0] = i11;
      e[1] = i21;
      e[2] = i31;
      e[3] = 0;
      e[4] = i12;
      e[5] = i22;
      e[6] = i32;
      e[7] = 0;
      e[8] = i13;
      e[9] = i23;
      e[10] = i33;
      e[11] = 0;
      e[12] = -(i11 * tx + i12 * ty + i13 * tz) + 0;
      e[13] = -(i21 * tx + i22 * ty + i23 * tz) + 0;
      e[14] = -(i31 * tx + i32 * ty + i33 * tz) + 0;
      e[15] = 1;

      if (this.onChanged !== undefined) this.onChanged();
      return this;
    }

    const n11 = e[0];
    const n21 = e[1];
    const n31 = e[2];
    const n12 = e[4];
    const n22 = e[5];
    const n32 = e[6];
    const n13 = e[8];
    const n23 = e[9];
    const n33 = e[10];
    const n14 = e[12];
    const n24 = e[13];
    const n34 = e[14];

    const t11 =
      n23 * n34 * n42 -
      n24 * n33 * n42 +
      n24 * n32 * n43 -
      n22 * n34 * n43 -
      n23 * n32 * n44 +
      n22 * n33 * n44;
    const t12 =
      n14 * n33 * n42 -
      n13 * n34 * n42 -
      n14 * n32 * n43 +
      n12 * n34 * n43 +
      n13 * n32 * n44 -
      n12 * n33 * n44;
    const t13 =
      n13 * n24 * n42 -
      n14 * n23 * n42 +
      n14 * n22 * n43 -
      n12 * n24 * n43 -
      n13 * n22 * n44 +
      n12 * n23 * n44;
    const t14 =
      n14 * n23 * n32 -
      n13 * n24 * n32 -
      n14 * n22 * n33 +
      n12 * n24 * n33 +
      n13 * n22 * n34 -
      n12 * n23 * n34;

    const determinant = n11 * t11 + n21 * t12 + n31 * t13 + n41 * t14;
    if (determinant === 0) {
      return this;
    }
    const inverseDeterminant = 1 / determinant;

    e[0] = t11 * inverseDeterminant;
    e[1] =
      (n24 * n33 * n41 -
        n23 * n34 * n41 -
        n24 * n31 * n43 +
        n21 * n34 * n43 +
        n23 * n31 * n44 -
        n21 * n33 * n44) *
      inverseDeterminant;
    e[2] =
      (n22 * n34 * n41 -
        n24 * n32 * n41 +
        n24 * n31 * n42 -
        n21 * n34 * n42 -
        n22 * n31 * n44 +
        n21 * n32 * n44) *
      inverseDeterminant;
    e[3] =
      (n23 * n32 * n41 -
        n22 * n33 * n41 -
        n23 * n31 * n42 +
        n21 * n33 * n42 +
        n22 * n31 * n43 -
        n21 * n32 * n43) *
      inverseDeterminant;

    e[4] = t12 * inverseDeterminant;
    e[5] =
      (n13 * n34 * n41 -
        n14 * n33 * n41 +
        n14 * n31 * n43 -
        n11 * n34 * n43 -
        n13 * n31 * n44 +
        n11 * n33 * n44) *
      inverseDeterminant;
    e[6] =
      (n14 * n32 * n41 -
        n12 * n34 * n41 -
        n14 * n31 * n42 +
        n11 * n34 * n42 +
        n12 * n31 * n44 -
        n11 * n32 * n44) *
      inverseDeterminant;
    e[7] =
      (n12 * n33 * n41 -
        n13 * n32 * n41 +
        n13 * n31 * n42 -
        n11 * n33 * n42 -
        n12 * n31 * n43 +
        n11 * n32 * n43) *
      inverseDeterminant;

    e[8] = t13 * inverseDeterminant;
    e[9] =
      (n14 * n23 * n41 -
        n13 * n24 * n41 -
        n14 * n21 * n43 +
        n11 * n24 * n43 +
        n13 * n21 * n44 -
        n11 * n23 * n44) *
      inverseDeterminant;
    e[10] =
      (n12 * n24 * n41 -
        n14 * n22 * n41 +
        n14 * n21 * n42 -
        n11 * n24 * n42 -
        n12 * n21 * n44 +
        n11 * n22 * n44) *
      inverseDeterminant;
    e[11] =
      (n13 * n22 * n41 -
        n12 * n23 * n41 -
        n13 * n21 * n42 +
        n11 * n23 * n42 +
        n12 * n21 * n43 -
        n11 * n22 * n43) *
      inverseDeterminant;

    e[12] = t14 * inverseDeterminant;
    e[13] =
      (n13 * n24 * n31 -
        n14 * n23 * n31 +
        n14 * n21 * n33 -
        n11 * n24 * n33 -
        n13 * n21 * n34 +
        n11 * n23 * n34) *
      inverseDeterminant;
    e[14] =
      (n14 * n22 * n31 -
        n12 * n24 * n31 -
        n14 * n21 * n32 +
        n11 * n24 * n32 +
        n12 * n21 * n34 -
        n11 * n22 * n34) *
      inverseDeterminant;
    e[15] =
      (n12 * n23 * n31 -
        n13 * n22 * n31 +
        n13 * n21 * n32 -
        n11 * n23 * n32 -
        n12 * n21 * n33 +
        n11 * n22 * n33) *
      inverseDeterminant;

    if (this.onChanged !== undefined) this.onChanged();
    return this;
  }

  /**
   * Sets this matrix to the §7 local transform `T · Tp · R · S · Tp⁻¹`:
   * translate by `position`, then rotate and scale **about `pivot`**. The pivot
   * therefore affects rotation and scale but not `position` — a node at
   * `position` with any pivot still has its pivot point at `position`.
   *
   * Expanding the product, the upper-left 3×3 block is exactly `R · S` (the
   * rotation columns scaled by `scale.x/y/z`) and the translation column is
   *
   * ```text
   * position + (I − R · S) · pivot
   * ```
   *
   * which is how the formula is evaluated here — one pass over raw scalars, no
   * intermediate matrices and no allocation. `rotation` is assumed unit length
   * (§7b); a non-unit quaternion scales the result by its squared length.
   *
   * All four inputs are required: `pivot` has no default because §7 makes it a
   * first-class field of `Transform`, and an implicit zero would quietly hide a
   * caller that forgot to pass it. Pass a zero vector for "no pivot".
   */
  compose(
    position: Vector3,
    rotation: Quaternion,
    scale: Vector3,
    pivot: Vector3 = origin,
  ): this {
    const x = rotation.x;
    const y = rotation.y;
    const z = rotation.z;
    const w = rotation.w;
    const x2 = x + x;
    const y2 = y + y;
    const z2 = z + z;
    const xx = x * x2;
    const xy = x * y2;
    const xz = x * z2;
    const yy = y * y2;
    const yz = y * z2;
    const zz = z * z2;
    const wx = w * x2;
    const wy = w * y2;
    const wz = w * z2;

    const sx = scale.x;
    const sy = scale.y;
    const sz = scale.z;

    const e = this.elements;
    const px = pivot.x;
    const py = pivot.y;
    const pz = pivot.z;

    if (px === 0 && py === 0 && pz === 0) {
      e[0] = (1 - (yy + zz)) * sx;
      e[1] = (xy + wz) * sx;
      e[2] = (xz - wy) * sx;
      e[3] = 0;
      e[4] = (xy - wz) * sy;
      e[5] = (1 - (xx + zz)) * sy;
      e[6] = (yz + wx) * sy;
      e[7] = 0;
      e[8] = (xz + wy) * sz;
      e[9] = (yz - wx) * sz;
      e[10] = (1 - (xx + yy)) * sz;
      e[11] = 0;
      e[12] = position.x;
      e[13] = position.y;
      e[14] = position.z;
      e[15] = 1;
    } else {
      const m11 = (1 - (yy + zz)) * sx;
      const m21 = (xy + wz) * sx;
      const m31 = (xz - wy) * sx;
      const m12 = (xy - wz) * sy;
      const m22 = (1 - (xx + zz)) * sy;
      const m32 = (yz + wx) * sy;
      const m13 = (xz + wy) * sz;
      const m23 = (yz - wx) * sz;
      const m33 = (1 - (xx + yy)) * sz;

      e[0] = m11;
      e[1] = m21;
      e[2] = m31;
      e[3] = 0;
      e[4] = m12;
      e[5] = m22;
      e[6] = m32;
      e[7] = 0;
      e[8] = m13;
      e[9] = m23;
      e[10] = m33;
      e[11] = 0;
      e[12] = position.x + px - (m11 * px + m12 * py + m13 * pz);
      e[13] = position.y + py - (m21 * px + m22 * py + m23 * pz);
      e[14] = position.z + pz - (m31 * px + m32 * py + m33 * pz);
      e[15] = 1;
    }

    if (this.onChanged !== undefined) this.onChanged();
    return this;
  }

  /**
   * Splits this matrix into translation, rotation, and scale, writing each into
   * the corresponding **required** out object (plan D7) and returning `this`.
   * This matrix is not modified and its own change hook does not fire; each out
   * object is written through a single `set(...)`, so each of their hooks fires
   * exactly once.
   *
   * Two documented limitations, both inherent rather than implementation
   * shortcuts:
   *
   * - **Pivot is not recovered.** `compose` folds the pivot into the
   *   translation column, and infinitely many `(position, pivot)` pairs produce
   *   the same matrix. `outPosition` therefore receives the *composed*
   *   translation `position + (I − R · S) · pivot`, which equals `position`
   *   exactly when the pivot is zero. Round-tripping a transform means keeping
   *   the pivot alongside the matrix (§7 keeps it on `Transform`).
   * - **Scale is assumed positive.** Column lengths are magnitudes, so a
   *   negative (mirroring) scale reads back as positive with the mirror folded
   *   into the returned rotation — which is then not the rotation that was
   *   composed. Mirrored transforms cannot be decomposed unambiguously by any
   *   method; keep the authored values if you need them back.
   *
   * A zero scale component collapses a column, leaving no direction to recover:
   * `outRotation` is set to the identity rather than `NaN` (defined here — the
   * same "no-op beats poisoning the frame" reasoning as `Quaternion.normalize`).
   * Shear (a non-orthogonal upper-left block) is not detected; the returned
   * rotation is then the closest thing the column-normalization produces.
   * Set signedScale to recover a reflection on the X scale and a proper rotation.
   */
  decompose(
    outPosition: Vector3,
    outRotation: Quaternion,
    outScale: Vector3,
    signedScale = false,
  ): this {
    const e = this.elements;

    const e0 = e[0],
      e1 = e[1],
      e2 = e[2];
    const e4 = e[4],
      e5 = e[5],
      e6 = e[6];
    const e8 = e[8],
      e9 = e[9],
      e10 = e[10];

    let sx = Math.sqrt(e0 * e0 + e1 * e1 + e2 * e2);
    if (
      signedScale &&
      e0 * (e5 * e10 - e9 * e6) -
        e4 * (e1 * e10 - e9 * e2) +
        e8 * (e1 * e6 - e5 * e2) <
        0
    ) {
      sx = -sx;
    }
    const sy = Math.sqrt(e4 * e4 + e5 * e5 + e6 * e6);
    const sz = Math.sqrt(e8 * e8 + e9 * e9 + e10 * e10);

    outPosition.x = e[12];
    outPosition.y = e[13];
    outPosition.z = e[14];
    if (outPosition.onChanged !== undefined) outPosition.onChanged();

    outScale.x = sx;
    outScale.y = sy;
    outScale.z = sz;
    if (outScale.onChanged !== undefined) outScale.onChanged();

    if (sx === 0 || sy === 0 || sz === 0) {
      outRotation.x = 0;
      outRotation.y = 0;
      outRotation.z = 0;
      outRotation.w = 1;
      if (outRotation.onChanged !== undefined) outRotation.onChanged();
      return this;
    }

    const inverseSx = 1 / sx;
    const inverseSy = 1 / sy;
    const inverseSz = 1 / sz;

    const m11 = e0 * inverseSx;
    const m21 = e1 * inverseSx;
    const m31 = e2 * inverseSx;
    const m12 = e4 * inverseSy;
    const m22 = e5 * inverseSy;
    const m32 = e6 * inverseSy;
    const m13 = e8 * inverseSz;
    const m23 = e9 * inverseSz;
    const m33 = e10 * inverseSz;

    // Inline Shepperd's method with a single division per branch.
    const trace = m11 + m22 + m33;
    if (trace > 0) {
      const root = Math.sqrt(trace + 1);
      const s = 0.5 / root;
      outRotation.x = (m32 - m23) * s;
      outRotation.y = (m13 - m31) * s;
      outRotation.z = (m21 - m12) * s;
      outRotation.w = 0.5 * root;
    } else if (m11 > m22 && m11 > m33) {
      const root = Math.sqrt(1 + m11 - m22 - m33);
      const s = 0.5 / root;
      outRotation.x = 0.5 * root;
      outRotation.y = (m12 + m21) * s;
      outRotation.z = (m13 + m31) * s;
      outRotation.w = (m32 - m23) * s;
    } else if (m22 > m33) {
      const root = Math.sqrt(1 + m22 - m11 - m33);
      const s = 0.5 / root;
      outRotation.x = (m12 + m21) * s;
      outRotation.y = 0.5 * root;
      outRotation.z = (m23 + m32) * s;
      outRotation.w = (m13 - m31) * s;
    } else {
      const root = Math.sqrt(1 + m33 - m11 - m22);
      const s = 0.5 / root;
      outRotation.x = (m13 + m31) * s;
      outRotation.y = (m23 + m32) * s;
      outRotation.z = 0.5 * root;
      outRotation.w = (m21 - m12) * s;
    }
    if (outRotation.onChanged !== undefined) outRotation.onChanged();

    return this;
  }

  /**
   * Sets this matrix to a right-handed perspective projection (plan D8, §47).
   *
   * The camera looks down its own **−Z** axis with +Y up (§7a), so `near` and
   * `far` are positive *distances* in front of the camera, not Z coordinates:
   * `0 < near < far`. Use `Infinity` for a perspective view with no far clip. `fovYRadians` is the full vertical field of view in
   * radians (§7a — there is no degree overload) and `aspect` is width ÷ height.
   *
   * The name says `set` because this **overwrites every element** rather than
   * post-multiplying — the same reason `identity()` is a mutator, and the
   * reason it is not called `perspective()`.
   *
   * `depthRange` selects the backend's clip-space depth convention and defaults
   * to `"negative-one-to-one"` (WebGL 2, §120); WebGPU passes `"zero-to-one"`.
   * Nothing above this method ever sees the difference (§7a).
   *
   * Degenerate arguments (`near === far`, `aspect === 0`, a field of view at or
   * beyond π) produce non-finite or meaningless elements rather than throwing:
   * the math package validates nothing, and camera types (§47) are the layer
   * that reports configuration errors.
   */
  setPerspective(
    fovYRadians: number,
    aspect: number,
    near: number,
    far: number,
    depthRange: DepthRange = "negative-one-to-one",
  ): this {
    const top = near * Math.tan(fovYRadians * 0.5);
    const right = top * aspect;
    return this.setPerspectiveFrustum(
      -right,
      right,
      -top,
      top,
      near,
      far,
      depthRange,
    );
  }

  /**
   * Sets this matrix to a right-handed orthographic projection (plan D8, §47).
   *
   * `left/right/bottom/top` bound the view volume in camera space with +Y up
   * (§7a); the camera looks down its own **−Z** axis, so `near` and `far` are
   * positive *distances* in front of the camera, not Z coordinates.
   *
   * The name says `set` because this **overwrites every element** rather than
   * post-multiplying — see {@link Matrix4.setPerspective}.
   *
   * `depthRange` selects the backend's clip-space depth convention and defaults
   * to `"negative-one-to-one"` (WebGL 2, §120); WebGPU passes `"zero-to-one"`.
   *
   * A degenerate box (`right === left`, `top === bottom`, `far === near`)
   * produces non-finite elements rather than throwing — see
   * {@link Matrix4.setPerspective}.
   */
  setOrthographic(
    left: number,
    right: number,
    bottom: number,
    top: number,
    near: number,
    far: number,
    depthRange: DepthRange = "negative-one-to-one",
  ): this {
    const width = right - left;
    const height = top - bottom;
    const depth = far - near;

    const reversed = depthRange === "reversed-zero-to-one";
    const symmetric = depthRange === "negative-one-to-one";
    const zScale = reversed ? 1 : symmetric ? -2 : -1;
    const zOffset = reversed ? far : symmetric ? -(far + near) : -near;
    return this.set(
      2 / width,
      0,
      0,
      -(right + left) / width,
      0,
      2 / height,
      0,
      -(top + bottom) / height,
      0,
      0,
      zScale / depth,
      zOffset / depth,
      0,
      0,
      0,
      1,
    );
  }

  /**
   * Transposes this matrix in place: the diagonal stays, the six off-diagonal
   * pairs swap. Fires the change hook once, after the last write.
   */
  transpose(): this {
    const e = this.elements;
    let t = e[1];
    e[1] = e[4];
    e[4] = t;
    t = e[2];
    e[2] = e[8];
    e[8] = t;
    t = e[6];
    e[6] = e[9];
    e[9] = t;
    t = e[3];
    e[3] = e[12];
    e[12] = t;
    t = e[7];
    e[7] = e[13];
    e[13] = t;
    t = e[11];
    e[11] = e[14];
    e[14] = t;
    if (this.onChanged !== undefined) this.onChanged();
    return this;
  }

  /** Element-wise approximate equality over all sixteen elements (absolute `epsilon`). */
  equalsApprox(m: Matrix4, epsilon: number = DEFAULT_EPSILON): boolean {
    const a = this.elements;
    const b = m.elements;
    for (let i = 0; i < 16; i++) {
      if (!(Math.abs(a[i] - b[i]) <= epsilon)) {
        return false;
      }
    }
    return true;
  }
}
