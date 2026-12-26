import { Matrix4, Vector4, type DepthRange, type Plane } from "@fourjs/math";
import { Camera, copyCameraProjection } from "./camera.js";
import { resolveWorldTransform } from "./world-transforms.js";

abstract class PlanarCaptureCamera extends Camera {
  readonly #glProjection = new Matrix4();
  readonly #world = new Matrix4();
  readonly #mirror = new Matrix4();
  readonly #lens = new Matrix4();
  readonly #inverseLens = new Matrix4();
  readonly #equation = new Vector4();
  readonly #corner = new Vector4();

  constructor(private readonly reflected: boolean) {
    super();
    this.transform.matrixAutoUpdate = false;
  }

  /** Updates the capture pose and oblique lens. Returns false with the previous capture intact when
   * the eye is on the boundary, the retained half-space is outside the source viewing volume,
   * or replacing the near plane would make the projection singular.
   */
  update(
    source: Camera,
    plane: Plane,
    range: DepthRange = source.projectionDepthRange,
  ): boolean {
    if (source === this)
      throw new RangeError("A planar capture camera needs a distinct source.");
    const { x: nx, y: ny, z: nz } = plane.normal,
      length = Math.hypot(nx, ny, nz);
    if (!(
      length > 0 &&
      Number.isFinite(length) &&
      Number.isFinite(plane.constant)
    ))
      throw new RangeError("Capture plane must have a finite nonzero normal.");
    const world = source.getViewWorldMatrix(this.#world);
    if (world.determinant() === 0)
      throw new RangeError("Source camera transform is singular.");
    const e = world.elements;
    const x = nx / length,
      y = ny / length,
      z = nz / length,
      d = plane.constant / length;
    const distance = x * e[12] + y * e[13] + z * e[14] + d;
    if (distance === 0) return false;
    if (this.reflected) {
      this.#mirror.set(
        1 - 2 * x * x,
        -2 * x * y,
        -2 * x * z,
        -2 * d * x,
        -2 * y * x,
        1 - 2 * y * y,
        -2 * y * z,
        -2 * d * y,
        -2 * z * x,
        -2 * z * y,
        1 - 2 * z * z,
        -2 * d * z,
        0,
        0,
        0,
        1,
      );
      world.premultiply(this.#mirror);
      // Reflect local X as well so front-face winding remains consistent for native meshes.
      for (let row = 0; row < 4; row++) e[row] *= -1;
    }
    source.updateProjectionMatrix();
    const p = copyCameraProjection(
      source,
      this.#lens,
      "negative-one-to-one",
    ).elements;
    // Conjugate by the horizontal reflection to retain asymmetric or tiled lens shifts.
    if (this.reflected)
      for (let i = 0; i < 4; i++) {
        p[i] *= -1;
        p[4 * i] *= -1;
      }
    if (this.#lens.determinant() === 0)
      throw new RangeError("Source camera projection is singular.");
    this.#inverseLens.copy(this.#lens).invert();
    // The view-space plane covector is transpose(cameraWorld) times the world-space covector.
    const sign = (this.reflected ? 1 : -1) * Math.sign(distance);
    const planeInView = this.#equation.set(
      sign * (x * e[0] + y * e[1] + z * e[2]),
      sign * (x * e[4] + y * e[5] + z * e[6]),
      sign * (x * e[8] + y * e[9] + z * e[10]),
      -Math.abs(distance),
    );
    let farthest = -Infinity;
    for (const cx of [-1, 1])
      for (const cy of [-1, 1]) {
        const q = this.#corner
          .set(cx, cy, 1, 1)
          .applyMatrix4(this.#inverseLens);
        farthest = Math.max(farthest, planeInView.dot(q));
      }
    if (!(farthest > 0)) return false;
    const k = 2 / farthest;
    p[2] = k * planeInView.x - p[3];
    p[6] = k * planeInView.y - p[7];
    p[10] = k * planeInView.z - p[11];
    p[14] = k * planeInView.w - p[15];
    // An edge-on plane can intersect an orthographic frustum yet remove all
    // depth information. Check the new lens before publishing the capture.
    if (this.#lens.determinant() === 0) return false;
    if (this.parent) {
      const parent = resolveWorldTransform(this.parent, this.#mirror);
      if (parent.determinant() === 0)
        throw new RangeError("Capture camera parent is singular.");
      world.premultiply(parent.invert());
    }
    this.#glProjection.copy(this.#lens);
    this.near = source.near;
    this.far = source.far;
    this.layers = source.layers;
    this.transform.setLocalMatrix(world);
    this.updateViewMatrix();
    this.updateProjectionMatrix(range);
    return true;
  }

  /** Converts the captured oblique projection to the backend's clip-depth convention. */
  override updateProjectionMatrix(
    range: DepthRange = this.projectionDepthRange,
  ): void {
    this.projectionDepthRange = range;
    const p = this.projectionMatrix.copy(this.#glProjection).elements;
    if (range !== "negative-one-to-one") {
      const sign = range === "reversed-zero-to-one" ? -1 : 1;
      for (let i = 0; i < 16; i += 4)
        p[i + 2] = (sign * p[i + 2] + p[i + 3]) / 2;
    }
    this.inverseProjectionMatrix.copy(this.projectionMatrix).invert();
  }
}

/** Mirrors the source pose and keeps geometry on the source eye's side of the world-space plane. */
export class PlanarReflectionCamera extends PlanarCaptureCamera {
  constructor() {
    super(true);
  }
}

/** Preserves the source pose and projects geometry beyond a world-space refractive surface. */
export class PlanarRefractionCamera extends PlanarCaptureCamera {
  constructor() {
    super(false);
  }
}
