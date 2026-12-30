import { requireReadableFields } from "./gl-buffer-attribute.js";
import { BufferGeometry as NativeGeometry } from "@fourjs/geometry";
import type { Material } from "@fourjs/materials";
import { BatchedMesh as NativeBatch } from "@fourjs/render";
import { batchTextureTables } from "../three-batch.js";
import { Color, MeshBasicMaterial } from "./basic.js";
import { MeshStandardMaterial } from "./standard.js";
import { BufferGeometry } from "./geometry.js";
import { instanceBounds } from "./instance-batching.js";
import type { ResourceTables } from "./json-resources.js";
import { Box3, type Frustum, Matrix4, Sphere } from "./math.js";
import { Mesh } from "./mesh.js";
import { raycastMesh, type Intersection, type Raycaster } from "./raycaster.js";
import {
  allocate,
  BatchIds,
  capacity,
  checkShape,
  indexLimit,
  pack,
  slotLimit,
  vertexLimit,
  type BatchRange,
  type BatchSlot,
} from "./batch-layout.js";
import { readBatch, type BatchInput } from "./batch-json.js";

type Surface = MeshBasicMaterial | MeshStandardMaterial;

function checkMaterial(material: Surface) {
  if (
    !(
      material instanceof MeshBasicMaterial ||
      material instanceof MeshStandardMaterial
    ) ||
    material.wireframe
  )
    throw new TypeError(
      "BatchedMesh requires one solid basic, standard or physical material.",
    );
}
function footprint(vertices: number, indices: number) {
  if (vertices > vertexLimit || indices > indexLimit)
    throw new RangeError(
      "Expanded native batch exceeds the vertex or index budget.",
    );
}

/**
 * A heterogeneous shared-material mesh. Its public geometry contains the
 * reserved source slots. The fourJS batch owns its immutable shape snapshots
 * and expanded, camera-specific draws. Edit shapes with setGeometryAt.
 */
export class BatchedMesh<M extends Surface = MeshBasicMaterial> extends Mesh<
  BufferGeometry,
  M
