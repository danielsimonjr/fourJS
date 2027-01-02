import {
  Euler as NativeEuler,
  type EulerOrder,
  MathUtils as nativeMath,
  Box3 as NativeBox3,
  Plane as NativePlane,
  Triangle as NativeTriangle,
  Sphere as NativeSphere,
  Frustum as NativeFrustum,
  Quaternion as NativeQuaternion,
  Vector2 as NativeVector2,
  Vector4 as NativeVector4,
  boxIntersectsTriangle,
  sampleRotation,
  sampleUnitDirection,
  sampleVectorComponents,
  type Line3,
  WebGLCoordinateSystem,
  WebGPUCoordinateSystem,
  Matrix4,
  Vector3 as NativeVector3,
  createMulberry32,
  sampleUuid,
  setQuaternionFromProperEuler,
} from "@fourjs/math";

import { refreshInstanceBounds } from "./instance-batching.js";
import { setBoxFromObject, expandBoxByObject } from "@fourjs/render";
import type { Node } from "@fourjs/scene";
import type { ArrayCamera } from "./cameras.js";
interface SceneObject {
  readonly native: Node;
}
export {
  Box2,
  Cylindrical,
  Line3,
  Matrix2,
  Matrix3,
  Matrix4,
  Ray,
  Spherical,
  SphericalHarmonics3,
  WebGLCoordinateSystem,
  WebGPUCoordinateSystem,
  type EulerOrder,
} from "@fourjs/math";

// Isolate convenience draws from explicit seededRandom sequences and simulation state.
const random = /* @__PURE__ */ createMulberry32(0x4a53);
let stream = /* @__PURE__ */ createMulberry32();
const ids = /* @__PURE__ */ createMulberry32(0x4f626a);
export const MathUtils = {
  ...nativeMath,
  /** Sample an integer including both interval endpoints. */
  randInt(low: number, high: number) {
    return low + Math.floor(random.nextFloat01() * (high - low + 1));
  },
  /** Sample a real number in the half-open interval starting at low. */
  randFloat(low: number, high: number) {
    return low + (high - low) * random.nextFloat01();
  },
  /** Sample a centered interval of the given width. */
  randFloatSpread(range: number) {
    return range * (0.5 - random.nextFloat01());
  },
  setQuaternionFromProperEuler,
  generateUUID: () => sampleUuid(ids),
  /** Restart the repeatable stream when a seed is provided, then draw one sample. */
  seededRandom(seed?: number) {
    if (seed !== undefined) stream = createMulberry32(seed);
    return stream.nextFloat01();
  },
};

/** Intrinsic rotation with an overridable default axis order. */
export class Euler extends NativeEuler {
  static DEFAULT_ORDER: EulerOrder = "XYZ";
  readonly isEuler = true;
  constructor(x = 0, y = 0, z = 0, order = Euler.DEFAULT_ORDER) {
    super(x, y, z, order);
  }
}

interface CameraMatrices {
  projectionMatrix: Matrix4;
  projectionMatrixInverse: Matrix4;
  matrixWorld: Matrix4;
  matrixWorldInverse: Matrix4;
}

/** Three's point transform includes perspective division even for non-affine matrices. */
export class Vector3 extends NativeVector3 {
  random(): this {
    return sampleVectorComponents(random, this);
  }
  randomDirection(): this {
    sampleUnitDirection(random, this);
    return this;
  }
  override applyMatrix4(m: Matrix4): this {
    const { x, y, z } = this;
    const e = m.elements;
    const w = 1 / (x * e[3] + y * e[7] + z * e[11] + e[15]);
    return this.set(
      (x * e[0] + y * e[4] + z * e[8] + e[12]) * w,
      (x * e[1] + y * e[5] + z * e[9] + e[13]) * w,
      (x * e[2] + y * e[6] + z * e[10] + e[14]) * w,
    );
  }
  applyEuler(rotation: NativeEuler): this {
    return this.applyQuaternion(new Quaternion().setFromEuler(rotation));
  }
  applyAxisAngle(axis: NativeVector3, angle: number): this {
    return this.applyQuaternion(new Quaternion().setFromAxisAngle(axis, angle));
  }
  project(camera: CameraMatrices): this {
    return this.applyMatrix4(camera.matrixWorldInverse).applyMatrix4(
      camera.projectionMatrix,
    );
  }
  unproject(camera: CameraMatrices): this {
    return this.applyMatrix4(camera.projectionMatrixInverse).applyMatrix4(
      camera.matrixWorld,
    );
  }
}

