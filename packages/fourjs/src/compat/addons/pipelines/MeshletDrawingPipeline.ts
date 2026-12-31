import { buildMeshletLODs, type MeshletLODs } from "@fourjs/geometry";
import {
  Frustum,
  Matrix4 as NativeMatrix4,
  Vector3 as NativeVector3,
} from "@fourjs/math";
import { copyCameraProjection, resolveWorldTransform } from "@fourjs/scene";
import { MeshletDraw } from "../../../meshlet-draw.js";
import {
  MeshBasicMaterial,
  type MeshBasicMaterialParameters,
} from "../../basic.js";
import type { Camera } from "../../cameras.js";
import { BufferGeometry } from "../../geometry.js";
import { Vector3 } from "../../math.js";
import { Mesh } from "../../mesh.js";
import type { Object3D } from "../../object3d.js";

/** Cached vertex attribute metadata for meshlet batching. */
export interface CachedMeshletAttributes {
  readonly vertexCount: number;
  readonly indexCount: number;
  readonly hasNormals: boolean;
  readonly hasUvs: boolean;
}

/** Hierarchical depth occlusion state for meshlet culling. */
export interface MeshletOcclusionState {
  readonly width: number;
  readonly height: number;
  readonly pyramid: Float32Array;
}

/** Camera view state tracked by {@link MeshletDrawingPipeline}. */
export interface MeshletPipelineView {
  camera: Camera;
  viewportHeight: number;
  readonly frustum: Frustum;
  readonly clipMatrix: NativeMatrix4;
  visibleMeshlets: number;
}

/** Geometry pulling context describing packed meshlet ranges. */
export interface PulledMeshletContext {
  readonly levelCount: number;
  readonly clusterCount: number;
  readonly vertexCount: number;
}

/** Options for {@link MeshletDrawingPipeline}. */
export interface MeshletDrawingPipelineOptions {
  readonly maxInstances?: number;
  readonly maxPixelError?: number;
  readonly cullBackfaces?: boolean;
}

/** Inspects and caches vertex attribute counts for a compat {@link BufferGeometry}. */
export function cacheAttributes(
  geometry: BufferGeometry,
): CachedMeshletAttributes {
  const native = geometry.native;
  return {
    vertexCount: native.vertexCount,
    indexCount: native.indices?.length ?? native.vertexCount,
    hasNormals: Boolean(native.normals),
    hasUvs: Boolean(native.uvs),
  };
}

/** Creates a default compat material for rendering meshlet batches. */
export function createDrawMaterial(
  options: MeshBasicMaterialParameters = {},
): MeshBasicMaterial {
  return new MeshBasicMaterial(options);
}

/** Creates a wireframe-capable debug material for visualizing meshlet clusters. */
export function createDebugMaterial(
  options: MeshBasicMaterialParameters = { color: 0x00ff88, wireframe: true },
): MeshBasicMaterial {
  return new MeshBasicMaterial({
    color: options.color ?? 0x00ff88,
    wireframe: options.wireframe ?? true,
  });
}

/** Allocates a flat depth-pyramid occlusion buffer for conservative meshlet culling. */
export function createOcclusion(
  width = 256,
  height = 256,
): MeshletOcclusionState {
  const w = Math.max(1, Math.floor(width));
  const h = Math.max(1, Math.floor(height));
  return {
    width: w,
    height: h,
    pyramid: new Float32Array(w * h).fill(1),
  };
}

/**
 * Meshlet draw batch backed by native `@fourjs/geometry` {@link buildMeshletLODs}
 * and `fourJS` {@link MeshletDraw}.
 */
export class MeshletBatch {
  readonly geometry: BufferGeometry;
  readonly material: MeshBasicMaterial;
  readonly lods: MeshletLODs;
  readonly #draw: MeshletDraw<MeshBasicMaterial["native"]>;
  readonly #instances = new Map<number, Object3D>();
  readonly #geometries: BufferGeometry[] = [];
  readonly #history = new Map<number, NativeMatrix4>();
  #argsStride = 5;
  #lastView: MeshletPipelineView | null = null;

