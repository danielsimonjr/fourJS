import { Matrix4, Vector4, type DepthRange, type Plane } from "@fourjs/math";
import { Camera } from "./camera.js";
import { resolveWorldTransform } from "./world-transforms.js";

/** A render-target camera reflected across a world-space plane, with the mirror as its near clip plane. */
export class PlanarReflectionCamera extends Camera {
  readonly #glProjection = new Matrix4();
  readonly #world = new Matrix4();
  readonly #mirror = new Matrix4();
  readonly #lens = new Matrix4();
  readonly #inverseLens = new Matrix4();
  readonly #equation = new Vector4();
  readonly #corner = new Vector4();

  constructor() {
    super();
    this.transform.matrixAutoUpdate = false;
  }

  /** Updates from the source camera, retaining the source-facing half-space. Returns false if
   * the eye lies on the mirror or the reflected view cannot see beyond it. A false result leaves
   * the previous reflection available. Exclude the mirror surface when drawing its target.
   */
  update(
    source: Camera,
    plane: Plane,
    range: DepthRange = "negative-one-to-one",
  ): boolean {
    if (source === this)
      throw new RangeError("A reflection camera needs a distinct source.");
    const { x: nx, y: ny, z: nz } = plane.normal,
      length = Math.hypot(nx, ny, nz);
    if (!(
      length > 0 &&
      Number.isFinite(length) &&
      Number.isFinite(plane.constant)
    ))
      throw new RangeError(
        "Reflection plane must have a finite nonzero normal.",
      );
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
    source.updateProjectionMatrix(range);
    const p = this.#lens.copy(source.projectionMatrix).elements;
    // Conjugate by the horizontal reflection to retain asymmetric or tiled lens shifts.
    for (let i = 0; i < 4; i++) {
      p[i] *= -1;
      p[4 * i] *= -1;
    }
    if (range !== "negative-one-to-one") {
      const sign = range === "reversed-zero-to-one" ? -1 : 1;
      for (let i = 0; i < 16; i += 4)
        p[i + 2] = sign * (2 * p[i + 2] - p[i + 3]);
    }
    if (this.#lens.determinant() === 0)
      throw new RangeError("Source camera projection is singular.");
    this.#inverseLens.copy(this.#lens).invert();
    // The view-space plane covector is transpose(cameraWorld) times the world-space covector.
    const sign = Math.sign(distance);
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
    if (this.parent) {
      const parent = resolveWorldTransform(this.parent, this.#mirror);
      if (parent.determinant() === 0)
        throw new RangeError("Reflection camera parent is singular.");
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
    range: DepthRange = "negative-one-to-one",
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
