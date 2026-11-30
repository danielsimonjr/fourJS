import { parseColorRGB, srgbToLinear, type ColorRGB } from "@fourjs/math";
import { BufferGeometry } from "./buffer-geometry.js";
import { marchingCubesCases } from "./marching-cubes-cases.js";

// Each axis-oriented edge is listed from lower to higher grid coordinate.
const start = [0, 1, 3, 0, 4, 5, 7, 4, 0, 1, 2, 3];
const end = [1, 2, 2, 3, 5, 6, 6, 7, 4, 5, 6, 7];
const cx = [0, 1, 1, 0, 0, 1, 1, 0],
  cy = [0, 0, 1, 1, 0, 0, 1, 1],
  cz = [0, 0, 0, 0, 1, 1, 1, 1];

type BallColor =
  | readonly [number, number, number]
  | { readonly r: number; readonly g: number; readonly b: number }
  | number
  | string;
function linearBallColor(color: BallColor): ColorRGB {
  if (typeof color === "string" || typeof color === "number") {
    if (
      typeof color === "number" &&
      (!Number.isSafeInteger(color) || color < 0 || color > 0xffffff)
    )
      throw new RangeError(
        "Expected a packed sRGB color from 0 through 0xffffff.",
      );
    const c =
      typeof color === "string"
        ? parseColorRGB(color)
        : [
            (color >> 16) / 255,
            ((color >> 8) & 255) / 255,
            (color & 255) / 255,
          ];
    return [srgbToLinear(c[0]), srgbToLinear(c[1]), srgbToLinear(c[2])];
  }
  const rgb: ColorRGB =
    "r" in color
      ? [color.r, color.g, color.b]
      : [
          Math.min(1, Math.abs(color[0])),
          Math.min(1, Math.abs(color[1])),
          Math.min(1, Math.abs(color[2])),
        ];
  if (!rgb.every(Number.isFinite))
    throw new RangeError("Metaball color must be finite.");
  return rgb;
}
/** A bounded cubic scalar field. Larger values denote the inside of a surface. */
export class MarchingCubesField {
  /** Packed samples, addressed by x + resolution * (y + resolution * z). */
  readonly values: Float32Array;
  /** Samples per axis, including the outer layer used for gradient evaluation. */
  readonly resolution: number;
  /** Per-sample additive linear RGB, in the same grid order as values. Allocated only for colored fields. */
  readonly palette: Float32Array | undefined;
  constructor(resolution: number, options: { colors?: boolean } = {}) {
    if (!Number.isSafeInteger(resolution) || resolution < 4 || resolution > 256)
      throw new RangeError(
        "Marching cubes resolution must be an integer from 4 through 256.",
      );
    this.resolution = resolution;
    this.values = new Float32Array(resolution ** 3);
    if (options.colors) this.palette = new Float32Array(this.values.length * 3);
  }

  /** Removes all field contributions. Extracted geometry is independent. */
  reset(): void {
    this.values.fill(0);
    this.palette?.fill(0);
  }

