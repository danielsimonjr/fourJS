import {
  DataTexture,
  LinearFilter,
  ClampToEdgeWrapping,
} from "../../texture.js";

/** Initialized LTC lookup tables for rectangular area lights. */
export interface RectAreaLightUniforms {
  readonly LTC_FLOAT_1: DataTexture;
  readonly LTC_FLOAT_2: DataTexture;
  readonly LTC_HALF_1: DataTexture;
  readonly LTC_HALF_2: DataTexture;
}

const LTC_SIZE = 64;

function buildLtcTable(isFresnel: boolean): Uint8Array {
  const data = new Uint8Array(LTC_SIZE * LTC_SIZE * 4);
  for (let y = 0; y < LTC_SIZE; y++) {
    const roughness = Math.max(0.01, (y + 0.5) / LTC_SIZE);
    const invR = Math.min(1, roughness);
    for (let x = 0; x < LTC_SIZE; x++) {
      const i = (y * LTC_SIZE + x) * 4;
      if (isFresnel) {
        const ndotv = Math.max(0.01, (x + 0.5) / LTC_SIZE);
        const f = Math.pow(1 - ndotv, 5);
        data[i] = Math.round((1 - f) * 255);
        data[i + 1] = Math.round(f * 255);
        data[i + 2] = 0;
        data[i + 3] = 255;
      } else {
        const diag = Math.round(invR * 255);
        data[i] = diag;
        data[i + 1] = 0;
        data[i + 2] = diag;
        data[i + 3] = 255;
      }
    }
  }
  return data;
}

function makeLtcTexture(data: Uint8Array): DataTexture {
  const texture = new DataTexture(data, LTC_SIZE, LTC_SIZE);
  texture.minFilter = LinearFilter;
  texture.magFilter = LinearFilter;
  texture.wrapS = ClampToEdgeWrapping;
  texture.wrapT = ClampToEdgeWrapping;
  texture.needsUpdate = true;
  return texture;
}

let cached: RectAreaLightUniforms | undefined;

/**
 * Compatibility initializer for `RectAreaLight` LTC shader tables.
 * Native fourJS renderers include built-in analytical area-light shading;
 * calling {@link init} returns stable lookup textures for applications that
 * inspect or pass LTC uniforms directly.
 */
export class RectAreaLightUniformsLib {
  /** Idempotently initializes and returns the rectangular area light LTC textures. */
  static init(): RectAreaLightUniforms {
    if (!cached) {
      const ltc1 = makeLtcTexture(buildLtcTable(false));
      const ltc2 = makeLtcTexture(buildLtcTable(true));
      cached = Object.freeze({
        LTC_FLOAT_1: ltc1,
        LTC_FLOAT_2: ltc2,
        LTC_HALF_1: ltc1,
        LTC_HALF_2: ltc2,
      });
    }
    return cached;
  }
}
