import type { MeshBasicMaterial } from "../../basic.js";
import type { Camera } from "../../cameras.js";
import type { BufferGeometry } from "../../geometry.js";
import {
  MeshletBatch,
  MeshletDrawingPipeline,
  type MeshletDrawingPipelineOptions,
  type MeshletPipelineView,
} from "./MeshletDrawingPipeline.js";

/** View state extended with per-batch visibility buffer ID assignments. */
export interface VisibilityBufferView extends MeshletPipelineView {
  visibilityIds: Uint32Array;
}

/**
 * Visibility-buffer meshlet drawing pipeline built atop {@link MeshletDrawingPipeline}
 * that assigns compact 32-bit visibility IDs for deferred surface reconstruction.
 */
export class VisibilityBufferDrawingPipeline extends MeshletDrawingPipeline {
  readonly #visBatches: MeshletBatch[] = [];

  constructor(options: MeshletDrawingPipelineOptions = {}) {
    super(options);
  }

  /** Maximum number of instances tracked in the visibility buffer. */
  override maxInstances(): number {
    return super.maxInstances();
  }

  /** Creates a meshlet batch registered for visibility-ID rasterization. */
  override createBatch(
    geometry: BufferGeometry,
    material?: MeshBasicMaterial,
  ): MeshletBatch {
    const batch = super.createBatch(geometry, material);
    this.#visBatches.push(batch);
    return batch;
  }

  /** Creates a visibility-buffer view with an initialized visibility ID table. */
  override createView(
    camera: Camera,
    viewportHeight = 512,
  ): VisibilityBufferView {
    const base = super.createView(camera, viewportHeight);
    const view: VisibilityBufferView = {
      ...base,
      visibilityIds: new Uint32Array(this.#visBatches.length),
    };
    this.updateView(view, camera, viewportHeight);
    return view;
  }

  /** Updates meshlet frustum/LOD culling and refreshes active visibility batch IDs. */
  override updateView(
    view: VisibilityBufferView,
    camera: Camera = view.camera,
    viewportHeight = view.viewportHeight,
  ): void {
    super.updateView(view, camera, viewportHeight);
    const ids = new Uint32Array(this.#visBatches.length);
    for (let i = 0; i < this.#visBatches.length; i++) {
      ids[i] = this.#visBatches[i].visibleCount > 0 ? i + 1 : 0;
    }
    view.visibilityIds = ids;
  }
}
