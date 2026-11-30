import { copyCameraProjection } from "@fourjs/scene";
import type { MeshletLODs } from "@fourjs/geometry";
import { Frustum, Matrix4, Vector3, type DepthRange } from "@fourjs/math";
import { resolveWorldTransform, type Camera, type Node } from "@fourjs/scene";
/** Camera-dependent inputs shared by the CPU and GPU meshlet paths. */
export class MeshletView {
  readonly clipMatrix = new Matrix4();
  readonly #view = new Matrix4();
  readonly #inverse = new Matrix4();
  readonly frustum = new Frustum();
  readonly eye = new Vector3();
  readonly direction = new Vector3();
  readonly #center = new Vector3();
  maxLocalError = 0;
  back = false;
  perspective = false;
  singular = false;
  prepare(
    data: MeshletLODs,
    mesh: Node,
    camera: Camera,
    viewportHeight: number,
    options: {
      maxPixelError?: number;
      cullBackfaces?: boolean;
      depthRange?: DepthRange;
    },
  ): void {
    const budget = options.maxPixelError ?? 1,
      depthRange = options.depthRange ?? "negative-one-to-one";
    if (
      !(viewportHeight > 0) ||
      !Number.isFinite(viewportHeight) ||
      budget < 0 ||
      !Number.isFinite(budget) ||
      data.geometry.disposed
    )
      throw new RangeError(
        "Meshlet drawing requires live data, a positive viewport height and finite nonnegative pixel error.",
      );
    copyCameraProjection(camera, this.clipMatrix, depthRange);
    camera.updateViewMatrix();
    const world = resolveWorldTransform(mesh);
    const view = this.#view.multiplyMatrices(camera.viewMatrix, world),
      m = view.elements,
      p = this.clipMatrix.elements;
    const singular = view.determinantAffine() === 0;
    const perspective = p[15] === 0;
    const projectionY = p[5];
    this.clipMatrix.multiply(view);
    this.frustum.setFromViewProjection(this.clipMatrix, depthRange);
    // Gershgorin bound on the largest eigenvalue of A^T A, exact for
    // orthogonal axes and conservative for shear and nonuniform scale.
    const dot = (a: number, b: number) =>
      m[a] * m[b] + m[a + 1] * m[b + 1] + m[a + 2] * m[b + 2];
    const xy = Math.abs(dot(0, 4)),
      xz = Math.abs(dot(0, 8)),
      yz = Math.abs(dot(4, 8));
    const scale = Math.sqrt(
      Math.max(dot(0, 0) + xy + xz, dot(4, 4) + xy + yz, dot(8, 8) + xz + yz),
    );
    const bounds = data.geometry.bounds;
    const depth =
      -this.#center.copy(bounds.center).applyMatrix4(view).z -
      bounds.radius * scale;
    const factor =
      (viewportHeight * 0.5 * Math.abs(projectionY) * scale) /
      (perspective ? Math.max(0, depth) : 1);
    this.maxLocalError =
      singular || !Number.isFinite(factor) ? -1 : budget / factor;
    const matrix = this.#inverse.copy(view).invert();
    this.eye.setFromMatrixPosition(matrix);
    if (!perspective) this.direction.set(0, 0, 1).transformDirection(matrix);
    // Under reflections the backend's front-face policy can differ. Keeping
    // those clusters conservatively avoids rejecting a visible surface.
    const back = options.cullBackfaces === true && view.determinantAffine() > 0;
    this.perspective = perspective;
    this.singular = singular;
    this.back = back;
  }
}
