import {
  createExrLoader,
  createRgbeLoader,
  equirectangularToCube,
} from "fourJS/assets";
import { encodeFloat16 } from "fourJS/core";
import { linearToSrgb, srgbToLinear } from "fourJS/math";
import { createPrefilteredEnvironment, Texture } from "fourJS/render";
import type { ViewSettings } from "./types.js";

/** Supported local high-dynamic-range data URI types. */
export function isHDR(source?: string) {
  return (
    !!source && /^data:image\/(?:vnd\.radiance|x-exr);base64,/i.test(source)
  );
}

/** Decoding work is bounded independently of compressed file size. */
export async function readHDR(data: ArrayBuffer, mime: string) {
  const limits = {
    maximumBytes: 8 * 1024 * 1024,
    maximumDecodedBytes: 64 * 1024 * 1024,
  };
  return mime === "image/x-exr"
    ? createExrLoader(limits).parse(data)
    : createRgbeLoader(limits).parse(data);
}

/** Restore a project HDR source into a CPU-only float image. */
export async function decodeHDR(source: string) {
  const offset = source.indexOf(",");
  const bytes = Uint8Array.from(atob(source.slice(offset + 1)), (c) =>
    c.charCodeAt(0),
  );
  const { data, width, height } = await readHDR(
    bytes.buffer,
    source.slice(5, source.indexOf(";")).toLowerCase(),
  );
  return new Texture({ format: "rgba32float", width, height, data });
}

/** Build a screen texture or native cube. The viewport draws in display space,
 * while the light sampler keeps scene-linear radiance for diffuse and glossy rays. */
export function panoramaTexture(
  source: Texture,
  space: ViewSettings["backgroundColorSpace"],
  projection: "cube" | "screen" | "light",
) {
  const { width, height, data: bytes } = source;
  if (!bytes) throw Error("A panorama requires decoded pixels.");
  const floating = source.format === "rgba32float";
  const pixels = floating
    ? new Float32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4)
    : bytes;
  const data = new Float32Array(pixels.length);
  const transfer =
    projection === "light"
      ? space === "srgb"
        ? srgbToLinear
        : null
      : space === "linear"
        ? linearToSrgb
        : null;
  for (let i = 0; i < data.length; i++) {
    const pixel = pixels[i] / (floating ? 1 : 255);
    const value = transfer && i % 4 !== 3 ? transfer(pixel) : pixel;
    data[i] = Number.isFinite(value) ? Math.min(65504, Math.max(0, value)) : 0;
  }
  if (projection === "screen") {
    const half = Uint16Array.from(data, encodeFloat16);
    return new Texture({
      width,
      height,
      format: "rgba16float",
      data: new Uint8Array(half.buffer),
      filter: "linear",
    });
  }
  // Keep both memory and the number of mip levels bounded on compact devices.
  const faceSize = Math.max(
    1,
    Math.min(projection === "light" ? 128 : 384, Math.floor(width / 4)),
  );
  return createPrefilteredEnvironment(
    equirectangularToCube({ width, height, data }, { faceSize }),
    { faceSize, samples: projection === "light" ? 24 : 8 },
  );
}

/** Cache costly reprojections across lighting, transform and camera edits. */
export function panoramaCache() {
  const entries = new Map<
    string,
    { source: Texture; key: string; output: Texture }
  >();
  return function resolve(
    role: "light" | "background",
    source: Texture | null,
    space: ViewSettings["backgroundColorSpace"],
    cube: boolean,
  ) {
    const existing = entries.get(role);
    const projection = role === "light" ? "light" : cube ? "cube" : "screen";
    const key = space + projection;
    if (existing && existing.source === source && existing.key === key)
      return existing.output;
    existing?.output.dispose();
    entries.delete(role);
    if (!source) return null;
    const output = panoramaTexture(source, space, projection);
    entries.set(role, { source, key, output });
    return output;
  };
}
