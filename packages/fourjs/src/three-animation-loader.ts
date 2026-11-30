import {
  parseThreeAnimationClip,
  type ThreeAnimationOptions,
  type ThreeAnimationClip,
} from "@fourjs/animation";
import { jsonLoader, type AssetLoader } from "@fourjs/assets";

/** Loads Three.js AnimationLoader arrays or a single serialized AnimationClip through AssetManager. */
export function createThreeAnimationLoader(
  options: ThreeAnimationOptions = {},
): AssetLoader<ThreeAnimationClip[]> {
  return {
    name: "three-animation",
    async load(response, url) {
      const input = await jsonLoader.load(response, url);
      return (Array.isArray(input) ? input : [input]).map((clip) =>
        parseThreeAnimationClip(clip, options),
      );
    },
  };
}
