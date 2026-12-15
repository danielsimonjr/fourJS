import { jsonLoader, type AssetLoader } from "@fourjs/assets";
import {
  parseThreeBufferGeometry,
  type ThreeGeometryAsset,
  type GeometryDrawMode,
} from "@fourjs/geometry";

/** Loads standalone Three BufferGeometry JSON. The asset manager owns the resulting geometry until release. */
export function createThreeBufferGeometryLoader(
  options: {
    readonly mode?: GeometryDrawMode;
    readonly maximumDecodedBytes?: number;
  } = {},
): AssetLoader<ThreeGeometryAsset & { dispose(): void }> {
  return {
    name: "three-buffer-geometry",
    async load(response, url, context) {
      const result = parseThreeBufferGeometry(
        await jsonLoader.load(response, url, context),
        options,
      );
      return { ...result, dispose: () => result.geometry.dispose() };
    },
  };
}
