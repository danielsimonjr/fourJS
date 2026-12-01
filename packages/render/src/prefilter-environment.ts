import { cubeFaceRay } from "./cube-face-ray.js";
import { srgbToLinear, Vector3 } from "@fourjs/math";
import { decodeFloat16, encodeFloat16, float16Words } from "./float16.js";
import { SHADOW_CUBE_FACES } from "./shadow-atlas.js";
import { Texture, type TextureSource } from "./texture.js";

type RadianceFaces = {
  readonly width: number;
  readonly height: number;
  readonly data: Float32Array;
};

/** Bakes an optionally preblurred base cube and a GGX-filtered linear HDR mip for each equally spaced roughness. */
export function createPrefilteredEnvironment(
  cube: Texture | RadianceFaces,
  options: {
    readonly faceSize?: number;
    readonly samples?: number;
    readonly sigma?: number;
    readonly target?: Texture;
  } = {},
): Texture {
  const target = options.target;
  if (target && (target.disposed || target.dimension !== "cube"))
    throw new RangeError("Prefilter target must be a live cube texture.");
  const size =
    options.faceSize ??
    target?.width ??
    Math.max(16, Math.min(128, cube.width));
  const samples = options.samples ?? 128;
  if (
    !Number.isSafeInteger(size) ||
    size < 1 ||
    size > 1024 ||
    !Number.isSafeInteger(samples) ||
    samples < 2 ||
    samples > 2048
  ) {
    throw new RangeError(
      "Prefilter faceSize must be 1–1024 and samples must be 2–2048.",
    );
  }
  const sigma = options.sigma ?? 0;
  if (!Number.isFinite(sigma) || sigma < 0)
    throw new RangeError(
      "Prefilter sigma must be a finite nonnegative angle in radians.",
    );
  const { width, height, data } = cube;
  if (
    !Number.isSafeInteger(width) ||
    width < 1 ||
    width !== height ||
    !data ||
    ("dimension" in cube && cube.dimension !== "cube")
  ) {
    throw new RangeError("Expected six square linear HDR faces.");
  }
  let source: Float32Array;
  if (data instanceof Float32Array) source = data;
  else if ("format" in cube && cube.format === "rgba8unorm") {
    const srgb = cube.colorSpace === "srgb";
    source = Float32Array.from(data, (byte, index) => {
      const normalized = byte / 255;
      return srgb && index % 4 !== 3 ? srgbToLinear(normalized) : normalized;
    });
  } else if ("format" in cube && cube.format === "rgba16float")
    source = Float32Array.from(float16Words(data), decodeFloat16);
  else
    throw new RangeError(
      "Expected a float32 cube or a readable RGBA8 or RGBA16F cube texture.",
    );
  if (source.length !== width * width * 24 || !source.every(Number.isFinite))
    throw new RangeError("Invalid HDR cube face data.");
  if (sigma > 0) {
    let sampler = new CubeSampler(source, width);
    for (let pass = 0; pass < 2; pass++) {
      const blurred = filterLevel(
        [sampler],
        size,
        gaussianLobe(sigma, sampler),
      );
      source = Float32Array.from(float16Words(blurred), decodeFloat16);
      sampler = new CubeSampler(source, size);
    }
  }
  const samplers = sourcePyramid(source, sigma > 0 ? size : width);
  const levels: Uint8Array[] = [];
  const maxLod = Math.floor(Math.log2(size));
  for (let level = 0; level <= maxLod; level++) {
    levels.push(
      filterLevel(
        samplers,
        Math.max(1, size >> level),
        level === 0 ? [] : sampleLobe(level / maxLod, samples, samplers),
      ),
    );
  }
  const filtered: TextureSource = {
    width: size,
    height: size,
    dimension: "cube",
    format: "rgba16float",
    colorSpace: "linear",
    data: levels[0],
    radianceMips: levels.slice(1),
    filter: "linear",
    mipmaps: true,
    minFilter: "linear-mipmap-linear",
  };
  if (!target) return new Texture(filtered);
  target.source = filtered;
  return target;
}

function faceOf(x: number, y: number, z: number): number {
  const ax = Math.abs(x),
    ay = Math.abs(y),
    az = Math.abs(z);
  if (ax >= ay && ax >= az) return x >= 0 ? 0 : 1;
  if (ay >= az) return y >= 0 ? 2 : 3;
  return z >= 0 ? 4 : 5;
}

