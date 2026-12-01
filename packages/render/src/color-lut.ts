import {
  ShaderGraphBuilder,
  type ShaderGraph,
  type ShaderExpression,
} from "@fourjs/materials";
import type { GraphEffect } from "./effect-pass.js";
import { encodeFloat16 } from "./float16.js";
import { Texture } from "./texture.js";

type Triple = readonly [number, number, number];
/** A red-fastest .cube/.3dl table or the RGBA8 lattice produced by the image LUT loader. */
export type ColorLutSource =
  | {
      readonly size: number;
      readonly rgb: Float32Array;
      readonly domainMin: Triple;
      readonly domainMax: Triple;
    }
  | {
      readonly dimension: "3d";
      readonly width: number;
      readonly height: number;
      readonly depth: number;
      readonly data: Uint8Array;
    };

let graph: ShaderGraph | undefined;
function gradeGraph(): ShaderGraph {
  const b = new ShaderGraphBuilder("screen");
  const input = b.sampler("source"),
    rgb = input.swizzle("xyz");
  const coord = rgb
    .subtract(b.uniform("domainMin", "vec3"))
    .multiply(b.uniform("domainScale", "vec3"))
    .saturate();
  const shape = b.uniform("layoutInfo", "vec4"),
    size = shape.swizzle("x"),
    columns = shape.swizzle("y");
  const cell = coord.multiply(size.subtract(1)),
    blue = cell.swizzle("z"),
    lower = blue.floor();
  const sample = (slice: ShaderExpression) => {
    const row = slice.divide(columns).floor(),
      col = slice.subtract(row.multiply(columns));
    const center = b
      .vec2(col, row)
      .multiply(size)
      .add(cell.swizzle("xy"))
      .add([0.5, 0.5]);
    return b
      .sampler("lut", center.multiply(shape.swizzle("zw")))
      .swizzle("xyz");
  };
  const grade = sample(lower).mix(
    sample(lower.add(1).min(size.subtract(1))),
    blue.fract(),
  );
  b.output.color = b.vec4(
    rgb.mix(grade, b.uniform("strength", "float")),
    input.swizzle("w"),
  );
  return b.graph();
}

/** A reusable trilinear color grade. Dispose it to release its GPU atlas.
 * The intensity is a linear blend in [0,1]. Zero preserves the input, including out-of-domain RGB.
 * Text LUT entries use half-float storage and image tables retain their RGBA8 precision. */
