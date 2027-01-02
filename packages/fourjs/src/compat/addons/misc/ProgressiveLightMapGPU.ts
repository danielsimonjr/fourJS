import { ProgressiveLightMap as BaseProgressiveLightMap } from "./ProgressiveLightMap.js";

/**
 * WebGPU-oriented progressive lightmap accumulator sharing native
 * `@fourjs/render` {@link LightMapper} baking.
 */
export class ProgressiveLightMap extends BaseProgressiveLightMap {
  readonly isWebGPUProgressiveLightMap = true;
}
