import { readBoundedBytes } from "./bounded-body.js";
import type { AssetLoader } from "./asset-manager.js";
import {
  meshLoaderSettings,
  type MeshLoaderOptions,
} from "./mesh-loader-support.js";
import { ModelBudget, modelError, packageReader } from "./model-package.js";
import { decodeUsdc } from "./usdc.js";
import { parseUsda, type UsdLayer } from "./usda.js";

import type { TextDecodeLike } from "./content-hash.js";

/** Parses one standalone or package-relative authored layer under a shared decode budget. */
export function parseUsdLayer(
  bytes: Uint8Array,
  decode: TextDecodeLike,
  budget: ModelBudget,
): UsdLayer {
  if (bytes[0] === 0x50 && bytes[1] === 0x58) return decodeUsdc(bytes, budget);
  budget.take(bytes.length * 2);
  const buffer =
    bytes.buffer instanceof ArrayBuffer &&
    bytes.byteLength === bytes.buffer.byteLength
      ? bytes.buffer
      : bytes.slice().buffer;
  return parseUsda(decode(buffer), budget);
}

/** Parses a standalone USDA or binary USDC buffer synchronously under decode bounds. */
export function parseUsdBuffer(
  bytes: Uint8Array,
  options: MeshLoaderOptions = {},
): UsdLayer {
  const { maximumBytes, maximumDecodedBytes, decode } = meshLoaderSettings(
    options,
    "USD",
  );
  if (bytes.byteLength > maximumBytes)
    modelError("usd", "USD exceeds maximumBytes.");
  if (!decode) return modelError("usd", "USD requires a UTF-8 decoder.");
  return parseUsdLayer(
    bytes,
    decode,
    new ModelBudget(maximumDecodedBytes, "usd"),
  );
}

/** A USD scene layer and its package-relative resources. */
export interface UsdAsset extends UsdLayer {
  readonly rootLayer: string;
  readonly files: readonly string[];
  readFile(path: string): Promise<Uint8Array>;
}
/** Loads USDA or binary USDC layers, standalone or packaged in USDZ. */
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
      const buffer = await readBoundedBytes(response, maximumBytes, () =>
        modelError("usd", "USD exceeds maximumBytes."),
      );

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
      const layer = parseUsdLayer(bytes, decode, budget);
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