/** Seam-aware bilinear sampler over the six native face arrays. */
class CubeSampler {
  readonly #data: Float32Array;
  readonly edge: number;
  readonly #ray = new Vector3();
  constructor(data: Float32Array, edge: number) {
    this.#data = data;
    this.edge = edge;
  }

  #pixel(
    axis: readonly number[],
    x: number,
    y: number,
    z: number,
    major: number,
  ): number {
    return (
      (1 - (x * axis[0] + y * axis[1] + z * axis[2]) / major) *
        this.edge *
        0.5 -
      0.5
    );
  }

  #offset(face: number, col: number, row: number): number {
    const size = this.edge;
    if (col < 0 || row < 0 || col >= size || row >= size) {
      const { x, y, z } = cubeFaceRay(
        face,
        1 - (2 * (col + 0.5)) / size,
        1 - (2 * (row + 0.5)) / size,
        this.#ray,
      );
      face = faceOf(x, y, z);
      const { right, up } = SHADOW_CUBE_FACES[face];
      const major = Math.max(Math.abs(x), Math.abs(y), Math.abs(z));
      col = Math.min(
        size - 1,
        Math.max(0, Math.round(this.#pixel(right, x, y, z, major))),
      );
      row = Math.min(
        size - 1,
        Math.max(0, Math.round(this.#pixel(up, x, y, z, major))),
      );
    }
    return 4 * ((face * size + row) * size + col);
  }

  sample(x: number, y: number, z: number, out: Vector3): void {
    const face = faceOf(x, y, z),
      { right, up } = SHADOW_CUBE_FACES[face];
    const major = Math.max(Math.abs(x), Math.abs(y), Math.abs(z));
    const px = this.#pixel(right, x, y, z, major),
      py = this.#pixel(up, x, y, z, major);
    const col = Math.floor(px),
      row = Math.floor(py),
      fx = px - col,
      fy = py - row;
    const a = this.#offset(face, col, row),
      b = this.#offset(face, col + 1, row),
      c = this.#offset(face, col, row + 1),
      d = this.#offset(face, col + 1, row + 1);
    const data = this.#data;
    const wa = (1 - fx) * (1 - fy),
      wb = fx * (1 - fy),
      wc = (1 - fx) * fy,
      wd = fx * fy;
    out.set(
      data[a] * wa + data[b] * wb + data[c] * wc + data[d] * wd,
      data[a + 1] * wa + data[b + 1] * wb + data[c + 1] * wc + data[d + 1] * wd,
      data[a + 2] * wa + data[b + 2] * wb + data[c + 2] * wc + data[d + 2] * wd,
    );
  }
}

/** Solid-angle-weighted source mip pyramid for the footprint of each GGX sample. */
function sourcePyramid(data: Float32Array, edge: number): CubeSampler[] {
  const samplers = [new CubeSampler(data, edge)];
  while (edge > 1) {
    const next = Math.max(1, Math.floor(edge / 2));
    const filtered = new Float32Array(24 * next * next);
    for (let face = 0; face < 6; face++)
      for (let row = 0; row < next; row++)
        for (let col = 0; col < next; col++) {
          const out = 4 * ((face * next + row) * next + col);
          let sum = 0;
          // Cover every input texel, including the last row/column of an odd-sized face.
          for (
            let y = Math.floor((row * edge) / next);
            y < Math.floor(((row + 1) * edge) / next);
            y++
          ) {
            for (
              let x = Math.floor((col * edge) / next);
              x < Math.floor(((col + 1) * edge) / next);
              x++
            ) {
              const a = (2 * (x + 0.5)) / edge - 1,
                b = (2 * (y + 0.5)) / edge - 1;
              const w = (1 + a * a + b * b) ** -1.5,
                index = 4 * ((face * edge + y) * edge + x);
              for (let c = 0; c < 3; c++)
                filtered[out + c] += w * data[index + c];
              sum += w;
            }
          }
          for (let c = 0; c < 3; c++) filtered[out + c] /= sum;
        }
    data = filtered;
    edge = next;
    samplers.push(new CubeSampler(data, edge));
  }
  return samplers;
}

interface LobeSample {
  readonly direction: Vector3;
  readonly weight: number;
  readonly sampler: CubeSampler;
}

/** GGX-distributed half-vectors reflected about a normal-incidence view, weighted by N·L. */
function sampleLobe(
  roughness: number,
  samples: number,
  samplers: CubeSampler[],
): LobeSample[] {
  const alpha2 = roughness ** 4;
  const lobe: LobeSample[] = [];
  for (let i = 0; i < samples; i++) {
    const u = (i + 0.5) / samples;
    const hz2 = (1 - u) / (1 + (alpha2 - 1) * u),
      z = 2 * hz2 - 1;
    if (z <= 0) continue;
    const radius = 2 * Math.sqrt(hz2 * (1 - hz2)),
      phi = i * Math.PI * (3 - Math.sqrt(5));
    // p(L)=D(H)/4 when the view and normal coincide. Match the sample
    // footprint to an input mip so small, bright HDR texels retain their energy.
    const pdf = alpha2 / (4 * Math.PI * (1 + (alpha2 - 1) * hz2) ** 2);
    const texelAngle = (4 * Math.PI) / (6 * samplers[0].edge ** 2);
    const lod = Math.max(
      0,
      Math.min(
        samplers.length - 1,
        Math.round(0.5 * Math.log2(1 / (samples * pdf * texelAngle))),
      ),
    );
    lobe.push({
      direction: new Vector3(radius * Math.cos(phi), radius * Math.sin(phi), z),
      sampler: samplers[lod],
      weight: z,
    });
  }
  return lobe;
}

/** Two passes with equal variance approximate a spherical Gaussian of the requested width. */
function gaussianLobe(sigma: number, sampler: CubeSampler): LobeSample[] {
  const deviation = Math.min(sigma, Math.PI) / Math.SQRT2;
  const limit = Math.min(3, Math.PI / deviation);
  const mass = -Math.expm1(-0.5 * limit * limit);
  return Array.from({ length: 20 }, (_, i) => {
    const theta =
      deviation * Math.sqrt(-2 * Math.log1p(-((i + 0.5) / 20) * mass));
    const phi = i * Math.PI * (3 - Math.sqrt(5));
    const radius = Math.sin(theta);
    return {
      direction: new Vector3(
        radius * Math.cos(phi),
        radius * Math.sin(phi),
        Math.cos(theta),
      ),
      weight: theta === 0 ? 1 : radius / theta,
      sampler,
    };
  });
}

function filterLevel(
  samplers: CubeSampler[],
  edge: number,
  lobe: LobeSample[],
): Uint8Array {
  const pixels = new Uint16Array(24 * edge * edge);
  const baseSampler =
    samplers[
      Math.max(
        0,
        Math.min(
          samplers.length - 1,
          Math.round(Math.log2(samplers[0].edge / edge)),
        ),
      )
    ];
  const n = new Vector3(),
    tangent = new Vector3(),
    bitangent = new Vector3(),
    rgb = new Vector3(),
    sum = new Vector3();
  const weight = lobe.reduce((total, v) => total + v.weight, 0);
  let index = 0;
  for (let f = 0; f < 6; f++)
    for (let row = 0; row < edge; row++)
      for (let col = 0; col < edge; col++) {
        cubeFaceRay(
          f,
          1 - (2 * (col + 0.5)) / edge,
          1 - (2 * (row + 0.5)) / edge,
          n,
        ).normalize();
        if (!lobe.length) {
          baseSampler.sample(n.x, n.y, n.z, sum);
        } else {
          if (Math.abs(n.z) < 0.99) tangent.set(-n.y, n.x, 0).normalize();
          else tangent.set(0, -n.z, n.y).normalize();
          bitangent.crossVectors(n, tangent);
          sum.set(0, 0, 0);
          for (const { direction: l, sampler, weight: sampleWeight } of lobe) {
            sampler.sample(
              tangent.x * l.x + bitangent.x * l.y + n.x * l.z,
              tangent.y * l.x + bitangent.y * l.y + n.y * l.z,
              tangent.z * l.x + bitangent.z * l.y + n.z * l.z,
              rgb,
            );
            sum.addScaledVector(rgb, sampleWeight);
          }
          sum.scale(1 / weight);
        }
        pixels[index++] = encodeFloat16(sum.x);
        pixels[index++] = encodeFloat16(sum.y);
        pixels[index++] = encodeFloat16(sum.z);
        pixels[index++] = 0x3c00;
      }
  return new Uint8Array(pixels.buffer);
}