  /** Samples a function at native coordinates (2 × grid index / resolution − 1). */
  sample(scalar: (x: number, y: number, z: number) => number): void {
    const n = this.resolution,
      sampled = new Float32Array(this.values.length);
    let i = 0;
    for (let z = 0; z < n; z++)
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          const value = Math.fround(
            scalar((2 * x) / n - 1, (2 * y) / n - 1, (2 * z) / n - 1),
          );
          if (!Number.isFinite(value))
            throw new RangeError(
              "Scalar samples must fit finite Float32 storage.",
            );
          sampled[i++] = value;
        }
    this.values.set(sampled);
  }

  /** Adds a reciprocal metaball in normalized [0,1] coordinates. Negative strength carves density. Colored fields add a quintic-weighted tint, defaulting to these coordinates. */
  addBall(
    x: number,
    y: number,
    z: number,
    strength: number,
    subtract: number,
    color?: BallColor,
  ): void {
    if (![x, y, z, strength, subtract].every(Number.isFinite) || subtract <= 0)
      throw new RangeError(
        "Metaballs require finite coordinates and strength and a positive subtraction.",
      );
    const n = this.resolution,
      magnitude = Math.abs(strength),
      radius = n * Math.sqrt(magnitude / subtract);
    const low = (v: number) => Math.max(1, Math.floor(v * n - radius));
    const high = (v: number) => Math.min(n - 1, Math.floor(v * n + radius));
    const x0 = low(x),
      x1 = high(x),
      y0 = low(y),
      y1 = high(y),
      z0 = low(z),
      z1 = high(z);
    const palette = this.palette,
      rgb =
        palette && (color === undefined ? [x, y, z] : linearBallColor(color));
    const sign = Math.sign(strength);
    const field = this.values;
    function apply(commit: boolean) {
      for (let k = z0; k < z1; k++)
        for (let j = y0; j < y1; j++)
          for (let i = x0; i < x1; i++) {
            const dx = i / n - x,
              dy = j / n - y,
              dz = k / n - z;
            const contribution =
              magnitude / (0.000001 + dx * dx + dy * dy + dz * dz) - subtract;
            if (contribution <= 0) continue;
            const index = i + n * (j + n * k);
            const value = Math.fround(field[index] + sign * contribution);
            if (!Number.isFinite(value))
              throw new RangeError(
                "Metaball sum exceeds finite Float32 storage.",
              );
            if (palette && rgb) {
              // r187 gives carving balls the same positive quintic palette weight as additive ones.
              const rx = i - x * n,
                ry = j - y * n,
                rz = k - z * n;
              const ratio = Math.sqrt(rx * rx + ry * ry + rz * rz) / radius;
              const weight =
                1 - ratio * ratio * ratio * (ratio * (ratio * 6 - 15) + 10);
              for (let c = 0; c < 3; c++) {
                const offset = index * 3 + c,
                  next = Math.fround(palette[offset] + rgb[c] * weight);
                if (!Number.isFinite(next))
                  throw new RangeError(
                    "Metaball palette exceeds finite Float32 storage.",
                  );
                if (commit) palette[offset] = next;
              }
            }
            if (commit) field[index] = value;
          }
    }
    apply(false);
    apply(true);
  }

  /** Adds an axis-aligned reciprocal field measured from the low side of the grid. */
  addPlane(axis: "x" | "y" | "z", strength: number, subtract: number): void {
    const n = this.resolution;
    const stride =
      axis === "x" ? 1 : axis === "y" ? n : axis === "z" ? n * n : 0;
    if (
      !stride ||
      !Number.isFinite(strength) ||
      !Number.isFinite(subtract) ||
      subtract <= 0
    )
      throw new RangeError(
        "Invalid field plane axis, strength or subtraction.",
      );
    if (strength <= 0) return;
    const result = this.values.slice();
    const depth = Math.min(n, n * Math.sqrt(strength / subtract));
    for (let layer = 0; layer < depth; layer++) {
      const distance = layer / n;
      const contribution = strength / (0.0001 + distance * distance) - subtract;
      if (contribution <= 0) continue;
      for (
        let block = layer * stride;
        block < result.length;
        block += n * stride
      )
        for (let offset = 0; offset < stride; offset++) {
          const index = block + offset;
          result[index] += contribution;
          if (!Number.isFinite(result[index]))
            throw new RangeError(
              "Plane contribution exceeds finite Float32 storage.",
            );
        }
    }
    this.values.set(result);
  }

  /** Blends each sample with its in-bounds diagonal neighbors using one field snapshot. */
  blur(intensity = 1): void {
    if (!Number.isFinite(intensity))
      throw new RangeError("Blur intensity must be finite.");
    const n = this.resolution,
      source = this.values,
      result = new Float32Array(source.length);
    for (let z = 0; z < n; z++)
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          const index = x + n * (y + n * z);
          let value = source[index],
            count = 1;
          for (let nx = x - 1; nx <= x + 1; nx += 2) {
            if (nx < 0 || nx >= n) continue;
            for (let ny = y - 1; ny <= y + 1; ny += 2) {
              if (ny < 0 || ny >= n) continue;
              for (let nz = z - 1; nz <= z + 1; nz += 2) {
                if (nz < 0 || nz >= n) continue;
                const neighbor = source[nx + n * (ny + n * nz)];
                value += (intensity * (neighbor - value)) / ++count;
              }
            }
          }
          result[index] = value;
          if (!Number.isFinite(result[index]))
            throw new RangeError("Blur exceeds finite Float32 storage.");
        }
    this.values.set(result);
  }

  /** Extracts independent triangle geometry with outward unit gradient normals. The outer sample layer supplies central differences. */
  extract(
    isolation = 80,
    maxTriangles = 100_000,
    options: { uvs?: boolean; flatShading?: boolean } = {},
  ): BufferGeometry {
    if (
      !Number.isFinite(isolation) ||
      !Number.isSafeInteger(maxTriangles) ||
      maxTriangles < 0 ||
      maxTriangles > 1_000_000
    )
      throw new RangeError(
        "Invalid marching cubes isolation or triangle budget (0 through 1000000).",
      );
    const field = this.values,
      n = this.resolution,
      plane = n * n;
    if (!field.every(Number.isFinite))
      throw new RangeError("Marching cubes field contains a nonfinite sample.");
    const corner = [0, 1, n + 1, n, plane, plane + 1, plane + n + 1, plane + n];
    const strides = [1, n, plane];
    function visit(
      process: (
        q: number,
        x: number,
        y: number,
        z: number,
        edges: readonly number[],
      ) => void,
    ) {
      for (let z = 1; z < n - 2; z++)
        for (let y = 1; y < n - 2; y++)
          for (let x = 1; x < n - 2; x++) {
            const q = x + n * y + plane * z;
            let mask = 0;
            for (let c = 0; c < 8; c++)
              if (field[q + corner[c]] < isolation) mask |= 1 << c;
            const edges = marchingCubesCases[mask];
            if (edges.length) process(q, x, y, z, edges);
          }
    }
    // Count first so the budget applies before allocating either output stream.
    let count = 0;
    visit((_q, _x, _y, _z, edges) => {
      count += edges.length;
      if (count > 3 * maxTriangles)
        throw new RangeError("Marching cubes exceeds the triangle budget.");
    });
    const positions = new Float32Array(count * 3),
      normals = new Float32Array(count * 3);
    const palette = this.palette,
      colors = palette ? new Float32Array(count * 4) : undefined,
      edgeColors = palette ? new Float32Array(12 * 3) : undefined;
    if (palette && !palette.every(Number.isFinite))
      throw new RangeError(
        "Marching cubes palette contains a nonfinite sample.",
      );
    const vertex = new Float64Array(12 * 6);
    let out = 0;
    visit((q, x, y, z, edges) => {
      let computed = 0;
      for (const edge of edges) {
        const offset = 6 * edge;
        if (!(computed & (1 << edge))) {
          computed |= 1 << edge;
          const a = start[edge],
            b = end[edge],
            p = q + corner[a],
            r = q + corner[b];
          const t = (isolation - field[p]) / (field[r] - field[p]);
          vertex[offset] = (2 * (x + cx[a] + t * (cx[b] - cx[a]))) / n - 1;
          vertex[offset + 1] = (2 * (y + cy[a] + t * (cy[b] - cy[a]))) / n - 1;
          vertex[offset + 2] = (2 * (z + cz[a] + t * (cz[b] - cz[a]))) / n - 1;
          for (let j = 0; j < 3; j++) {
            if (palette && edgeColors)
              edgeColors[edge * 3 + j] =
                palette[p * 3 + j] +
                (palette[r * 3 + j] - palette[p * 3 + j]) * t;
            const step = strides[j];
            const g0 = field[p - step] - field[p + step],
              g1 = field[r - step] - field[r + step];
            vertex[offset + 3 + j] = g0 + (g1 - g0) * t;
          }
          if (!options.flatShading) {
            const length = Math.hypot(
              vertex[offset + 3],
              vertex[offset + 4],
              vertex[offset + 5],
            );
            if (length)
              for (let j = 3; j < 6; j++) vertex[offset + j] /= length;
          }
        }
        for (let j = 0; j < 3; j++) {
          positions[out + j] = vertex[offset + j];
          normals[out + j] = vertex[offset + 3 + j];
        }
        if (colors && edgeColors) {
          const dest = (out / 3) * 4;
          for (let c = 0; c < 3; c++)
            colors[dest + c] = edgeColors[edge * 3 + c];
          colors[dest + 3] = 1;
        }
        out += 3;
      }
    });
    // Flat shading uses the mean of the three raw gradients, preserving their relative strengths.
    if (options.flatShading) {
      for (let i = 0; i < normals.length; i += 9) {
        const x = normals[i] + normals[i + 3] + normals[i + 6];
        const y = normals[i + 1] + normals[i + 4] + normals[i + 7];
        const z = normals[i + 2] + normals[i + 5] + normals[i + 8];
        const length = Math.hypot(x, y, z) || 1;
        for (let j = i; j < i + 9; j += 3) {
          normals[j] = x / length;
          normals[j + 1] = y / length;
          normals[j + 2] = z / length;
        }
      }
    }
    const uvs = options.uvs ? new Float32Array(count * 2) : undefined;
    if (uvs) {
      for (let i = 0; i < count; i++) {
        uvs[2 * i] = positions[3 * i];
        uvs[2 * i + 1] = positions[3 * i + 2];
      }
    }
    return new BufferGeometry({ positions, normals, uvs, colors });
  }
}
