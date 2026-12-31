import type { DataTexture } from "../../texture.js";
import { RectAreaLightUniformsLib } from "./RectAreaLightUniformsLib.js";

/** Initialized LTC texture pair for WebGPU/node `RectAreaLight` shading. */
export interface RectAreaLightTextures {
  readonly LTC_1: DataTexture;
  readonly LTC_2: DataTexture;
}

let cachedTextures: RectAreaLightTextures | undefined;

/**
 * Compatibility initializer for WebGPU/node `RectAreaLight` LTC textures.
 * Delegates to {@link RectAreaLightUniformsLib.init}.
 */
export class RectAreaLightTexturesLib {
  /** Idempotently initializes and returns the `{ LTC_1, LTC_2 }` texture pair. */
  static init(): RectAreaLightTextures {
    if (!cachedTextures) {
      const uniforms = RectAreaLightUniformsLib.init();
      cachedTextures = Object.freeze({
        LTC_1: uniforms.LTC_FLOAT_1,
        LTC_2: uniforms.LTC_FLOAT_2,
      });
    }
    return cachedTextures;
  }
}
