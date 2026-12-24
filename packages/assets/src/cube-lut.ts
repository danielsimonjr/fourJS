import { readBoundedBytes } from "./bounded-body.js";
import { FourError } from "@fourjs/core";
import { DEFAULT_MAXIMUM_BYTES, type AssetLoader } from "./asset-manager.js";
import {
  meshLoaderSettings,
  type MeshLoaderOptions,
} from "./mesh-loader-support.js";

/** A .cube color-grading table in red-fastest order. Domain minima and maxima use red, green, blue order. RGB entries retain their original float range. */
export interface CubeLut {
  readonly size: number;
  readonly title?: string;
  readonly domainMin: readonly [red: number, green: number, blue: number];
  readonly domainMax: readonly [red: number, green: number, blue: number];
  readonly rgb: Float32Array;
}

function invalid(reason: string): FourError {
  return new FourError("UNTRUSTED_INPUT_REJECTED", reason, {
    context: { loader: "cube-lut" },
  });
}

function triple(fields: string[]): [number, number, number] {
  if (
    fields.length !== 3 ||
    !fields.every(
      (s) =>
        // The fraction is grouped behind its point so that a long digit run
        // has one way to match and a mismatch is found in linear time.
        /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(s) &&
        Number.isFinite(Math.fround(Number(s))),
    )
  )
    throw invalid("Expected three finite LUT components.");
  return [Number(fields[0]), Number(fields[1]), Number(fields[2])];
}

function* lutLines(text: string): Generator<string> {
  for (let start = 0; start < text.length;) {
    const newline = text.indexOf("\n", start);
    const end = newline === -1 ? text.length : newline;
    const line = text.slice(start, end).trim();
    start = end + 1;
    if (line && !line.startsWith("#")) yield line;
  }
}

function lutLoader(
  name: string,
  options: MeshLoaderOptions,
  parse: (text: string, maximumDecodedBytes: number) => CubeLut,
): AssetLoader<CubeLut> {
  const { maximumBytes, maximumDecodedBytes, decode } = meshLoaderSettings(
    options,
    name,
  );
  return {
    name,
    async load(response) {
      const bytes = await readBoundedBytes(response, maximumBytes, () => {
        throw invalid("LUT file exceeds maximumBytes.");
      });

      if (!decode)
        throw new FourError(
          "ASSET_LOAD_FAILED",
          "LUT loading requires text decoding.",
        );
      return parse(decode(bytes), maximumDecodedBytes);
    },
  };
}

/** Loads a 3D color-grading LUT with optional TITLE, DOMAIN_MIN and DOMAIN_MAX directives. */
export function createCubeLutLoader(
  options: MeshLoaderOptions = {},
): AssetLoader<CubeLut> {
  return lutLoader("cube-lut", options, parseCubeLut);
}

/** Parses decoded cube text into a bounded floating-point table in red-fastest order. */
export function parseCubeLut(
  text: string,
  maximumDecodedBytes: number = DEFAULT_MAXIMUM_BYTES,
): CubeLut {
  if (!Number.isSafeInteger(maximumDecodedBytes) || maximumDecodedBytes < 1)
    throw new RangeError("LUT decoded limit must be a positive safe integer.");
  let title: string | undefined,
    domainMin: CubeLut["domainMin"] = [0, 0, 0],
    domainMax: CubeLut["domainMax"] = [1, 1, 1];
  let size = 0,
    offset = 0,
    rgb: Float32Array | undefined;
  for (const line of lutLines(text)) {
    const quoted = /^TITLE\s+"([^"]*)"\s*(?:#.*)?$/.exec(line);
    if (quoted) {
      title = quoted[1];
      continue;
    }
    const fields = line.split("#", 1)[0].trim().split(/\s+/, 5);
    switch (fields[0]) {
      case "LUT_3D_SIZE":
        size = Number(fields[1]);
        if (
          rgb ||
          fields.length !== 2 ||
          !Number.isSafeInteger(size) ||
          size < 2 ||
          size ** 3 * 12 > maximumDecodedBytes
        )
          throw invalid("Invalid or oversized LUT_3D_SIZE.");
        rgb = new Float32Array(size ** 3 * 3);
        break;
      case "DOMAIN_MIN":
        domainMin = triple(fields.slice(1));
        break;
      case "DOMAIN_MAX":
        domainMax = triple(fields.slice(1));
        break;
      default:
        if (!rgb || offset >= rgb.length)
          throw invalid("Unexpected LUT data row.");
        rgb.set(triple(fields), offset);
        offset += 3;
    }
  }
  if (
    !rgb ||
    offset !== rgb.length ||
    domainMin.some((v, i) => v >= domainMax[i])
  )
    throw invalid("Incomplete LUT or empty input domain.");
  return { size, title, domainMin, domainMax, rgb };
}

