import { BufferGeometry } from "@fourjs/geometry";
import type { PointMaterial, ShaderPointMaterial } from "@fourjs/materials";
import { Matrix4 } from "@fourjs/math";
import type { Viewport } from "@fourjs/scene";
import type { ViewRenderListOptions } from "./view-list.js";
import type { RenderItem } from "./render-list.js";
import { Renderable, type RenderableOptions } from "./renderable.js";

function expandedGeometry(source: BufferGeometry, projectCenters = false) {
  const count = source.vertexCount;
  if (projectCenters) {
    // Bound the aggregate vertex, remapping and index buffers before expanding.
    const indexBytes =
      (source.indices?.length ?? count) * 6 * (count * 4 > 65536 ? 4 : 2);
    const bytes =
      indexBytes +
      count * (12 + 8 + 4 + (source.colors ? 16 : 0)) * 4 +
      (source.attributes?.byteLength ?? 0) * 4;
    if (bytes > 64 * 1024 * 1024)
      throw new RangeError("Projected point quads exceed 64 MiB.");
  }
  const positions = new Float32Array(count * 12);
  const colors = source.colors && new Float32Array(count * 16);
  const uvs = new Float32Array(count * 8);
  const order = source.indices;
  const indices = new (count * 4 > 65536 ? Uint32Array : Uint16Array)(
    (order?.length ?? count) * 6,
  );
  for (let i = 0; i < count; i++) {
    uvs.set([0, 0, 1, 0, 1, 1, 0, 1], i * 8);
    if (projectCenters) {
      const center = source.positions.subarray(3 * i, 3 * i + 3);
      for (let j = 0; j < 4; j++) positions.set(center, 12 * i + 3 * j);
    }
    if (colors && source.colors) {
      const color = source.colors.subarray(i * 4, i * 4 + 4);
      for (let j = 0; j < 4; j++) colors.set(color, i * 16 + j * 4);
    }
  }
  for (let i = 0; i < indices.length / 6; i++) {
    const k = (order?.[i] ?? i) * 4;
    indices.set([k, k + 1, k + 2, k, k + 2, k + 3], i * 6);
  }
  const geometry = new BufferGeometry({
    positions,
    uvs,
    colors,
    indices,
  });
  if (projectCenters && source.attributes) {
    try {
      const remap = new Uint32Array(count * 4);
      for (let j = 0; j < remap.length; j++) remap[j] = j >> 2;
      source.attributes.copyTo(geometry, remap);
    } catch (error) {
      geometry.dispose();
      throw error;
    }
  }
  return geometry;
}

/** Draws indexed or sequential points as camera-facing textured squares on both native backends. */
export class PointCloud<
  M extends PointMaterial | ShaderPointMaterial = PointMaterial,
