import {
  BufferGeometry,
  mergeGeometries,
  transformGeometry,
  type GeometryIndexArray,
} from "@fourjs/geometry";
import type { Material } from "@fourjs/materials";
import { Matrix4 } from "@fourjs/math";
import type { Camera, Viewport } from "@fourjs/scene";
import type { RenderItem } from "./render-list.js";
import { Renderable, type RenderableOptions } from "./renderable.js";

/** Instance ordering within one draw. Automatic uses material transparency. */
export type BatchSortMode =
  "none" | "automatic" | "front-to-back" | "back-to-front";
/** Shared material state and instance sorting for a persistent batch. */
export interface BatchedMeshOptions extends RenderableOptions {
  readonly sortMode?: BatchSortMode;
}

interface Instance {
  id: number;
  geometryId: number;
  matrix: Matrix4;
  baked: BufferGeometry;
  visible: boolean;
  start: number;
  count: number;
  offset: number;
  depth: number;
}
interface CameraBatch {
  geometry: BufferGeometry;
  order: number[];
  revision: number;
  pose: number;
  axis: [number, number, number];
}
const streams = ["normals", "tangents", "uvs", "uvs1", "colors"] as const;
function requireHandle<T>(
  records: Map<number, T>,
  handle: number,
  kind: string,
): T {
  const value = records.get(handle);
  if (!value)
    throw new RangeError("Unknown batch " + kind + " handle: " + handle);
  return value;
}
function emptyGeometry() {
  return new BufferGeometry({
    positions: new Float32Array(0),
    indices: new Uint16Array(0),
  });
}

/**
 * A shared-material draw for independently transformed instances of different rigid geometries.
 * Geometry registration takes a private snapshot. Instance and geometry IDs stay stable across deletions.
 * Packed vertex streams are shared on the CPU by camera-specific draws. Each camera owns its indices.
 */
