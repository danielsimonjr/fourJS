import { BufferGeometry, type MeshletLODs } from "@fourjs/geometry";
import { Frustum, Matrix4, Vector3, type DepthRange } from "@fourjs/math";
import type { Material } from "@fourjs/materials";
import { Mesh } from "@fourjs/render";
import { resolveWorldTransform, type Camera } from "@fourjs/scene";

/** View-dependent draw state for static meshlets. Multiple views can share the same immutable LOD data and material. */
export class MeshletDraw<M extends Material> {
  /** A normal indexed mesh that renders through the material's native backend. */
  readonly mesh: Mesh<M>;
  #level = -1;
  #visibleCount = 0;
  readonly #visible: Uint8Array;
  readonly #matrix = new Matrix4();
  readonly #view = new Matrix4();
  readonly #inverse = new Matrix4();
  readonly #frustum = new Frustum();
  readonly #eye = new Vector3();
  readonly #direction = new Vector3();
  readonly #center = new Vector3();
  readonly #draw: BufferGeometry;
  constructor(
    readonly data: MeshletLODs,
    material: M,
  ) {
    const g = data.geometry;
    this.#draw = new BufferGeometry({
      positions: g.positions,
      normals: g.normals,
      uvs: g.uvs,
      uvs1: g.uvs1,
      colors: g.colors,
      tangents: g.tangents,
      indices: data.levels[0].indices,
    });
    this.mesh = new Mesh(this.#draw, material);
    this.#visible = new Uint8Array(
      data.levels.reduce((n, l) => Math.max(n, l.clusters.length), 0),
    );
  }
  /** Index of the level selected by the last update, or -1 before preparation. */
  get level(): number {
    return this.#level;
  }
  /** Number of meshlets retained by the last view. */
  get visibleCount(): number {
    return this.#visibleCount;
  }

  /** Chooses a screen-error LOD and compacts visible triangle ranges for this camera. Call before preparing its render list. */
  update(
    camera: Camera,
    viewportHeight: number,
    options: {
      maxPixelError?: number;
      cullBackfaces?: boolean;
      depthRange?: DepthRange;
    } = {},
  ): void {
    const budget = options.maxPixelError ?? 1,
      depthRange = options.depthRange ?? "negative-one-to-one";
    if (
      !(viewportHeight > 0) ||
      !Number.isFinite(viewportHeight) ||
      budget < 0 ||
      !Number.isFinite(budget) ||
      this.data.geometry.disposed ||
      this.#draw.disposed
    )
      throw new RangeError(
        "Meshlet drawing requires live data, a positive viewport height and finite nonnegative pixel error.",
      );
    camera.updateProjectionMatrix(depthRange);
    camera.updateViewMatrix();
    const world = resolveWorldTransform(this.mesh);
    const view = this.#view.multiplyMatrices(camera.viewMatrix, world),
      m = view.elements,
      p = camera.projectionMatrix.elements;
    const singular = view.determinantAffine() === 0;
    this.#matrix.multiplyMatrices(camera.projectionMatrix, view);
    this.#frustum.setFromViewProjection(this.#matrix, depthRange);
    const perspective = p[15] === 0;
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
    const bounds = this.data.geometry.bounds;
    const depth =
      -this.#center.copy(bounds.center).applyMatrix4(view).z -
      bounds.radius * scale;
    const factor =
      (viewportHeight * 0.5 * Math.abs(p[5]) * scale) /
      (perspective ? Math.max(0, depth) : 1);
    let level = 0;
    if (!singular && Number.isFinite(factor))
      for (let i = 1; i < this.data.levels.length; i++) {
        if (this.data.levels[i].error * factor > budget) break;
        level = i;
      }
    const chosen = this.data.levels[level],
      matrix = this.#inverse.copy(view).invert();
    this.#eye.setFromMatrixPosition(matrix);
    if (!perspective) this.#direction.set(0, 0, 1).transformDirection(matrix);
    // Under reflections the backend's front-face policy can differ. Keeping
    // those clusters conservatively avoids rejecting a visible surface.
    const back = options.cullBackfaces === true && view.determinantAffine() > 0;
    let changed = this.#level !== level,
      count = 0,
      clusters = 0;
    for (let i = 0; i < chosen.clusters.length; i++) {
      const c = chosen.clusters[i],
        sphere = c.sphere,
        cone = c.cone;
      let visible =
        singular ||
        this.#frustum.intersectsSphere(sphere.center, sphere.radius);
      if (visible && back && cone) {
        const toEye = perspective
          ? this.#direction.subVectors(this.#eye, cone.apex)
          : this.#direction;
        visible = toEye.dot(cone.axis) >= -cone.cutoff * toEye.length() - 1e-9;
      }
      const flag = visible ? 1 : 0;
      if (flag !== this.#visible[i]) changed = true;
      this.#visible[i] = flag;
      if (visible) {
        clusters++;
        count += c.count;
      }
    }
    this.#level = level;
    this.#visibleCount = clusters;
    if (!changed) return;
    if (count === chosen.indices.length) {
      this.#draw.indices = chosen.indices;
      return;
    }
    const indices =
      chosen.indices instanceof Uint32Array
        ? new Uint32Array(count)
        : new Uint16Array(count);
    let offset = 0;
    for (let i = 0; i < chosen.clusters.length; i++)
      if (this.#visible[i]) {
        const c = chosen.clusters[i];
        indices.set(
          chosen.indices.subarray(c.start, c.start + c.count),
          offset,
        );
        offset += c.count;
      }
    this.#draw.indices = indices;
  }

  /** Releases this draw's GPU-facing geometry. The shared LOD data remains owned by its caller. */
  dispose(): void {
    this.mesh.dispose();
    this.#draw.dispose();
  }
}
