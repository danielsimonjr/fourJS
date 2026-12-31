/* oxlint-disable import/no-default-export -- matches Three.js r187 module surface */
import {
  assignClusteredLights,
  packStandardLightClusters,
} from "@fourjs/render";
import type { PunctualLight } from "@fourjs/scene";
import type { Camera } from "../../../cameras.js";
import { PointLight, SpotLight, type Light } from "../../../lights.js";
import type { TslNode } from "../../../tsl.js";
import DynamicLightsNode from "./DynamicLightsNode.js";

/** Frame update context accepted by {@link ClusteredLightsNode.updateBefore}. */
export interface ClusteredLightsFrame {
  readonly camera?: Camera;
}

/**
 * Forward+ clustered lights node delegating frustum-grid light assignment and
 * RGBA32F cluster packing to native `@fourjs/render` (`assignClusteredLights`
 * and `packStandardLightClusters`).
 */
export default class ClusteredLightsNode {
  readonly isLightsNode = true;
  readonly isClusteredLightsNode = true;
  readonly dynamicLights = new DynamicLightsNode();
  width = 1;
  height = 1;
  columns = 8;
  rows = 4;
  slices = 8;
  capacity = 64;
  cells: number[][] = [];
  packedClusters: Float32Array = new Float32Array(4);
  private lights: Light[] = [];
  private punctualLights: PunctualLight[] = [];

  static get type(): string {
    return "ClusteredLightsNode";
  }

  constructor(lights: readonly Light[] = []) {
    this.setLights(lights);
  }

  /** Returns the current managed light list. */
  getBuiltinLights(): Light[] {
    return [...this.lights];
  }

  /** Returns the number of punctual lights assigned across clusters. */
  getClusterLightCount(): number {
    return this.punctualLights.length;
  }

  /** Replaces the managed scene lights and extracts native punctual lights for clustering. */
  setLights(lights: readonly Light[]): this {
    this.lights = [...lights];
    this.dynamicLights.setLights(lights);
    const punctual: PunctualLight[] = [];
    for (const light of this.lights) {
      if (light instanceof PointLight || light instanceof SpotLight) {
        punctual.push(light.native);
      }
    }
    this.punctualLights = punctual;
    return this;
  }

  /** Updates the target viewport dimensions used for cluster tiling. */
  setSize(width: number, height: number): this {
    this.width = Math.max(1, Math.floor(width));
    this.height = Math.max(1, Math.floor(height));
    return this;
  }

  /** Alias updating viewport dimensions for cluster tiling. */
  updateSize(width: number, height: number): this {
    return this.setSize(width, height);
  }

  /** Returns a cache key encoding active light categories and cluster dimensions. */
  customCacheKey(): number {
    return (
      this.dynamicLights.customCacheKey() +
      (this.columns << 8) +
      (this.rows << 14) +
      (this.slices << 20)
    );
  }

  /** Runs native Forward+ cluster assignment and packing before rendering. */
  updateBefore(frame?: ClusteredLightsFrame): void {
    const camera = frame?.camera?.native;
    if (
      camera &&
      this.punctualLights.length > 0 &&
      camera.near > 0 &&
      Number.isFinite(camera.far) &&
      camera.far > camera.near
    ) {
      this.cells = assignClusteredLights(
        this.punctualLights,
        camera,
        this.columns,
        this.rows,
        this.slices,
        this.capacity,
      );
      this.packedClusters = packStandardLightClusters(
        this.punctualLights,
        [
          {
            id: "clustered-lights",
            x: 0,
            y: 0,
            width: this.width,
            height: this.height,
            camera,
          },
        ],
        {
          columns: this.columns,
          rows: this.rows,
          slices: this.slices,
          capacity: this.capacity,
        },
      );
    } else {
      this.cells = [];
      this.packedClusters = new Float32Array(4);
    }
  }

  /** Builds a TSL `vec3` expression for the clustered lighting contribution. */
  setupLights(builder?: unknown): TslNode {
    return this.dynamicLights.setupLightsNode(builder);
  }

  /** Releases cached cluster assignments and packed GPU buffers. */
  dispose(): void {
    this.cells = [];
    this.packedClusters = new Float32Array(4);
    this.lights = [];
    this.punctualLights = [];
  }
}

/** Factory creating a {@link ClusteredLightsNode} for a scene light list. */
export function clusteredLights(
  lights: readonly Light[] = [],
): ClusteredLightsNode {
  return new ClusteredLightsNode(lights);
}
