import type { DataTexture } from "../../texture.js";

function unavailable(name: string): never {
  throw new Error(
    `RectAreaLightTexturesLib.${name} is not available. fourJS does not ship the r187 LTC tables. Its renderers integrate RectAreaLight directly and need no table.`,
  );
}

/**
 * Compatibility entry for the r187 `RectAreaLight` lookup textures.
 *
 * fourJS renderers integrate area lights by quadrature, so they need no
 * linearly transformed cosine (LTC) table and this package ships none.
 * {@link init} succeeds, which lets ported setup code run. Each `LTC_*` texture
 * throws when it is read, so a shader never receives a substitute table.
 */
export class RectAreaLightTexturesLib {
  /** Returns this class, as r187 does. It creates no textures. */
  static init(): typeof RectAreaLightTexturesLib {
    return RectAreaLightTexturesLib;
  }

  /** Not available: always throws an `Error`. */
  static get LTC_HALF_1(): DataTexture {
    return unavailable("LTC_HALF_1");
  }

  /** Not available: always throws an `Error`. */
  static get LTC_HALF_2(): DataTexture {
    return unavailable("LTC_HALF_2");
  }

  /** Not available: always throws an `Error`. */
  static get LTC_FLOAT_1(): DataTexture {
    return unavailable("LTC_FLOAT_1");
  }

  /** Not available: always throws an `Error`. */
  static get LTC_FLOAT_2(): DataTexture {
    return unavailable("LTC_FLOAT_2");
  }
}