/** Two-component vector with component sampling. */
export class Vector2 extends NativeVector2 {
  // Keep indexed edits of imported Path controls working alongside x/y.
  get 0() {
    return this.x;
  }
  set 0(value: number) {
    this.x = value;
  }
  get 1() {
    return this.y;
  }
  set 1(value: number) {
    this.y = value;
  }
  random(): this {
    return sampleVectorComponents(random, this);
  }
}
/** Four-component vector with component sampling. */
export class Vector4 extends NativeVector4 {
  random(): this {
    return sampleVectorComponents(random, this);
  }
}
/** Unit rotation with uniform orientation sampling. */
export class Quaternion extends NativeQuaternion {
  random(): this {
    sampleRotation(random, this);
    return this;
  }
  override invert(): this {
    return this.conjugate();
  }
}

/** Oriented plane with strict line-segment crossing tests. */
export class Plane extends NativePlane {
  override intersectsLine(line: Line3): boolean {
    return super.intersectsLine(line, false);
  }
  override clone(): Plane {
    return new Plane().copy(this);
  }
}
/** Axis-aligned bounds supporting transformed object hierarchies. */
export class Box3 extends NativeBox3 {
  setFromObject(object: SceneObject, precise = false): this {
    refreshInstanceBounds(object.native);
    setBoxFromObject(this, object.native, precise);
    return this;
  }
  expandByObject(object: SceneObject, precise = false): this {
    refreshInstanceBounds(object.native);
    expandBoxByObject(this, object.native, precise);
    return this;
  }
  intersectsPlane(plane: NativePlane): boolean {
    return plane.intersectsBox(this);
  }
  intersectsTriangle(triangle: NativeTriangle): boolean {
    return boxIntersectsTriangle(this, triangle);
  }
  override clone(): Box3 {
    return new Box3().copy(this);
  }
}
/** Bounding sphere with plane intersection tests. */
export class Sphere extends NativeSphere {
  intersectsPlane(plane: NativePlane): boolean {
    return plane.intersectsSphere(this);
  }
  override clone(): Sphere {
    return new Sphere().copy(this);
  }
}
/** Triangle operations with r187 argument ordering. */
export class Triangle extends NativeTriangle {
  intersectsBox(box: NativeBox3): boolean {
    return boxIntersectsTriangle(box, this);
  }
  override clone(): Triangle {
    return new Triangle().copy(this);
  }
}

interface Bounded {
  boundingSphere: NativeSphere | null;
  computeBoundingSphere(): void;
}
type FrustumPlanes = [Plane, Plane, Plane, Plane, Plane, Plane];
type FrustumObject = { matrixWorld: Matrix4 } & (
  Bounded | { geometry: Bounded }
);
type FrustumSprite = { center: NativeVector2; matrixWorld: Matrix4 };

function objectSphere(object: FrustumObject, out: NativeSphere) {
  const target = "boundingSphere" in object ? object : object.geometry;
  if (!target.boundingSphere) target.computeBoundingSphere();
  return (
    target.boundingSphere &&
    out.copy(target.boundingSphere).applyMatrix4(object.matrixWorld)
  );
}