> {
  readonly isBatchedMesh = true;
  override type = "BatchedMesh";
  boundingBox: Box3 | null = null;
  boundingSphere: Sphere | null = null;
  #batch: NativeBatch<Material>;
  #maxInstances: number;
  #maxVertices: number;
  #maxIndices: number;
  #nextVertex = 0;
  #nextIndex = 0;
  #vertices = 0;
  #indices = 0;
  #slots: BatchSlot[] = [];
  #users: number[] = [];
  readonly #shapes = new BatchIds();
  readonly #instances = new BatchIds();
  #disposed = false;
  constructor(
    maxInstanceCount: number,
    maxVertexCount: number,
    maxIndexCount = maxVertexCount * 2,
    material?: M,
  ) {
    capacity(maxInstanceCount, slotLimit);
    capacity(maxVertexCount, vertexLimit);
    capacity(maxIndexCount, indexLimit);
    if (material) checkMaterial(material);
    super(new BufferGeometry(), material);
    this.#maxInstances = maxInstanceCount;
    this.#maxVertices = maxVertexCount;
    this.#maxIndices = maxIndexCount;
    // A Mesh anchor keeps parent transforms and editor children intact. Only
    // the native batch child contributes primitives to color and shadow passes.
    this.native.geometry = new NativeGeometry({
      positions: new Float32Array(),
    });
    this.native.geometry.setDrawRange(0, 0);
    this.#batch = new NativeBatch(this.material.native, {
      reuseDeletedIds: true,
      perObjectFrustumCulled: true,
    });
    this.native.add(this.#batch);
    instanceBounds.set(this.native, () => this.syncResources());
  }
  get maxInstanceCount() {
    return this.#maxInstances;
  }
  get instanceCount() {
    return this.#batch.instanceCount;
  }
  get unusedVertexCount() {
    return this.#maxVertices - this.#nextVertex;
  }
  get unusedIndexCount() {
    return this.#maxIndices - this.#nextIndex;
  }
  get perObjectFrustumCulled() {
    return this.#batch.perObjectFrustumCulled;
  }
  set perObjectFrustumCulled(value: boolean) {
    this.#batch.perObjectFrustumCulled = value;
  }
  get sortObjects() {
    return this.#batch.sortMode !== "none";
  }
  set sortObjects(value: boolean) {
    this.#batch.sortMode = value ? "automatic" : "none";
  }

  #invalidate() {
    this.boundingBox = null;
    this.boundingSphere = null;
  }
  #slot(id: number) {
    const slot = this.#slots[id];
    if (!slot?.active) throw new RangeError("Unknown batch geometry handle.");
    return slot;
  }
  addGeometry(
    geometry: BufferGeometry,
    reservedVertexCount = -1,
    reservedIndexCount = -1,
  ): number {
    requireReadableFields(geometry);
    const g = geometry.native;
    const initialized = this.geometry.hasAttribute("position");
    checkShape(g, initialized ? !!this.geometry.index : undefined);
    const v = g.vertexCount,
      i = g.indices?.length ?? -1;
    const rv =
      reservedVertexCount === -1
        ? v
        : capacity(reservedVertexCount, this.unusedVertexCount);
    const ri =
      i < 0 || reservedIndexCount === -1
        ? i
        : capacity(reservedIndexCount, this.unusedIndexCount);
    const id = this.#shapes.next;
    if (
      rv < v ||
      ri < i ||
      rv > this.unusedVertexCount ||
      ri > this.unusedIndexCount ||
      id >= slotLimit
    )
      throw new RangeError(
        "Insufficient batch capacity for geometry and reservation.",
      );
    if (
      initialized &&
      (this.geometry.hasAttribute("normal") !== !!g.normals ||
        this.geometry.hasAttribute("uv") !== !!g.uvs ||
        this.geometry.hasAttribute("uv1") !== !!g.uvs1 ||
        this.geometry.hasAttribute("color") !== !!g.colors ||
        this.geometry.hasAttribute("tangent") !== !!g.tangents)
    )
      throw new TypeError("Batch geometry attributes must match.");
    const slot = {
      vertexStart: this.#nextVertex,
      vertexCount: v,
      reservedVertexCount: rv,
      indexStart: i < 0 ? -1 : this.#nextIndex,
      indexCount: i,
      reservedIndexCount: ri,
      start: i < 0 ? this.#nextVertex : this.#nextIndex,
      count: g.drawCount,
      active: true,
    };
    this.#batch.addGeometry(g, id);
    if (!initialized)
      allocate(this.geometry, g, this.#maxVertices, this.#maxIndices);
    pack(this.geometry, g, slot);
    this.#slots[id] = slot;
    this.#users[id] = 0;
    this.#shapes.take();
    this.#nextVertex += rv;
    this.#nextIndex += Math.max(0, ri);
    return id;
  }
  setGeometryAt(id: number, geometry: BufferGeometry): number {
    requireReadableFields(geometry);
    const slot = this.#slot(id),
      g = geometry.native;
    checkShape(g, !!this.geometry.index);
    const indices = g.indices?.length ?? -1;
    if (
      g.vertexCount > slot.reservedVertexCount ||
      indices > slot.reservedIndexCount
    )
      throw new RangeError("Replacement exceeds its reserved batch range.");
    const v =
        this.#vertices + (g.vertexCount - slot.vertexCount) * this.#users[id],
      i = this.#indices + (indices - slot.indexCount) * this.#users[id];
    footprint(v, i);
    this.#batch.setGeometryAt(id, g);
    this.#vertices = v;
    this.#indices = i;
    slot.vertexCount = g.vertexCount;
    slot.indexCount = indices;
    slot.count = g.drawCount;
    pack(this.geometry, g, slot);
    this.#invalidate();
    return id;
  }
  getGeometryRangeAt(id: number, target: Partial<BatchRange> = {}): BatchRange {
    const { active: _, ...range } = this.#slot(id);
    return Object.assign(target, range);
  }
  deleteGeometry(id: number): this {
    const slot = this.#slot(id);
    for (const instance of this.#batch.instanceIds())
      if (this.#batch.getGeometryIdAt(instance) === id)
        this.deleteInstance(instance);
    this.#batch.deleteGeometry(id);
    slot.active = false;
    this.#shapes.remove(id);
    return this;
  }
  addInstance(geometryId: number): number {
    const slot = this.#slot(geometryId),
      id = this.#instances.next;
    if (id >= this.maxInstanceCount)
      throw new RangeError("Batch instance capacity reached.");
    const v = this.#vertices + slot.vertexCount,
      i = this.#indices + Math.max(0, slot.indexCount);
    footprint(v, i);
    this.#batch.addInstance(geometryId, id);
    this.#instances.take();
    this.#users[geometryId]++;
    this.#vertices = v;
    this.#indices = i;
    this.#invalidate();
    return id;
  }
  deleteInstance(id: number): this {
    const geometryId = this.getGeometryIdAt(id),
      slot = this.#slots[geometryId];
    this.#batch.deleteInstance(id);
    this.#instances.remove(id);
    this.#users[geometryId]--;
    this.#vertices -= slot.vertexCount;
    this.#indices -= Math.max(0, slot.indexCount);
    this.#invalidate();
    return this;
  }
  getGeometryIdAt(id: number) {
    return this.#batch.getGeometryIdAt(id);
  }
  setGeometryIdAt(id: number, geometryId: number): this {
    const previous = this.getGeometryIdAt(id),
      before = this.#slots[previous],
      after = this.#slot(geometryId);
    const v = this.#vertices + after.vertexCount - before.vertexCount,
      i = this.#indices + after.indexCount - before.indexCount;
    footprint(v, i);
    this.#batch.setGeometryIdAt(id, geometryId);
    this.#users[previous]--;
    this.#users[geometryId]++;
    this.#vertices = v;
    this.#indices = i;
    this.#invalidate();
    return this;
  }
  setMatrixAt(id: number, matrix: Matrix4): this {
    const e = matrix.elements;
    if (
      e[3] !== 0 ||
      e[7] !== 0 ||
      e[11] !== 0 ||
      e[15] !== 1 ||
      !e.every((n) => Number.isFinite(Math.fround(n)))
    )
      throw new RangeError("Expected a finite affine batch matrix.");
    this.#batch.setMatrixAt(id, matrix);
    this.#invalidate();
    return this;
  }
  getMatrixAt(id: number, target: Matrix4) {
    return this.#batch.getMatrixAt(id, target);
  }
  setColorAt(id: number, color: Color): this {
    this.#batch.setColorAt(id, [
      Math.fround(color.r),
      Math.fround(color.g),
      Math.fround(color.b),
      1,
    ]);
    return this;
  }
  getColorAt(id: number, target: Color) {
    const [r, g, b] = this.#batch.getColorAt(id);
    return target.setRGB(r, g, b);
  }
  setVisibleAt(id: number, visible: boolean): this {
    this.#batch.setVisibleAt(id, visible);
    return this;
  }
  getVisibleAt(id: number) {
    return this.#batch.getVisibleAt(id);
  }
  getBoundingBoxAt(id: number, target: Box3) {
    this.#batch.getBoundingBoxAt(id, target);
    return target;
  }
  getBoundingSphereAt(id: number, target: Sphere) {
    this.#batch.getBoundingSphereAt(id, target);
    return target;
  }
  computeBoundingBox(): void {
    this.#batch.computeBoundingBox((this.boundingBox ??= new Box3()));
  }
  computeBoundingSphere(): void {
    this.#batch.computeBoundingSphere((this.boundingSphere ??= new Sphere()));
  }
  override intersectsFrustum(frustum: Frustum) {
    return this.instanceCount > 0 && frustum.intersectsObject(this);
  }
  setInstanceCount(count: number): this {
    capacity(count, slotLimit);
    const live = new Set(this.#batch.instanceIds());
    for (const id of live)
      if (id >= count)
        throw new RangeError("Cannot discard a live batch instance.");
    this.#instances.reset(Math.min(this.#instances.size, count), live);
    this.#maxInstances = count;
    return this;
  }
  setGeometrySize(vertices: number, indices: number): this {
    capacity(vertices, vertexLimit);
    capacity(indices, indexLimit);
    if (vertices < this.#nextVertex || indices < this.#nextIndex)
      throw new RangeError(
        "Cannot discard reserved batch spans. Optimize first.",
      );
    if (this.geometry.hasAttribute("position")) {
      const target = new BufferGeometry();
      allocate(target, this.geometry.native, vertices, indices);
      for (const id of this.#batch.geometryIds())
        pack(target, this.#batch.getGeometryAt(id)!, this.#slots[id]);
      this.geometry.dispose();
      this.geometry = target;
    }
    this.#maxVertices = vertices;
    this.#maxIndices = indices;
    return this;
  }
  optimize(): this {
    this.#nextVertex = this.#nextIndex = 0;
    const shapes = this.#batch
      .geometryIds()
      .sort((a, b) => this.#slots[a].vertexStart - this.#slots[b].vertexStart);
    for (const id of shapes) {
      const slot = this.#slots[id];
      slot.vertexStart = this.#nextVertex;
      this.#nextVertex += slot.reservedVertexCount;
      if (slot.indexCount >= 0) {
        slot.indexStart = this.#nextIndex;
        this.#nextIndex += slot.reservedIndexCount;
      }
      slot.start = slot.indexCount < 0 ? slot.vertexStart : slot.indexStart;
      pack(this.geometry, this.#batch.getGeometryAt(id)!, slot);
    }
    return this;
  }
  override syncResources(): void {
    checkMaterial(this.material);
    const draw = this.#batch;
    draw.material = this.native.material = this.material.native;
    draw.layers = this.native.layers;
    draw.frustumCulled = this.frustumCulled;
    draw.castShadow = this.castShadow;
    draw.receiveShadow = this.receiveShadow;
    draw.renderOrder = this.renderOrder;
  }
  override raycast(raycaster: Raycaster, hits: Intersection[]): void {
    this.syncResources();
    raycastMesh(this, raycaster, hits, this.#batch);
  }
  protected override writeResources(
    object: Record<string, unknown>,
    tables: ResourceTables,
  ): void {
    super.writeResources(object, tables);
    const live = new Set(this.#batch.instanceIds());
    const data = batchTextureTables(this.#batch, this.maxInstanceCount, live);
    for (const texture of data.textures)
      tables.textures[String(texture.uuid)] = texture;
    for (const image of data.images) tables.images[String(image.uuid)] = image;
    const instanceInfo = Array.from(
      { length: this.#instances.size },
      (_, id) =>
        live.has(id)
          ? {
              active: true,
              visible: this.getVisibleAt(id),
              geometryIndex: this.getGeometryIdAt(id),
            }
          : { active: false, visible: false, geometryIndex: -1 },
    );
    Object.assign(object, data.fields, {
      perObjectFrustumCulled: this.perObjectFrustumCulled,
      sortObjects: this.sortObjects,
      geometryInfo: this.#slots.map((slot) => ({ ...slot })),
      instanceInfo,
      availableInstanceIds: instanceInfo.flatMap((i, id) =>
        i.active ? [] : [id],
      ),
      availableGeometryIds: this.#slots.flatMap((s, id) =>
        s.active ? [] : [id],
      ),
      nextIndexStart:
        this.geometry.index || !this.geometry.hasAttribute("position")
          ? this.#nextIndex
          : -2,
      nextVertexStart: this.#nextVertex,
      geometryCount: this.#slots.length,
      maxInstanceCount: this.maxInstanceCount,
      maxVertexCount: this.#maxVertices,
      maxIndexCount: this.#maxIndices,
      geometryInitialized: this.geometry.hasAttribute("position"),
    });
  }
  #restore(
    batch: NativeBatch<Material>,
    slots: BatchSlot[],
    instanceSlots: number,
  ) {
    this.native.remove(this.#batch);
    this.#batch.dispose();
    this.#batch = batch;
    this.native.add(batch);
    this.#slots = slots;
    this.#shapes.reset(slots.length, new Set(batch.geometryIds()));
    this.#instances.reset(instanceSlots, new Set(batch.instanceIds()));
    this.#users = slots.map(() => 0);
    this.#vertices = this.#indices = 0;
    for (const id of batch.instanceIds()) {
      const shape = batch.getGeometryIdAt(id);
      this.#users[shape]++;
      this.#vertices += slots[shape].vertexCount;
      this.#indices += Math.max(0, slots[shape].indexCount);
    }
    this.#invalidate();
  }
  /** Restore an ObjectLoader record, with independent editable shape storage. */
  static fromBatch<M extends Surface>(
    input: BatchInput,
    material: M,
  ): BatchedMesh<M> {
    checkMaterial(material);
    const d = readBatch(input, material.native);
    const result = new BatchedMesh(
      d.instances,
      d.vertices,
      d.indices,
      material,
    );
    result.#restore(d.batch, d.slots, d.instanceSlots);
    try {
      result.#nextVertex = d.nextVertex;
      result.#nextIndex = d.nextIndex;
      if (input.source.vertexCount) {
        allocate(result.geometry, input.source, d.vertices, d.indices);
        for (const id of d.batch.geometryIds())
          pack(result.geometry, d.batch.getGeometryAt(id)!, d.slots[id]);
      }
      return result;
    } catch (error) {
      result.dispose();
      throw error;
    }
  }
  override copy(source: BatchedMesh<M>, recursive = true): this {
    if (source === this) return this;
    const before = this.geometry;
    super.copy(source, recursive);
    this.geometry = source.geometry.clone();
    before.dispose();
    this.#maxInstances = source.maxInstanceCount;
    this.#maxVertices = source.#maxVertices;
    this.#maxIndices = source.#maxIndices;
    this.#nextVertex = source.#nextVertex;
    this.#nextIndex = source.#nextIndex;
    const batch = new NativeBatch(this.material.native, {
      reuseDeletedIds: true,
      sortMode: source.#batch.sortMode,
      perObjectFrustumCulled: source.perObjectFrustumCulled,
    });
    const matrix = new Matrix4();
    for (const id of source.#batch.geometryIds())
      batch.addGeometry(source.#batch.getGeometryAt(id)!, id);
    for (const id of source.#batch.instanceIds()) {
      batch.addInstance(source.getGeometryIdAt(id), id);
      batch.setMatrixAt(id, source.getMatrixAt(id, matrix));
      batch.setVisibleAt(id, source.getVisibleAt(id));
      if (source.#batch.instanceColorsAllocated)
        batch.setColorAt(id, source.#batch.getColorAt(id));
    }
    this.#restore(
      batch,
      source.#slots.map((s) => ({ ...s })),
      source.#instances.size,
    );
    this.boundingBox = source.boundingBox?.clone() ?? null;
    this.boundingSphere = source.boundingSphere?.clone() ?? null;
    this.syncResources();
    return this;
  }
  override clone(recursive = true): this {
    const Constructor = this.constructor as new (
      instances: number,
      vertices: number,
      indices: number,
      material: M,
    ) => this;
    return new Constructor(
      this.maxInstanceCount,
      this.#maxVertices,
      this.#maxIndices,
      this.material,
    ).copy(this, recursive);
  }
  /** Release generated geometry, view buffers and poses. Material and source geometries are borrowed. */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    instanceBounds.delete(this.native);
    this.#batch.dispose();
    this.geometry.dispose();
    this.native.geometry.dispose();
    this.native.dispose();
    this.dispatchEvent({ type: "dispose" });
  }
}
