import type { AssetLoader } from "./asset-manager.js";
import {
  meshLoaderSettings,
  type MeshLoaderOptions,
} from "./mesh-loader-support.js";
import { ModelBudget, modelError, packageReader } from "./model-package.js";
import { parseUsda, type UsdLayer } from "./usda.js";

/** A USD scene layer and its package-relative resources. */
export interface UsdAsset extends UsdLayer {
  readonly rootLayer: string;
  readonly files: readonly string[];
  readFile(path: string): Promise<Uint8Array>;
}
/** Loads USDA text and USDZ packages with a USDA root layer. */
export function createUsdLoader(
  options: MeshLoaderOptions = {},
): AssetLoader<UsdAsset> {
  const { maximumBytes, maximumDecodedBytes, decode } = meshLoaderSettings(
    options,
    "USD",
  );
  return {
    name: "usd",
    async load(response, url) {
      const buffer = await response.arrayBuffer();
      if (buffer.byteLength > maximumBytes)
        modelError("usd", "USD exceeds maximumBytes.");
      if (!decode) return modelError("usd", "USD requires a UTF-8 decoder.");
      const budget = new ModelBudget(maximumDecodedBytes, "usd");
      let bytes = new Uint8Array(buffer),
        rootLayer = url;
      const archive =
        bytes[0] === 80 && bytes[1] === 75
          ? packageReader(bytes, decode, budget)
          : undefined;
      if (archive) {
        const nameLength = new DataView(buffer).getUint16(26, true);
        rootLayer = decode(buffer.slice(30, 30 + nameLength));
        if (!/\.usd[ac]?$/i.test(rootLayer))
          modelError(
            "usd",
            "Expected a USD root layer as the first package entry.",
          );
        bytes = await archive.read(rootLayer);
      }
      budget.take(bytes.length * 2);
      const layer = parseUsda(
        decode(
          bytes.byteLength === buffer.byteLength
            ? buffer
            : bytes.slice().buffer,
        ),
        budget,
      );
      return {
        ...layer,
        rootLayer,
        files: archive?.names ?? [],
        async readFile(path) {
          if (!archive)
            return modelError(
              "usd",
              "Standalone USD has no packaged resources.",
            );
          return archive.read(path);
        },
      };
    },
  };
}
