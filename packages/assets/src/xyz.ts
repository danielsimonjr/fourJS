import { readBoundedBytes } from "./bounded-body.js";
import { FourError } from "@fourjs/core";
import { DEFAULT_MAXIMUM_BYTES, type AssetLoader } from "./asset-manager.js";
import {
  resolveGlobalTextDecoder,
  type TextDecodeLike,
} from "./content-hash.js";

/** Point-list streams accepted directly by a native BufferGeometry. */
export interface XyzAsset {
  readonly mode: "points";
  readonly positions: Float32Array;
  readonly colors?: Float32Array;
}

/** Limits on the encoded file and the combined decoded attribute streams. */
export interface XyzLoaderOptions {
  readonly maximumBytes?: number;
  readonly maximumDecodedBytes?: number;
  readonly decodeText?: TextDecodeLike;
}

/** Reports malformed content through the asset manager's input-error contract. */
function invalid(message: string): FourError {
  return new FourError("UNTRUSTED_INPUT_REJECTED", message, {
    context: { loader: "xyz" },
  });
}

const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;

/** Visits one record at a time, bounding token allocation even for a malformed long line. */
function* rows(text: string): Generator<string[]> {
  let start = 0;
  while (start < text.length) {
    const newline = text.indexOf("\n", start);
    const end = newline < 0 ? text.length : newline;
    const line = text.slice(start, end).trim();
    start = end + 1;
    if (!line || line.startsWith("#")) continue;
    const values = line.split(/\s+/, 7);
    if (values.length !== 3 && values.length !== 6)
      throw invalid("Expected XYZ or XYZRGB point record.");
    yield values;
  }
}

/** Parses decoded XYZ text into point attributes, bounding their combined byte length. */
export function parseXyz(
  text: string,
  maximumDecodedBytes: number = DEFAULT_MAXIMUM_BYTES,
): XyzAsset {
  if (!Number.isSafeInteger(maximumDecodedBytes) || maximumDecodedBytes < 1)
    throw new RangeError("XYZ decoded limit must be a positive safe integer.");
  let count = 0,
    colored = false;
  for (const values of rows(text)) {
    colored ||= values.length === 6;
    if (++count * (colored ? 28 : 12) > maximumDecodedBytes)
      throw invalid("XYZ attributes exceed maximumDecodedBytes.");
  }
  const positions = new Float32Array(count * 3);
  const colors = colored ? new Float32Array(count * 4).fill(1) : undefined;
  let point = 0;
  for (const values of rows(text)) {
    for (let j = 0; j < values.length; j++) {
      const token = values[j];
      const value = Number(token);
      if (!decimal.test(token) || !Number.isFinite(Math.fround(value)))
        throw invalid("Invalid XYZ component.");
      if (j < 3) positions[point * 3 + j] = value;
      else if (colors) {
        if (value < 0 || value > 255)
          throw invalid("XYZ colors must be in [0,255].");
        const channel = value / 255;
        colors[point * 4 + j - 3] =
          channel <= 0.04045
            ? channel / 12.92
            : ((channel + 0.055) / 1.055) ** 2.4;
      }
    }
    point++;
  }
  return { mode: "points", positions, ...(colors ? { colors } : {}) };
}

/** Loads ASCII XYZ and XYZRGB point clouds. RGB values use the 0–255 sRGB scale.
 * In a mixed file a position without RGB receives opaque white.
 */
export function createXyzLoader(
  options: XyzLoaderOptions = {},
): AssetLoader<XyzAsset> {
  const encodedLimit = options.maximumBytes ?? DEFAULT_MAXIMUM_BYTES;
  const decodedLimit = options.maximumDecodedBytes ?? DEFAULT_MAXIMUM_BYTES;
  for (const limit of [encodedLimit, decodedLimit])
    if (!Number.isSafeInteger(limit) || limit < 1)
      throw new RangeError("XYZ limits must be positive safe integers.");
  const decode = options.decodeText ?? resolveGlobalTextDecoder();
  return {
    name: "xyz",
    async load(response) {
      const bytes = await readBoundedBytes(response, encodedLimit, () => {
        throw invalid("XYZ exceeds maximumBytes.");
      });

      if (!decode)
        throw new FourError("ASSET_LOAD_FAILED", "XYZ needs a text decoder.");
      const text = decode(bytes);
      return parseXyz(text, decodedLimit);
    },
  };
}