export class ColorLutEffect implements GraphEffect {
  readonly kind = "graph" as const;
  readonly graph: ShaderGraph;
  readonly textures: { readonly lut: Texture };
  readonly uniforms: {
    readonly domainMin: Triple;
    readonly domainScale: number[];
    readonly layoutInfo: number[];
    strength: number;
  };
  constructor(source: ColorLutSource, intensity = 1) {
    const numeric = "rgb" in source;
    const size = numeric ? source.size : source.width;
    const domainMin: Triple = numeric ? [...source.domainMin] : [0, 0, 0],
      max = numeric ? source.domainMax : [1, 1, 1];
    const scale = max.map((v, i) => 1 / (v - domainMin[i]));
    if (
      !Number.isSafeInteger(size) ||
      size < 2 ||
      (numeric
        ? source.rgb.length !== 3 * size ** 3
        : source.height !== size ||
          source.depth !== size ||
          source.data.length !== 4 * size ** 3)
    )
      throw new RangeError(
        "Color LUT requires a cubic lattice with at least two samples per axis.",
      );
    if (
      !scale.every((v) => Number.isFinite(v) && v > 0) ||
      !domainMin.every(Number.isFinite) ||
      !max.every(Number.isFinite)
    )
      throw new RangeError(
        "Color LUT domains must have finite increasing endpoints on each axis.",
      );
    const columns = Math.ceil(Math.sqrt(size)),
      width = size * columns,
      height = size * Math.ceil(size / columns);
    this.uniforms = {
      domainMin,
      domainScale: scale,
      layoutInfo: [size, columns, 1 / width, 1 / height],
      strength: 1,
    };
    this.intensity = intensity;
    const pixels = numeric
      ? new Uint16Array(4 * width * height)
      : new Uint8Array(4 * width * height);
    if (numeric) {
      packFloatSamples(source.rgb, size, columns, width, pixels as Uint16Array);
    } else {
      for (let z = 0; z < size; z++) {
        const tile = (Math.floor(z / columns) * width + (z % columns)) * size;
        for (let y = 0; y < size; y++) {
          const from = (z * size + y) * size;
          pixels.set(
            source.data.subarray(4 * from, 4 * (from + size)),
            4 * (tile + y * width),
          );
        }
      }
    }
    this.textures = {
      lut: new Texture({
        width,
        height,
        format: numeric ? "rgba16float" : "rgba8unorm",
        filter: "linear",
        colorSpace: "linear",
        wrap: "clamp-to-edge",
        data: new Uint8Array(pixels.buffer),
      }),
    };
    this.graph = graph ??= gradeGraph();
  }
  /** Updates or resizes a floating-point table while keeping its graph and texture binding. */
  setSamples(rgb: Float32Array, nextSize = this.uniforms.layoutInfo[0]): void {
    const texture = this.textures.lut;
    const [size, columns] = this.uniforms.layoutInfo;
    const bytes = texture.source.data;
    if (
      texture.disposed ||
      texture.format !== "rgba16float" ||
      !bytes ||
      texture.dimension !== "2d" ||
      texture.width !== size * columns ||
      texture.height !== size * Math.ceil(size / columns)
    )
      throw new Error("Updating samples requires a live floating-point LUT.");
    if (nextSize !== size) {
      if (
        !Number.isSafeInteger(nextSize) ||
        nextSize < 2 ||
        rgb.length !== 3 * nextSize ** 3
      )
        throw new RangeError(
          "Color LUT samples must match the requested size.",
        );
      const columns = Math.ceil(Math.sqrt(nextSize));
      const width = columns * nextSize,
        height = Math.ceil(nextSize / columns) * nextSize;
      const pixels = new Uint16Array(4 * width * height);
      packFloatSamples(rgb, nextSize, columns, width, pixels);
      texture.source = {
        ...texture.source,
        width,
        height,
        data: new Uint8Array(pixels.buffer),
      };
      this.uniforms.layoutInfo.splice(
        0,
        4,
        nextSize,
        columns,
        1 / width,
        1 / height,
      );
      return;
    }
    // A replaced byte view can start at an odd offset. Pack aligned words before copying it back.
    const packed =
      bytes.byteOffset % 2 === 0 ? bytes : new Uint8Array(bytes.byteLength);
    packFloatSamples(
      rgb,
      size,
      columns,
      texture.width,
      new Uint16Array(packed.buffer, packed.byteOffset, packed.byteLength / 2),
    );
    if (packed !== bytes) bytes.set(packed);
    texture.markDirty();
  }

  get intensity(): number {
    return this.uniforms.strength;
  }
  set intensity(value: number) {
    if (!Number.isFinite(value) || value < 0 || value > 1)
      throw new RangeError("Color LUT intensity must be in [0,1].");
    this.uniforms.strength = value;
  }
  dispose(): void {
    this.textures.lut.dispose();
  }
}

function packFloatSamples(
  rgb: Float32Array,
  size: number,
  columns: number,
  width: number,
  pixels: Uint16Array,
): void {
  if (rgb.length !== 3 * size ** 3 || !rgb.every(Number.isFinite))
    throw new RangeError(
      "Color LUT samples must be finite and match the cubic lattice.",
    );
  for (let z = 0; z < size; z++) {
    const tile = (Math.floor(z / columns) * width + (z % columns)) * size;
    for (let y = 0; y < size; y++) {
      const from = (z * size + y) * size,
        to = (tile + y * width) * 4;
      for (let x = 0; x < size; x++) {
        for (let c = 0; c < 3; c++)
          pixels[to + 4 * x + c] = encodeFloat16(rgb[3 * (from + x) + c]);
        pixels[to + 4 * x + 3] = 0x3c00;
      }
    }
  }
}
