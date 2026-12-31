import {
  assignClusteredLights,
  packStandardLightClusters,
  type StandardLightClusterOptions,
} from "@fourjs/render";
import { PunctualLight, type Viewport } from "@fourjs/scene";
import type { Camera } from "../../cameras.js";
import type { Object3D } from "../../object3d.js";

/** Resolved Forward+ cluster assignment and packed GPU light cluster buffer. */
export interface ClusteredLightNode {
  readonly lights: readonly Object3D[];
  readonly camera: Camera | null;
  clusters: number[][];
  packedData: Float32Array;
}

/** Configuration for Forward+ clustered light assignment. */
export interface ClusteredLightingOptions extends StandardLightClusterOptions {
  readonly maxLightsPerCluster?: number;
}

function extractPunctualLights(lights: readonly Object3D[]): PunctualLight[] {
  const native: PunctualLight[] = [];
  for (const light of lights) {
    if (light.native instanceof PunctualLight) native.push(light.native);
  }
  return native;
}

/**
 * Forward+ clustered light manager backed by native `@fourjs/render`
 * {@link assignClusteredLights} and {@link packStandardLightClusters}.
 */
export class ClusteredLighting {
  readonly columns: number;
  readonly rows: number;
  readonly slices: number;
  readonly capacity: number;
  #activeCamera: Camera | null = null;
  #activeLights: Object3D[] = [];

  constructor(options: ClusteredLightingOptions = {}) {
    this.columns = options.columns ?? 8;
    this.rows = options.rows ?? 4;
    this.slices = options.slices ?? 8;
    this.capacity = options.maxLightsPerCluster ?? options.capacity ?? 64;
  }

  /** Creates a clustered light node wrapper for the given scene lights. */
  createNode(lights: readonly Object3D[] = []): ClusteredLightNode {
    return {
      lights: [...lights],
      camera: this.#activeCamera,
      clusters: [],
      packedData: new Float32Array(4),
    };
  }

  /** Collects punctual lights from the scene and captures the active camera before rendering. */
  beginRender(_renderer: unknown, scene: Object3D, camera: Camera): void {
    this.#activeCamera = camera;
    const collected: Object3D[] = [];
    scene.traverse((obj) => {
      if (obj.native instanceof PunctualLight) collected.push(obj);
    });
    this.#activeLights = collected;
  }

  /** Assigns lights into camera-relative Forward+ clusters and packs RGBA32F GPU words. */
  getNode(
    lights: readonly Object3D[] = this.#activeLights,
    camera: Camera | null = this.#activeCamera,
  ): ClusteredLightNode {
    const node = this.createNode(lights);
    if (!camera) return node;
    const nativeCamera = camera.native;
    const punctual = extractPunctualLights(lights);
    if (punctual.length > 0) {
      node.clusters = assignClusteredLights(
        punctual,
        nativeCamera,
        this.columns,
        this.rows,
        this.slices,
        this.capacity,
      );
      const viewport: Viewport = {
        id: "clustered-view",
        x: 0,
        y: 0,
        width: 1,
        height: 1,
        camera: nativeCamera,
      };
      node.packedData = packStandardLightClusters(punctual, [viewport], {
        columns: this.columns,
        rows: this.rows,
        slices: this.slices,
        capacity: this.capacity,
      });
    }
    return node;
  }

  /** Releases per-frame render references after a render pass finishes. */
  finishRender(_renderer?: unknown, _scene?: Object3D, _camera?: Camera): void {
    this.#activeCamera = null;
    this.#activeLights = [];
  }
}