  constructor(geometry: BufferGeometry, material?: MeshBasicMaterial) {
    this.geometry = geometry;
    this.material = material ?? createDrawMaterial();
    this.lods = buildMeshletLODs(geometry.native);
    this.#draw = new MeshletDraw(this.lods, this.material.native);
    this.#geometries.push(geometry);
  }

  /** Number of visible meshlet clusters retained after the last camera update. */
  get visibleCount(): number {
    return this.#draw.visibleCount;
  }

  /** Selected LOD level index from the last camera update. */
  get level(): number {
    return this.#draw.level;
  }

  /** Records additional compat geometries associated with this batch. */
  writeGeometries(geometries: readonly BufferGeometry[]): number {
    for (const g of geometries) {
      g.native.computeBounds();
      this.#geometries.push(g);
    }
    return this.#geometries.length;
  }

  /** Writes an instance entry at `slot` for indirect draw tracking. */
  write(slot: number, object: Object3D): void {
    this.#instances.set(slot, object);
  }

  /** Relocates an instance slot to a new index while keeping its history entry. */
  relocate(fromSlot: number, toSlot: number): void {
    const entry = this.#instances.get(fromSlot);
    if (entry) {
      this.#instances.delete(fromSlot);
      this.#instances.set(toSlot, entry);
    }
    const prev = this.#history.get(fromSlot);
    if (prev) {
      this.#history.delete(fromSlot);
      this.#history.set(toSlot, prev);
    }
  }

  /** Snapshots current instance transforms for temporal occlusion/reprojection. */
  copyHistory(): void {
    this.#history.clear();
    for (const [slot, obj] of this.#instances) {
      obj.updateMatrixWorld();
      this.#history.set(slot, resolveWorldTransform(obj.native).clone());
    }
  }

  /** Returns the indirect-draw arguments offset (in u32 words) for an instance slot. */
  getArgsOffset(slot: number): number {
    return Math.max(0, Math.floor(slot)) * this.#argsStride;
  }

  /** Returns pre-draw compute pass descriptors (empty on the CPU-compacted path). */
  getComputeNodesBefore(): readonly unknown[] {
    return [];
  }

  /** Returns the compat geometry used for pulled meshlet draws. */
  createPulledGeometry(): BufferGeometry {
    return this.geometry;
  }

  /** Describes the vertex and meshlet cluster counts packed for this batch. */
  createPulledContext(): PulledMeshletContext {
    const clusterCount = this.lods.levels.reduce(
      (sum, level) => sum + level.clusters.length,
      0,
    );
    return {
      levelCount: this.lods.levels.length,
      clusterCount,
      vertexCount: this.lods.geometry.vertexCount,
    };
  }

  /** Creates a compat {@link Mesh} sharing this batch's geometry and material. */
  createPulledMesh(material: MeshBasicMaterial = this.material): Mesh {
    return new Mesh(this.geometry, material);
  }

  /** Creates a depth-prepass compat {@link Mesh} for occlusion rendering. */
  createDepthMesh(): Mesh {
    return new Mesh(this.geometry, createDrawMaterial({ color: 0x000000 }));
  }

  /** Binds a pipeline view before updating meshlet visibility. */
  setupDraw(view: MeshletPipelineView): void {
    this.#lastView = view;
  }

  /** Selects screen-error LOD and compacts visible meshlet indices for the camera. */
  update(
    camera: Camera = this.#lastView?.camera as Camera,
    viewportHeight = this.#lastView?.viewportHeight ?? 512,
    options?: { maxPixelError?: number; cullBackfaces?: boolean },
  ): void {
    this.#draw.update(camera.native, viewportHeight, options);
    if (this.#lastView)
      this.#lastView.visibleMeshlets = this.#draw.visibleCount;
  }

  /** Releases the underlying native meshlet draw buffer. */
  dispose(): void {
    this.#draw.dispose();
    this.#instances.clear();
    this.#history.clear();
    this.#geometries.length = 0;
  }
}

/**
 * Meshlet culling and LOD drawing pipeline backed by native `fourJS`
 * {@link MeshletDraw} and `@fourjs/geometry` {@link buildMeshletLODs}.
 */
export class MeshletDrawingPipeline {
  readonly #maxInstances: number;
  readonly #maxPixelError: number;
  readonly #cullBackfaces: boolean;
  readonly #batches = new Set<MeshletBatch>();
  readonly #renderItems: Object3D[] = [];

