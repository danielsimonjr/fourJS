import {
  BufferGeometry,
  BufferAttribute,
  mergeGeometries,
  transformGeometry,
  type GeometryIndexArray,
} from "@fourjs/geometry";
import type {
  Material,
  NodeMaterial,
  ShaderGraphBuilder,
} from "@fourjs/materials";
import {
  Box3,
  Frustum,
  Matrix4,
  Sphere,
  Vector3,
  type ColorRGBA,
} from "@fourjs/math";
import type { Camera, Viewport } from "@fourjs/scene";
import type { RenderItem } from "./render-list.js";
import { Renderable, type RenderableOptions } from "./renderable.js";

/** Instance ordering within one draw. Automatic uses material transparency. */
export type BatchSortMode =
  "none" | "automatic" | "front-to-back" | "back-to-front";
/** Shared material state and instance sorting for a persistent batch. */
export interface BatchedMeshOptions extends RenderableOptions {
  /** Allow the caller to reassign a vacant numeric ID. Automatic IDs still increase. */
  readonly reuseDeletedIds?: boolean;
  readonly sortMode?: BatchSortMode;
  readonly perObjectFrustumCulled?: boolean;
}

const colorAttribute = "fourBatchColor",
  indexAttribute = "fourBatchIndex",
  drawAttribute = "fourBatchDraw",
  tangentAttribute = "fourBatchTangent";

/** Read the instance RGBA multiplier, stable uint32 handle, visible draw ordinal and row-vector batch tangent of a BatchedMesh draw. */
export function shaderBatchInputs(builder: ShaderGraphBuilder) {
  const color = builder.customAttribute(colorAttribute, "vec4");
  const index = (name: string) => {
    const words = builder.unary("round", builder.customAttribute(name, "vec2"));
    const low = builder.packed("toUint", words.swizzle("x"));
    const high = builder.packed("toUint", words.swizzle("y"));
    return low.bitOr(high.shiftLeft(builder.integer("uint", 16)));
  };
  return {
    color,
    index: index(indexAttribute),
    drawIndex: index(drawAttribute),
    tangent: builder.customAttribute(tangentAttribute, "vec3"),
  };
}

interface SortEntry {
  readonly index: number;
  readonly z: number;
  readonly start: number;
  readonly count: number;
}
type SortCallback = (entries: SortEntry[], camera: Camera) => void;

