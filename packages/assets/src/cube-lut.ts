import { FourError } from "@fourjs/core";
import type { AssetLoader } from "./asset-manager.js";
import {
  meshLoaderSettings,
  type MeshLoaderOptions,
} from "./mesh-loader-support.js";

type Triple = readonly [number, number, number];

/** A .cube color-grading table in red-fastest order. RGB entries retain their original float range. */
export interface CubeLut {
  readonly size: number;
  readonly title?: string;
  readonly domainMin: Triple;
  readonly domainMax: Triple;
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
        /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(s) &&
        Number.isFinite(Math.fround(Number(s))),
    )
  )
    throw invalid("Expected three finite LUT components.");
  return [Number(fields[0]), Number(fields[1]), Number(fields[2])];
}

/** Loads a 3D color-grading LUT with optional TITLE, DOMAIN_MIN and DOMAIN_MAX directives. */
export function createCubeLutLoader(
  options: MeshLoaderOptions = {},
): AssetLoader<CubeLut> {
  const { maximumBytes, maximumDecodedBytes, decode } = meshLoaderSettings(
    options,
    "CUBE",
  );
  return {
    name: "cube-lut",
    async load(response) {
      const buffer = await response.arrayBuffer();
      if (buffer.byteLength > maximumBytes)
        throw invalid("LUT file exceeds maximumBytes.");
      if (!decode)
        throw new FourError(
          "ASSET_LOAD_FAILED",
          "LUT loading requires text decoding.",
        );
      const text = decode(buffer);
      let title: string | undefined,
        domainMin: Triple = [0, 0, 0],
        domainMax: Triple = [1, 1, 1];
      let size = 0,
        offset = 0,
        rgb: Float32Array | undefined;
      for (let start = 0; start < text.length;) {
        const newline = text.indexOf("\n", start);
        const end = newline === -1 ? text.length : newline;
        const line = text.slice(start, end).trim();
        start = end + 1;
        if (!line || line.startsWith("#")) continue;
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
    },
  };
}

/** Applies a table using trilinear interpolation. Channels outside its input domain clamp to an endpoint. */
export function sampleCubeLut(
  lut: CubeLut,
  input: Triple,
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