  constructor(options: MeshletDrawingPipelineOptions = {}) {
    this.#maxInstances = options.maxInstances ?? 1024;
    this.#maxPixelError = options.maxPixelError ?? 1;
    this.#cullBackfaces = options.cullBackfaces ?? true;
  }

  /** Maximum number of instances managed by this pipeline. */
  maxInstances(): number {
    return this.#maxInstances;
  }

  /** Prepares asynchronous pipeline resources. */
  async prepareAsync(): Promise<void> {
    await Promise.resolve();
  }

  /** Begins a frame of meshlet culling and draw preparation. */
  begin(): void {
    this.#renderItems.length = 0;
  }

  /** Starts collecting render items for the current render list. */
  beginRenderList(): void {
    this.#renderItems.length = 0;
  }

  /** Appends a compat renderable item into the active render list. */
  pushRenderItem(object: Object3D): void {
    this.#renderItems.push(object);
  }

  /** Finalizes the active render list. */
  finishRenderList(): readonly Object3D[] {
    return [...this.#renderItems];
  }

  /** Creates and registers a {@link MeshletBatch} for the given geometry. */
  createBatch(
    geometry: BufferGeometry,
    material?: MeshBasicMaterial,
  ): MeshletBatch {
    const batch = new MeshletBatch(geometry, material);
    this.#batches.add(batch);
    return batch;
  }

  /** Creates a camera view state with precomputed frustum planes. */
  createView(camera: Camera, viewportHeight = 512): MeshletPipelineView {
    const view: MeshletPipelineView = {
      camera,
      viewportHeight,
      frustum: new Frustum(),
      clipMatrix: new NativeMatrix4(),
      visibleMeshlets: 0,
    };
    this.updateView(view, camera, viewportHeight);
    return view;
  }

  /** Recomputes view frustum planes and updates registered batches for the view. */
  updateView(
    view: MeshletPipelineView,
    camera: Camera = view.camera,
    viewportHeight = view.viewportHeight,
  ): void {
    view.camera = camera;
    view.viewportHeight = viewportHeight;
    const nativeCam = camera.native;
    nativeCam.updateViewMatrix();
    copyCameraProjection(nativeCam, view.clipMatrix, "negative-one-to-one");
    view.clipMatrix.multiply(nativeCam.viewMatrix);
    view.frustum.setFromViewProjection(view.clipMatrix, "negative-one-to-one");
    let visible = 0;
    for (const batch of this.#batches) {
      batch.setupDraw(view);
      batch.update(camera, viewportHeight, {
        maxPixelError: this.#maxPixelError,
        cullBackfaces: this.#cullBackfaces,
      });
      visible += batch.visibleCount;
    }
    view.visibleMeshlets = visible;
  }

  /** Tests whether an object's world position/bounds fall outside the camera frustum. */
  isCulled(object: Object3D, camera: Camera): boolean {
    const view = this.createView(camera);
    object.updateMatrixWorld();
    const world = resolveWorldTransform(object.native);
    const pos = new NativeVector3().setFromMatrixPosition(world);
    const radius =
      object instanceof Mesh && object.geometry instanceof BufferGeometry
        ? object.geometry.native.bounds.radius || 1
        : 1;
    return !view.frustum.intersectsSphere(pos, radius);
  }

  /** Projects a world-space point into normalized device coordinates for `camera`. */
  project(point: Vector3, camera: Camera): Vector3 {
    const view = this.createView(camera);
    const m = view.clipMatrix.elements;
    const x = point.x;
    const y = point.y;
    const z = point.z;
    const w = m[3] * x + m[7] * y + m[11] * z + m[15];
    const invW = Math.abs(w) > 1e-12 ? 1 / w : 1;
    return new Vector3(
      (m[0] * x + m[4] * y + m[8] * z + m[12]) * invW,
      (m[1] * x + m[5] * y + m[9] * z + m[13]) * invW,
      (m[2] * x + m[6] * y + m[10] * z + m[14]) * invW,
    );
  }

  /** Disposes every registered meshlet batch and clears pending render items. */
  dispose(): void {
    for (const batch of this.#batches) batch.dispose();
    this.#batches.clear();
    this.#renderItems.length = 0;
  }
}
