import { MeshletView } from "./meshlet-view.js";
import { BufferGeometry, type MeshletLODs } from "@fourjs/geometry";
import { type DepthRange } from "@fourjs/math";
import type { Material } from "@fourjs/materials";
import { Mesh } from "@fourjs/render";
import { type Camera } from "@fourjs/scene";

/** View-dependent draw state for static meshlets. Multiple views can share the same immutable LOD data and material. */
export class MeshletDraw<M extends Material> {
  /** A normal indexed mesh that renders through the material's native backend. */
  readonly mesh: Mesh<M>;
  #level = -1;
  #visibleCount = 0;
  readonly #visible: Uint8Array;
  readonly #view = new MeshletView();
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
    if (this.#draw.disposed) throw new RangeError("Meshlet draw is disposed.");
    const view = this.#view;
    view.prepare(this.data, this.mesh, camera, viewportHeight, options);
    const { perspective, singular, back } = view;
    let level = 0;
    for (let i = 1; i < this.data.levels.length; i++) {
      if (this.data.levels[i].error > view.maxLocalError) break;
      level = i;
    }
    const chosen = this.data.levels[level];
    let changed = this.#level !== level,
      count = 0,
      clusters = 0;
    for (let i = 0; i < chosen.clusters.length; i++) {
      const c = chosen.clusters[i],
        sphere = c.sphere,
        cone = c.cone;
      let visible =
        singular || view.frustum.intersectsSphere(sphere.center, sphere.radius);
      if (visible && back && cone) {
        const toEye = perspective
          ? view.direction.subVectors(view.eye, cone.apex)
          : view.direction;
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