interface Instance {
  id: number;
  geometryId: number;
  matrix: Matrix4;
  baked: BufferGeometry;
  color?: ColorRGBA;
  visible: boolean;
  start: number;
  count: number;
  offset: number;
  depth: number;
}
// r187's batching shader postmultiplies the authored tangent by the three matrix columns.
function writeShaderTangents(
  instance: Instance,
  source: BufferGeometry,
  output: BufferAttribute,
) {
  const m = instance.matrix.elements;
  for (let v = 0; v < source.vertexCount; v++) {
    const at = (instance.offset + v) * 3;
    const tangent = source.tangents;
    if (!tangent) {
      output.array.set([1, 0, 0], at);
      continue;
    }
    const x = tangent[v * 4],
      y = tangent[v * 4 + 1],
      z = tangent[v * 4 + 2];
    output.array[at] = m[0] * x + m[1] * y + m[2] * z;
    output.array[at + 1] = m[4] * x + m[5] * y + m[6] * z;
    output.array[at + 2] = m[8] * x + m[9] * y + m[10] * z;
  }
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
function validateId(id: number, next: number, reusable: boolean) {
  if (!Number.isSafeInteger(id) || id < (reusable ? 0 : next))
    throw new RangeError("Batch IDs must advance monotonically.");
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
  readonly #reuseDeletedIds: boolean;
  #nextGeometry = 0;
  #nextInstance = 0;
  #layoutDirty = false;
  #instanceColorsAllocated = false;
  #sourceColors = false;
  #sourceMaterial: Material | null = null;
  #shaderColor = false;
  #shaderIndex = false;
  #shaderDraw = false;
  #shaderTangent = false;
  #rangeRevision = 0;
  #poseRevision = 0;
  #packedRevision = 0;
  #sortMode: BatchSortMode = "automatic";
  #customSort: SortCallback | null = null;
  readonly #shapeBounds = new WeakMap<
    BufferGeometry,
    { version: number; box: Box3; sphere: Sphere }
  >();
  #disposed = false;
  readonly #modelView = new Matrix4();
  readonly #clip = new Matrix4();
  readonly #frustum = new Frustum();
  /** Culls individual transformed shapes against the active camera before packing draw indices. */
  perObjectFrustumCulled: boolean;
  constructor(material: M, options: BatchedMeshOptions = {}) {
    super(emptyGeometry(), material, options);
    this.#reuseDeletedIds = options.reuseDeletedIds ?? false;
    this.perObjectFrustumCulled = options.perObjectFrustumCulled ?? false;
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
  /** Live instance handles, including hidden entries; deleted handles are omitted. */
  instanceIds(): MapIterator<number> {
    return this.#instances.keys();
  }
  /** Live geometry handles in ascending ID order; deleted handles are omitted. */
  geometryIds(): number[] {
    return [...this.#shapes.keys()].sort((a, b) => a - b);
  }
  /** Returns a registered shape snapshot for copying, or `undefined` once its ID is deleted. */
  getGeometryAt(id: number): BufferGeometry | undefined {
    return this.#shapes.get(id);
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
  /** Reorders visible instance ranges for each camera. Depth is positive
   * in front of the eye. The callback must retain each entry exactly once. */
  setCustomSort(callback: SortCallback | null): this {
    this.#customSort = callback;
    this.#rangeRevision++;
    return this;
  }

  /** Copies a rigid shape and returns its persistent geometry ID. */
  addGeometry(source: BufferGeometry, id = this.#nextGeometry): number {
    validateId(
      id,
      this.#nextGeometry,
      this.#reuseDeletedIds && !this.#shapes.has(id),
    );
    const snapshot = this.#snapshot(source);
    this.#nextGeometry = Math.max(this.#nextGeometry, id + 1);
    this.#shapes.set(id, snapshot);
    return id;
  }

  #snapshot(source: BufferGeometry): BufferGeometry {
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
    return source.clone();
  }

  /** Replaces this shape for all its instances, retaining their transforms,
   * tints and visibility. As with setGeometryIdAt, ranges reset to full. */
  setGeometryAt(id: number, source: BufferGeometry): number {
    const previous = requireHandle(this.#shapes, id, "geometry");
    const snapshot = this.#snapshot(source);
    const staged = new Map<Instance, BufferGeometry>();
    try {
      for (const i of this.#instances.values())
        if (i.geometryId === id)
          staged.set(i, transformGeometry(snapshot, i.matrix));
    } catch (error) {
      snapshot.dispose();
      for (const baked of staged.values()) baked.dispose();
      throw error;
    }
    this.#shapes.set(id, snapshot);
    for (const [i, baked] of staged) {
      i.baked.dispose();
      i.baked = baked;
      i.start = 0;
      i.count = baked.drawCount;
    }
    previous.dispose();
    this.#layoutDirty = true;
    return id;
  }

  #bounds(id: number) {
    const g = requireHandle(this.#shapes, id, "geometry");
    const cached = this.#shapeBounds.get(g);
    if (cached && cached.version === g.version) return cached;
    const box = new Box3().makeEmpty(),
      sphere = new Sphere(),
      point = new Vector3();
    const vertex = (i: number) =>
      point.fromArray(g.positions, 3 * (g.indices?.[i] ?? i));
    for (let i = 0; i < g.drawCount; i++) box.expandByPoint(vertex(i));
    box.getCenter(sphere.center);
    let radiusSq = 0;
    for (let i = 0; i < g.drawCount; i++)
      radiusSq = Math.max(radiusSq, sphere.center.distanceToSquared(vertex(i)));
    sphere.radius = Math.sqrt(radiusSq);
    const bounds = { version: g.version, box, sphere };
    this.#shapeBounds.set(g, bounds);
    return bounds;
  }

  /** Copies the local box of the vertices referenced by a registered shape. */
  getBoundingBoxAt(id: number, target: Box3): Box3 {
    return target.copy(this.#bounds(id).box);
  }
  /** Copies the local bounding sphere centered on the shape's local box. */
  getBoundingSphereAt(id: number, target: Sphere): Sphere {
    return target.copy(this.#bounds(id).sphere);
  }
  /** Encloses every live instance in batch space, including hidden ones. */
  computeBoundingBox(target = new Box3()): Box3 {
    const box = new Box3();
    target.makeEmpty();
    for (const i of this.#instances.values())
      target.union(
        this.getBoundingBoxAt(i.geometryId, box).applyMatrix4(i.matrix),
      );
    return target;
  }
  /** Merges live instance spheres, including hidden instances, in batch space. */
  computeBoundingSphere(target = new Sphere()): Sphere {
    const sphere = new Sphere();
    target.makeEmpty();
    for (const i of this.#instances.values())
      target.union(
        this.getBoundingSphereAt(i.geometryId, sphere).applyMatrix4(i.matrix),
      );
    return target;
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
  addInstance(geometryId: number, id = this.#nextInstance): number {
    validateId(
      id,
      this.#nextInstance,
      this.#reuseDeletedIds && !this.#instances.has(id),
    );
    const source = requireHandle(this.#shapes, geometryId, "geometry");
    const baked = source.clone();
    this.#nextInstance = Math.max(this.#nextInstance, id + 1);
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
  /** Visits active, visible instance source ranges and their local transforms in insertion order.
   * Geometry and matrices are borrowed for the duration of the callback. */
  visitInstances(
    visit: (
      id: number,
      geometry: BufferGeometry,
      matrix: Matrix4,
      start: number,
      count: number,
    ) => void,
  ): void {
    for (const i of this.#instances.values())
      if (i.visible && i.count)
        visit(
          i.id,
          this.#shapes.get(i.geometryId)!,
          i.matrix,
          i.start,
          i.count,
        );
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
      const tangent = packed.getAttribute(tangentAttribute);
      if (this.#shaderTangent && tangent) {
        writeShaderTangents(
          instance,
          this.#shapes.get(instance.geometryId)!,
          tangent,
        );
        tangent.markDirty();
      }
      packed.markDirty();
      for (const record of this.#views.values()) record.geometry.markDirty();
    }
  }
  /** Whether any instance colour slot was authored, including an all-white table. */
  get instanceColorsAllocated(): boolean {
    return this.#instanceColorsAllocated;
  }
  /** Records that a per-instance colour table exists after import or the first setColorAt. */
  markInstanceColorsAllocated(): void {
    this.#instanceColorsAllocated = true;
  }
  /** Assigns the linear RGBA multiplier applied to this instance's vertex colors. */
  setColorAt(id: number, color: Readonly<ColorRGBA>): void {
    if (!color.every(Number.isFinite))
      throw new RangeError("Batch color must be finite.");
    requireHandle(this.#instances, id, "instance").color = [...color];
    this.#instanceColorsAllocated = true;
    this.#layoutDirty = true;
  }
  /** Copies the linear instance color multiplier, which defaults to opaque white. */
  getColorAt(id: number): ColorRGBA {
    return [
      ...(requireHandle(this.#instances, id, "instance").color ?? [1, 1, 1, 1]),
    ];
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
    geometry: BufferGeometry,
  ): GeometryIndexArray {
    const vertices = geometry.vertexCount;
    const ordinals = this.#shaderDraw ? new Float32Array(vertices * 2) : null;
    const count = instances.reduce((n, i) => n + (i.visible ? i.count : 0), 0);
    const indices =
      vertices <= 65536 ? new Uint16Array(count) : new Uint32Array(count);
    let at = 0,
      ordinal = 0;
    for (const i of instances)
      if (i.visible && i.count) {
        if (ordinals) {
          const end = i.offset + i.baked.vertexCount;
          for (let v = i.offset; v < end; v++) {
            ordinals[v * 2] = ordinal & 0xffff;
            ordinals[v * 2 + 1] = ordinal >>> 16;
          }
          ordinal++;
        }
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
    if (ordinals)
      geometry.setAttribute(drawAttribute, new BufferAttribute(ordinals, 2));
    return indices;
  }
  /** Returns the batch's visible geometry in insertion order for camera-independent consumers. */
  override get geometry(): BufferGeometry {
    if (this.material !== this.#sourceMaterial) {
      const inputs = (
        this.material as Material & Partial<Pick<NodeMaterial, "reflection">>
      ).reflection?.customAttributes;
      const color =
        inputs?.some((input) => input.name === colorAttribute) ?? false;
      const index =
        inputs?.some((input) => input.name === indexAttribute) ?? false;
      const draw =
        inputs?.some((input) => input.name === drawAttribute) ?? false;
      const tangent =
        inputs?.some((input) => input.name === tangentAttribute) ?? false;
      this.#layoutDirty ||=
        color !== this.#shaderColor ||
        index !== this.#shaderIndex ||
        draw !== this.#shaderDraw ||
        tangent !== this.#shaderTangent;
      this.#shaderTangent = tangent;
      this.#shaderColor = color;
      this.#shaderIndex = index;
      this.#shaderDraw = draw;
      this.#sourceMaterial = this.material;
    }
    const sourceColors =
      "vertexColors" in this.material && this.material.vertexColors === true;
    if (
      this.#layoutDirty ||
      (super.geometry.instanceTinted && sourceColors !== this.#sourceColors)
    ) {
      this.#sourceColors = sourceColors;
      const entries = Array.from(this.#instances.values());
      const packed = entries.length
        ? mergeGeometries(entries.map((i) => i.baked))
        : emptyGeometry();
      if (!this.#shaderColor && entries.some((entry) => entry.color)) {
        const colors =
          (sourceColors ? packed.colors : undefined) ??
          new Float32Array(packed.vertexCount * 4).fill(1);
        let vertex = 0;
        for (const entry of entries) {
          if (entry.color)
            for (let i = 0; i < entry.baked.vertexCount; i++)
              for (let k = 0; k < 4; k++)
                colors[4 * (i + vertex) + k] *= entry.color[k];
          vertex += entry.baked.vertexCount;
        }
        packed.colors = colors;
        packed.instanceTinted = true;
      }
      const shaderColors = this.#shaderColor
        ? new Float32Array(packed.vertexCount * 4)
        : null;
      const shaderIndices = this.#shaderIndex
        ? new Float32Array(packed.vertexCount * 2)
        : null;
      const shaderTangents = this.#shaderTangent
        ? new BufferAttribute(new Float32Array(packed.vertexCount * 3), 3)
        : null;
      let offset = 0;
      for (const entry of entries) {
        entry.offset = offset;
        if (shaderTangents)
          writeShaderTangents(
            entry,
            this.#shapes.get(entry.geometryId)!,
            shaderTangents,
          );
        if (shaderColors || shaderIndices) {
          const color = entry.color ?? [1, 1, 1, 1];
          const low = entry.id & 0xffff,
            high = entry.id >>> 16;
          for (let v = offset; v < offset + entry.baked.vertexCount; v++) {
            if (shaderColors) shaderColors.set(color, v * 4);
            if (shaderIndices) {
              shaderIndices[v * 2] = low;
              shaderIndices[v * 2 + 1] = high;
            }
          }
        }
        offset += entry.baked.vertexCount;
      }
      if (shaderTangents) packed.setAttribute(tangentAttribute, shaderTangents);
      if (shaderColors)
        packed.setAttribute(
          colorAttribute,
          new BufferAttribute(shaderColors, 4),
        );
      if (shaderIndices)
        packed.setAttribute(
          indexAttribute,
          new BufferAttribute(shaderIndices, 2),
        );
      packed.indices = this.#indices(entries, packed);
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
        super.geometry,
      );
      this.#packedRevision = this.#rangeRevision;
    }
    return super.geometry;
  }
  #forView(camera: Camera, world: Matrix4): BufferGeometry {
    const packed = super.geometry;
    if (
      (!this.perObjectFrustumCulled && this.sortMode === "none") ||
      !packed.drawCount
    )
      return packed;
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
      !this.perObjectFrustumCulled &&
      !this.#customSort &&
      record &&
      record.pose === this.#poseRevision &&
      record.revision === this.#rangeRevision &&
      record.axis[0] === x &&
      record.axis[1] === y &&
      record.axis[2] === z
    )
      return record.geometry;
    if (this.perObjectFrustumCulled)
      this.#frustum.setFromViewProjection(
        this.#clip.multiplyMatrices(camera.projectionMatrix, this.#modelView),
        camera.projectionDepthRange,
      );
    const entries = Array.from(this.#instances.values()).filter((i) => {
      if (!i.visible || !i.count) return false;
      if (!this.perObjectFrustumCulled) return true;
      const bound = i.baked.computeBounds();
      return this.#frustum.intersectsSphere(bound.center, bound.radius);
    });
    for (const i of entries) {
      const center = i.baked.computeBounds().center;
      i.depth = -(center.x * x + center.y * y + center.z * z);
    }
    if (this.sortMode !== "none" && this.#customSort) {
      // A user sort may depend on camera translation or application state.
      // Never reorder the canonical instance table or reuse a previous order.
      const localFromView = this.#modelView.clone();
      const invertible = localFromView.determinant() !== 0;
      if (invertible) localFromView.invert();
      const eye = new Vector3().setFromMatrixPosition(localFromView);
      const forward = new Vector3(0, 0, -1).transformDirection(localFromView);
      const center = new Vector3();
      const items = entries.map((i) => ({
        index: i.id,
        start: i.start,
        count: i.count,
        z: invertible
          ? center
              .copy(this.#bounds(i.geometryId).sphere.center)
              .applyMatrix4(i.matrix)
              .sub(eye)
              .dot(forward)
          : i.depth * direction - e[14],
      }));
      const remaining = new Map(
        items.map((entry, index) => [entry, entries[index]]),
      );
      this.#customSort(items, camera);
      if (items.length !== entries.length)
        throw new RangeError("Batch sort removed or inserted entries.");
      for (const [k, item] of items.entries()) {
        const instance = remaining.get(item);
        if (!instance)
          throw new RangeError("Batch sort must keep every entry once.");
        entries[k] = instance;
        remaining.delete(item);
      }
    } else if (this.sortMode !== "none")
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
      for (const [name, attribute] of packed.attributes?.entries() ?? [])
        geometry.setAttribute(name, attribute);
      geometry.instanceTinted = packed.instanceTinted;
      record = { geometry, order: [], revision: -1, pose: -1, axis: [0, 0, 0] };
      this.#views.set(camera, record);
    }
    if (
      record.revision !== this.#rangeRevision ||
      record.order.length !== entries.length ||
      entries.some((i, n) => i.id !== record.order[n])
    ) {
      record.geometry.indices = this.#indices(entries, record.geometry);
      record.order = entries.map((i) => i.id);
      record.revision = this.#rangeRevision;
    }
    record.pose = this.perObjectFrustumCulled ? -1 : this.#poseRevision;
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
    this.#customSort = null;
    this.#instances.clear();
    this.#views.clear();
    super.geometry.dispose();
    this.#layoutDirty = false;
    this.#packedRevision = this.#rangeRevision;
    this.#disposed = true;
  }
}