> extends Renderable<M> {
  readonly #views = new Map<
    string,
    {
      geometry: BufferGeometry;
      modelView: Matrix4;
      projection: Matrix4;
      width: number;
      height: number;
      size: number;
      attenuate: boolean;
    }
  >();
  #projected?: BufferGeometry;
  readonly #modelView = new Matrix4();
  readonly #inverse = new Matrix4();
  #revision = -1;
  readonly #source: BufferGeometry;
  constructor(
    source: BufferGeometry,
    material: M,
    options: RenderableOptions = {},
  ) {
    if (source.mode !== "points")
      throw new RangeError("PointCloud requires point geometry.");
    super(
      new BufferGeometry({
        positions: source.positions,
        indices: source.indices,
        mode: "points",
      }),
      material,
      { castShadow: false, frustumCulled: false, ...options },
    );
    this.#source = source;
    Object.assign(super.geometry, {
      itemForView: (
        item: RenderItem,
        view: Viewport,
        pixels?: ViewRenderListOptions["pixels"],
      ) =>
        pixels?.nativePoints
          ? { ...item, geometry: this.#source }
          : this.#forView(item, view, pixels ?? view),
    });
  }
  /** Source streams are borrowed. Call markDirty after editing their contents. */
  get source(): BufferGeometry {
    return this.#source;
  }
  override get geometry(): BufferGeometry {
    const proxy = super.geometry;
    // The frame list derives its draw interval from the point stream before expansion.
    if (this.#source.version !== this.#revision) {
      this.#clearViews();
      proxy.indices = undefined;
      proxy.positions = this.#source.positions;
      proxy.indices = this.#source.indices;
      this.#revision = this.#source.version;
    }
    proxy.setDrawRange(
      this.#source.drawRange.start,
      this.#source.drawRange.count,
    );
    return proxy;
  }
  #forView(
    item: RenderItem,
    view: Viewport,
    pixels: { width: number; height: number },
  ): RenderItem {
    if ("projectCenters" in this.material && this.material.projectCenters) {
      if (this.#views.size) this.#clearViews();
      return this.#drawQuads(
        item,
        (this.#projected ??= expandedGeometry(this.#source, true)),
      );
    }
    if (this.#projected) this.#clearViews();
    let cache = this.#views.get(view.id);
    if (!cache) {
      cache = {
        geometry: expandedGeometry(this.#source),
        modelView: new Matrix4(),
        projection: new Matrix4(),
        width: -1,
        height: -1,
        size: -1,
        attenuate: false,
      };
      this.#views.set(view.id, cache);
    }
    const mv = this.#modelView
      .copy(view.camera.viewMatrix)
      .multiply(item.worldMatrix);
    const projection = view.camera.projectionMatrix;
    if (
      !cache.modelView.equals(mv) ||
      !cache.projection.equals(projection) ||
      cache.width !== pixels.width ||
      cache.height !== pixels.height ||
      cache.size !== this.material.size ||
      cache.attenuate !== this.material.sizeAttenuation
    ) {
      cache.modelView.copy(mv);
      cache.projection.copy(projection);
      cache.width = pixels.width;
      cache.height = pixels.height;
      cache.size = this.material.size;
      cache.attenuate = this.material.sizeAttenuation;
      this.#writePositions(cache.geometry, mv, projection, pixels);
    }
    return this.#drawQuads(item, cache.geometry);
  }
  #drawQuads(item: RenderItem, geometry: BufferGeometry) {
    return {
      ...item,
      geometry,
      drawStart: item.drawStart === undefined ? undefined : item.drawStart * 6,
      drawCount: item.drawCount === undefined ? undefined : item.drawCount * 6,
    };
  }
  #writePositions(
    geometry: BufferGeometry,
    mv: Matrix4,
    projection: Matrix4,
    pixels: { width: number; height: number },
  ) {
    const m = mv.elements,
      inv = this.#inverse.copy(mv).invert().elements;
    const p = projection.elements;
    const source = this.#source.positions,
      out = geometry.positions;
    const attenuate = this.material.sizeAttenuation && p[11] === -1;
    for (let i = 0; i < source.length; i += 3) {
      const x = source[i],
        y = source[i + 1],
        z = source[i + 2];
      const depth = -(m[2] * x + m[6] * y + m[10] * z + m[14]);
      const clipW = p[15] - p[11] * depth;
      const extent =
        this.material.size * (attenuate ? pixels.height / 2 : clipW);
      const dx = extent / (pixels.width * p[0]),
        dy = extent / (pixels.height * p[5]);
      for (let j = 0; j < 4; j++) {
        const a = j === 0 || j === 3 ? -dx : dx,
          b = j < 2 ? -dy : dy;
        const k = i * 4 + j * 3;
        out[k] = x + inv[0] * a + inv[4] * b;
        out[k + 1] = y + inv[1] * a + inv[5] * b;
        out[k + 2] = z + inv[2] * a + inv[6] * b;
      }
    }
    geometry.markDirty();
  }
  #clearViews() {
    this.#projected?.dispose();
    this.#projected = undefined;
    for (const cache of this.#views.values()) cache.geometry.dispose();
    this.#views.clear();
  }
  /** Releases per-view vertex buffers. The caller owns the input geometry, textures, and material. */
  dispose() {
    this.#clearViews();
    super.geometry.dispose();
  }
}
