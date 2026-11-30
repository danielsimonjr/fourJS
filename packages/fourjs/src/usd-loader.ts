import {
  composeUsd,
  createUsdLoader,
  type AssetLoader,
  type UsdComposeOptions,
} from "@fourjs/assets";
import { instantiateUsd, type UsdInstance } from "./usd.js";
import {
  instantiateTexturedUsd,
  type UsdImageOptions,
} from "./usd-textures.js";

/** Stage composition and optional image decoding for the native scene loader. */
export interface UsdSceneLoaderOptions extends UsdComposeOptions {
  /** Supplies the codec and standalone image resolver for connected material textures. */
  readonly images?: UsdImageOptions;
}
/** Loads, composes and instantiates a native USD scene through the standard asset loader interface. */
export function createUsdSceneLoader(
  options: UsdSceneLoaderOptions = {},
): AssetLoader<UsdInstance> {
  const layers = createUsdLoader(options);
  return {
    name: "usd-scene",
    async load(response, url, context) {
      const stage = await composeUsd(
        await layers.load(response, url, context),
        options,
      );
      return options.images
        ? instantiateTexturedUsd(stage, options.images)
        : instantiateUsd(stage);
    },
  };
}
