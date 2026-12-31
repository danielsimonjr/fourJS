import type { Camera } from "../../cameras.js";
import type { Object3D } from "../../object3d.js";

/** Dynamic light group descriptor consumed by lighting pipelines. */
export interface DynamicLightsState {
  readonly lights: readonly Object3D[];
  camera: Camera | null;
}

/**
 * Dynamic lighting coordinator that creates and caches per-list lighting nodes
 * for scenes with runtime-changing light sets.
 */
export class DynamicLighting {
  readonly #cache = new WeakMap<readonly Object3D[], DynamicLightsState>();

  /** Creates a new dynamic lighting node bound to the supplied light list. */
  createNode(lights: readonly Object3D[] = []): DynamicLightsState {
    const state: DynamicLightsState = {
      lights: [...lights],
      camera: null,
    };
    this.#cache.set(lights, state);
    return state;
  }

  /** Returns the cached lighting node for the supplied lights and updates its camera. */
  getNode(
    lights: readonly Object3D[] = [],
    camera: Camera | null = null,
  ): DynamicLightsState {
    const existing = this.#cache.get(lights) ?? this.createNode(lights);
    existing.camera = camera;
    return existing;
  }
}

// oxlint-disable-next-line import/no-default-export -- required by Three.js r187 DynamicLighting module surface
export default DynamicLighting;