function spriteSphere(sprite: FrustumSprite, out: NativeSphere) {
  out.center.set(0, 0, 0);
  out.radius =
    Math.SQRT1_2 + Math.hypot(sprite.center.x - 0.5, sprite.center.y - 0.5);
  return out.applyMatrix4(sprite.matrixWorld);
}
/** Mutable Three planes retain their public ordering. The native frustum uses packed coefficients. */
export class Frustum {
  readonly isFrustum = true;
  readonly planes: FrustumPlanes;
  readonly #native = new NativeFrustum();
  constructor(
    a = new Plane(),
    b = new Plane(),
    c = new Plane(),
    d = new Plane(),
    e = new Plane(),
    f = new Plane(),
  ) {
    this.planes = [a, b, c, d, e, f];
  }
  set(...planes: FrustumPlanes): this {
    planes.forEach((p, i) => this.planes[i].copy(p));
    return this;
  }
  copy(other: Frustum): this {
    return this.set(...other.planes);
  }
  clone(): Frustum {
    return new Frustum().copy(this);
  }
  setFromProjectionMatrix(
    m: Matrix4,
    coordinateSystem: number = WebGLCoordinateSystem,
    reversedDepth = false,
  ): this {
    if (
      coordinateSystem !== WebGLCoordinateSystem &&
      coordinateSystem !== WebGPUCoordinateSystem
    )
      throw new RangeError("Unknown projection coordinate system.");
    const { planes } = this.#native.setFromViewProjection(
      m,
      reversedDepth
        ? "reversed-zero-to-one"
        : coordinateSystem === WebGLCoordinateSystem
          ? "negative-one-to-one"
          : "zero-to-one",
    );
    // Native left/right and near/far pairs are in the opposite order.
    [1, 0, 2, 3, 5, 4].forEach((slot, i) => {
      const offset = slot * 4;
      this.planes[i].setComponents(
        planes[offset],
        planes[offset + 1],
        planes[offset + 2],
        planes[offset + 3],
      );
    });
    return this;
  }
  containsPoint(p: NativeVector3): boolean {
    return this.#native.set(...this.planes).containsPoint(p);
  }
  intersectsSphere(sphere: NativeSphere): boolean {
    return this.#native
      .set(...this.planes)
      .intersectsSphere(sphere.center, sphere.radius);
  }
  intersectsBox(box: NativeBox3): boolean {
    return this.#native.set(...this.planes).intersectsBox(box.min, box.max);
  }
  intersectsObject(object: FrustumObject): boolean {
    const bound = objectSphere(object, new Sphere());
    return bound !== null && this.intersectsSphere(bound);
  }
  intersectsSprite(sprite: FrustumSprite): boolean {
    return this.intersectsSphere(spriteSphere(sprite, new Sphere()));
  }
}

/** A union of camera views. Public frusta keep editable planes in compatibility order. */
export class FrustumArray {
  readonly isFrustumArray = true;
  readonly #views: Frustum[] = [];
  readonly #matrix = new Matrix4();
  readonly #sphere = new Sphere();
  #count = 0;

  get count() {
    return this.#count;
  }
  getFrustum(index: number): Frustum | undefined {
    return this.#views[index];
  }
  setFromArrayCamera(camera: ArrayCamera): this {
    const views = camera.cameras;
    for (const [i, eye] of views.entries()) {
      eye.updateWorldMatrix(true, false);
      this.#matrix.multiplyMatrices(
        eye.projectionMatrix,
        eye.matrixWorldInverse,
      );
      (this.#views[i] ??= new Frustum()).setFromProjectionMatrix(
        this.#matrix,
        eye.coordinateSystem,
        eye.reversedDepth,
      );
    }
    this.#count = views.length;
    return this;
  }
  copy(source: FrustumArray): this {
    for (let i = 0; i < source.#count; i++)
      (this.#views[i] ??= new Frustum()).copy(source.#views[i]);
    this.#count = source.#count;
    return this;
  }
  clone(): FrustumArray {
    return new FrustumArray().copy(this);
  }
  containsPoint(point: NativeVector3): boolean {
    for (let i = 0; i < this.#count; i++)
      if (this.#views[i].containsPoint(point)) return true;
    return false;
  }
  intersectsSphere(sphere: NativeSphere): boolean {
    for (let i = 0; i < this.#count; i++)
      if (this.#views[i].intersectsSphere(sphere)) return true;
    return false;
  }
  intersectsBox(box: NativeBox3): boolean {
    for (let i = 0; i < this.#count; i++)
      if (this.#views[i].intersectsBox(box)) return true;
    return false;
  }
  intersectsObject(object: FrustumObject): boolean {
    if (!this.#count) return false;
    const bound = objectSphere(object, this.#sphere);
    return bound !== null && this.intersectsSphere(bound);
  }
  intersectsSprite(sprite: FrustumSprite): boolean {
    return (
      this.#count > 0 &&
      this.intersectsSphere(spriteSphere(sprite, this.#sphere))
    );
  }
}