/** Loads a uniformly spaced Autodesk 3DL color table into the native red-fastest LUT layout. */
export function create3dlLutLoader(
  options: MeshLoaderOptions = {},
): AssetLoader<CubeLut> {
  return lutLoader("3dl-lut", options, parse3dlLut);
}

/** Parses decoded 3dl text into a bounded floating-point table in red-fastest order. */
export function parse3dlLut(
  text: string,
  limit: number = DEFAULT_MAXIMUM_BYTES,
): CubeLut {
  if (!Number.isSafeInteger(limit) || limit < 1)
    throw new RangeError("LUT decoded limit must be a positive safe integer.");
  let rgb: Float32Array | undefined;
  let size = 0,
    count = 0,
    peak = 0;
  for (const line of lutLines(text)) {
    const content = line.split("#", 1)[0].trim();
    if (/^(?:3DMESH|Mesh|LUT8|gamma)\b/i.test(content)) continue;
    if (!rgb) {
      const grid = content.split(/\s+/, Math.floor(Math.cbrt(limit / 12)) + 1);
      size = grid.length;
      if (
        size < 2 ||
        size ** 3 * 12 > limit ||
        !grid.every((v) => /^\d+$/.test(v) && Number.isSafeInteger(Number(v)))
      )
        throw invalid("Invalid 3DL grid or decoded size.");
      const step = Number(grid[1]) - Number(grid[0]);
      if (
        step <= 0 ||
        grid.some((v, i) => i > 0 && Number(v) - Number(grid[i - 1]) !== step)
      )
        throw invalid("3DL grid spacing must be positive and uniform.");
      rgb = new Float32Array(size ** 3 * 3);
      continue;
    }
    if (count >= size ** 3) throw invalid("Too many 3DL samples.");
    const entry = triple(content.split(/\s+/, 4));
    const red = Math.floor(count / (size * size)),
      green = Math.floor(count / size) % size,
      blue = count % size;
    rgb.set(entry, 3 * ((blue * size + green) * size + red));
    peak = Math.max(peak, ...entry);
    count++;
  }
  if (!rgb || count !== size ** 3)
    throw invalid("Incomplete 3DL lookup table.");
  const divisor = 2 ** Math.max(0, Math.ceil(Math.log2(peak)));
  for (let i = 0; i < rgb.length; i++) rgb[i] /= divisor;
  return { size, rgb, domainMin: [0, 0, 0], domainMax: [1, 1, 1] };
}

/** Applies a table using trilinear interpolation. Channels outside its input domain clamp to an endpoint. */
export function sampleCubeLut(
  lut: CubeLut,
  input: readonly [red: number, green: number, blue: number],
  out = new Float32Array(3),
): Float32Array {
  if (out.length < 3 || !input.every(Number.isFinite))
    throw new RangeError(
      "LUT sampling requires finite RGB and space for three channels.",
    );
  const { size, rgb } = lut;
  function coordinate(axis: number) {
    return (
      (size - 1) *
      Math.min(
        1,
        Math.max(
          0,
          (input[axis] - lut.domainMin[axis]) /
            (lut.domainMax[axis] - lut.domainMin[axis]),
        ),
      )
    );
  }
  const r = coordinate(0),
    g = coordinate(1),
    b = coordinate(2);
  const x = Math.min(size - 2, Math.floor(r)),
    y = Math.min(size - 2, Math.floor(g)),
    z = Math.min(size - 2, Math.floor(b));
  const fx = r - x,
    fy = g - y,
    fz = b - z;
  for (let channel = 0; channel < 3; channel++) {
    let result = 0;
    for (let k = 0; k < 2; k++) {
      for (let j = 0; j < 2; j++) {
        const i = 3 * (((z + k) * size + y + j) * size + x) + channel;
        result +=
          (k ? fz : 1 - fz) *
          (j ? fy : 1 - fy) *
          ((1 - fx) * rgb[i] + fx * rgb[i + 3]);
      }
    }
    out[channel] = result;
  }
  return out;
}

/** Converts the table to a linear-filtered native RGBA8 volume for GPU color grading. */
export function cubeLutTextureSource(lut: CubeLut) {
  const { size, rgb } = lut;
  const data = new Uint8Array(size ** 3 * 4);
  for (let i = 0; i < size ** 3; i++) {
    for (let c = 0; c < 3; c++)
      data[4 * i + c] = Math.round(
        255 * Math.max(0, Math.min(1, rgb[3 * i + c])),
      );
    data[4 * i + 3] = 255;
  }
  return {
    dimension: "3d",
    width: size,
    height: size,
    depth: size,
    colorSpace: "linear",
    filter: "linear",
    wrap: "clamp-to-edge",
    data,
  } as const;
}