export class BatchedMesh<M extends Material> extends Renderable<M> {
  readonly #shapes = new Map<number, BufferGeometry>();
  readonly #instances = new Map<number, Instance>();
  readonly #views = new Map<Camera, CameraBatch>();
  #nextGeometry = 0;
  #nextInstance = 0;
  #layoutDirty = false;
  #rangeRevision = 0;
  #poseRevision = 0;
  #packedRevision = 0;
  #sortMode: BatchSortMode = "automatic";
  #disposed = false;
  readonly #modelView = new Matrix4();
  constructor(material: M, options: BatchedMeshOptions = {}) {
    super(emptyGeometry(), material, options);
    this.sortMode = options.sortMode ?? "automatic";
  }
  /** Number of live registered shapes. */
  get geometryCount() {
    return this.#shapes.size;
  }
  /** Number of live instances, including hidden ones. */
  get instanceCount() {
    return this.#instances.size;
  }
  /** Sort order for the active viewport. Equal depths retain insertion order. */
  get sortMode() {
    return this.#sortMode;
  }
  set sortMode(value: BatchSortMode) {
    if (
      !["automatic", "none", "front-to-back", "back-to-front"].includes(value)
    )
      throw new RangeError("Invalid batch sort mode.");
    this.#sortMode = value;
  }
  /** Copies a rigid shape and returns its persistent geometry ID. */
  addGeometry(source: BufferGeometry): number {
    if (this.#disposed) throw new Error("Batch is disposed.");
    if (
      source.disposed ||
      source.joints ||
      source.weights ||
      source.positions1 ||
      source.normals1 ||
      source.tangents1 ||
      source.extraMorphTargets?.length
    )
      throw new RangeError("A batch requires live rigid geometry.");
    const first = this.#shapes.values().next().value;
    if (
      first &&
      (first.mode !== source.mode ||
        streams.some((k) => !!first[k] !== !!source[k]))
    )
      throw new RangeError(
        "Batch geometry topology and vertex attributes must match.",
      );
    const snapshot = source.clone(),
      id = this.#nextGeometry++;
    this.#shapes.set(id, snapshot);
    return id;
  }
  /** Releases a registered shape after its last instance has been removed. */
  deleteGeometry(id: number): void {
    const shape = requireHandle(this.#shapes, id, "geometry");
    for (const instance of this.#instances.values())
      if (instance.geometryId === id)
        throw new Error("Batch geometry is in use.");
    shape.dispose();
    this.#shapes.delete(id);
  }
  /** Adds one identity-transformed instance of a registered geometry. */
  addInstance(geometryId: number): number {
    const source = requireHandle(this.#shapes, geometryId, "geometry");
    const baked = source.clone(),
      id = this.#nextInstance++;
    this.#instances.set(id, {
      id,
      geometryId,
      matrix: new Matrix4(),
      baked,
      visible: true,
      start: 0,
      count: baked.drawCount,
      offset: 0,
      depth: 0,
    });
    this.#layoutDirty = true;
    return id;
  }
  /** Deletes a single instance without renumbering the remaining handles. */
  deleteInstance(id: number): void {
    requireHandle(this.#instances, id, "instance").baked.dispose();
    this.#instances.delete(id);
    this.#layoutDirty = true;
  }
  /** Returns the registered geometry selected by this instance. */
  getGeometryIdAt(id: number): number {
    return requireHandle(this.#instances, id, "instance").geometryId;
  }
  /** Replaces an instance's geometry, restoring the full draw range and retaining its transform. */
  setGeometryIdAt(id: number, geometryId: number): void {
    const instance = requireHandle(this.#instances, id, "instance"),
      source = requireHandle(this.#shapes, geometryId, "geometry");
    if (instance.geometryId === geometryId) return;
    const next = transformGeometry(source, instance.matrix);
    instance.baked.dispose();
    instance.baked = next;
    instance.geometryId = geometryId;
    instance.start = 0;
    instance.count = source.drawCount;
    this.#layoutDirty = true;
  }
  /** Copies an instance-local transform to the supplied matrix. */
  getMatrixAt(id: number, out: Matrix4): Matrix4 {
    return out.copy(requireHandle(this.#instances, id, "instance").matrix);
  }
  /** Changes one instance transform, including the normal and tangent frames used for lighting. */
  setMatrixAt(id: number, matrix: Matrix4): void {
    const instance = requireHandle(this.#instances, id, "instance");
    const next = transformGeometry(
      this.#shapes.get(instance.geometryId)!,
      matrix,
    );
    instance.baked.dispose();
    instance.baked = next;
    if (
      instance.matrix.determinantAffine() < 0 !==
      matrix.determinantAffine() < 0
    )
      this.#rangeRevision++;
    instance.matrix.copy(matrix);
    this.#poseRevision++;
    if (!this.#layoutDirty) {
      const packed = super.geometry;
      packed.positions.set(next.positions, 3 * instance.offset);
      if (next.normals) packed.normals!.set(next.normals, 3 * instance.offset);
      if (next.tangents)
        packed.tangents!.set(next.tangents, 4 * instance.offset);
      packed.markDirty();
      for (const record of this.#views.values()) record.geometry.markDirty();
    }
  }
  /** Whether this instance contributes primitives to the draw. */
  getVisibleAt(id: number): boolean {
    return requireHandle(this.#instances, id, "instance").visible;
  }
  /** Shows or hides an instance without changing its handle or vertex storage. */
  setVisibleAt(id: number, visible: boolean): void {
    const instance = requireHandle(this.#instances, id, "instance");
    if (instance.visible !== visible) {
      instance.visible = visible;
      this.#rangeRevision++;
    }
  }
  /** Restricts this instance to whole primitives in its source index or vertex stream. */
  setDrawRangeAt(id: number, start: number, count: number): void {
    const instance = requireHandle(this.#instances, id, "instance"),
      g = instance.baked;
    const stride = g.mode === "triangles" ? 3 : g.mode === "lines" ? 2 : 1;
    if (
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(count) ||
      start < 0 ||
      count < 0 ||
      start % stride ||
      count % stride ||
      start + count > g.drawCount
    )
      throw new RangeError(
        "Batch draw range must cover complete source primitives.",
      );
    if (instance.start !== start || instance.count !== count) {
      instance.start = start;
      instance.count = count;
      this.#rangeRevision++;
    }
  }
  /** Returns the current instance draw range, in source indices or vertices. */
  getDrawRangeAt(id: number): { start: number; count: number } {
    const { start, count } = requireHandle(this.#instances, id, "instance");
    return { start, count };
  }
  #indices(
    instances: readonly Instance[],
    vertices: number,
  ): GeometryIndexArray {
    const count = instances.reduce((n, i) => n + (i.visible ? i.count : 0), 0);
    const indices =
      vertices <= 65536 ? new Uint16Array(count) : new Uint32Array(count);
    let at = 0;
    for (const i of instances)
      if (i.visible) {
        const indicesIn = i.baked.indices;
        const start = at;
        for (let k = i.start; k < i.start + i.count; k++)
          indices[at++] = i.offset + (indicesIn?.[k] ?? k);
        if (i.baked.mode === "triangles" && i.matrix.determinantAffine() < 0) {
          // Instance coordinates are baked; preserve authored front winding in the shared draw.
          for (let k = start; k < at; k += 3) {
            const b = indices[k + 1];
            indices[k + 1] = indices[k + 2];
            indices[k + 2] = b;
          }
        }
      }
    return indices;
  }
  /** Returns the batch's visible geometry in insertion order for camera-independent consumers. */
  override get geometry(): BufferGeometry {
    if (this.#layoutDirty) {
      const entries = Array.from(this.#instances.values());
      const packed = entries.length
        ? mergeGeometries(entries.map((i) => i.baked))
        : emptyGeometry();
      let offset = 0;
      for (const entry of entries) {
        entry.offset = offset;
        offset += entry.baked.vertexCount;
      }
      packed.indices = this.#indices(entries, packed.vertexCount);
      Object.assign(packed, {
        itemForView: (item: RenderItem, view: Viewport) => {
          const geometry = this.#forView(view.camera, item.worldMatrix);
          return geometry === item.geometry ? item : { ...item, geometry };
        },
      });
      for (const v of this.#views.values()) v.geometry.dispose();
      this.#views.clear();
      super.geometry.dispose();
      super.geometry = packed;
      this.#layoutDirty = false;
      this.#packedRevision = this.#rangeRevision;
    } else if (this.#packedRevision !== this.#rangeRevision) {
      super.geometry.indices = this.#indices(
        Array.from(this.#instances.values()),
        super.geometry.vertexCount,
      );
      this.#packedRevision = this.#rangeRevision;
    }
    return super.geometry;
  }
  #forView(camera: Camera, world: Matrix4): BufferGeometry {
    const packed = super.geometry;
    if (this.sortMode === "none" || !packed.drawCount) return packed;
    const direction =
      this.sortMode === "automatic"
        ? this.material.transparent
          ? -1
          : 1
        : this.sortMode === "front-to-back"
          ? 1
          : -1;
    camera.updateViewMatrix();
    const e = this.#modelView.multiplyMatrices(
      camera.viewMatrix,
      world,
    ).elements;
    let record = this.#views.get(camera);
    // A camera or parent translation shifts every depth equally; only the local depth axis can reorder instances.
    const x = e[2] * direction,
      y = e[6] * direction,
      z = e[10] * direction;
    if (
      record &&
      record.pose === this.#poseRevision &&
      record.revision === this.#rangeRevision &&
      record.axis[0] === x &&
      record.axis[1] === y &&
      record.axis[2] === z
    )
      return record.geometry;
    const entries = Array.from(this.#instances.values()).filter(
      (i) => i.visible && i.count,
    );
    for (const i of entries) {
      const center = i.baked.computeBounds().center;
      i.depth = -(center.x * x + center.y * y + center.z * z);
    }
    entries.sort((a, b) => a.depth - b.depth || a.id - b.id);
    if (!record) {
      const geometry = new BufferGeometry({
        mode: packed.mode,
        positions: packed.positions,
        normals: packed.normals,
        tangents: packed.tangents,
        uvs: packed.uvs,
        uvs1: packed.uvs1,
        colors: packed.colors,
        indices: new Uint16Array(0),
      });
      record = { geometry, order: [], revision: -1, pose: -1, axis: [0, 0, 0] };
      this.#views.set(camera, record);
    }
    if (
      record.revision !== this.#rangeRevision ||
      record.order.length !== entries.length ||
      entries.some((i, n) => i.id !== record.order[n])
    ) {
      record.geometry.indices = this.#indices(entries, packed.vertexCount);
      record.order = entries.map((i) => i.id);
      record.revision = this.#rangeRevision;
    }
    record.pose = this.#poseRevision;
    record.axis[0] = x;
    record.axis[1] = y;
    record.axis[2] = z;
    return record.geometry;
  }
  /** Visit visible instances and their vertex spans in the camera draw's packed geometry. */
  visitCameraGeometry(
    camera: Camera,
    visit: (
      instanceId: number,
      geometryId: number,
      firstVertex: number,
      vertexCount: number,
    ) => void,
  ): BufferGeometry {
    const packed = this.geometry;
    for (const i of this.#instances.values()) {
      if (i.visible && i.count)
        visit(i.id, i.geometryId, i.offset, i.baked.vertexCount);
    }
    return packed.drawCount
      ? this.#forView(camera, this.transform.worldMatrix)
      : packed;
  }

  /** Releases the index buffer cached for a camera which has left the scene. */
  releaseCamera(camera: Camera): void {
    this.#views.get(camera)?.geometry.dispose();
    this.#views.delete(camera);
  }
  /** Releases owned geometry snapshots, transformed streams and view buffers. The material is borrowed. */
  dispose(): void {
    for (const g of this.#shapes.values()) g.dispose();
    for (const i of this.#instances.values()) i.baked.dispose();
    for (const v of this.#views.values()) v.geometry.dispose();
    this.#shapes.clear();
    this.#instances.clear();
    this.#views.clear();
    super.geometry.dispose();
    this.#layoutDirty = false;
    this.#packedRevision = this.#rangeRevision;
    this.#disposed = true;
  }
}
