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
  #activeCubes = new Int32Array(256);
  #activeQ = new Int32Array(256);
  #ballIdx = new Int32Array(256);
  #ballVal = new Float32Array(256);
  #ballRgb = new Float32Array(256 * 3);
  readonly #edgeVertex = new Float64Array(12 * 6);
  readonly #edgeColors: Float32Array | undefined;

  constructor(resolution: number, options: { colors?: boolean } = {}) {
    if (!Number.isSafeInteger(resolution) || resolution < 4 || resolution > 256)
      throw new RangeError(
        "Marching cubes resolution must be an integer from 4 through 256.",
      );
    this.resolution = resolution;
    this.values = new Float32Array(resolution ** 3);
    if (options.colors) {
      this.palette = new Float32Array(this.values.length * 3);
      this.#edgeColors = new Float32Array(12 * 3);
    }
  }

  /** Removes all field contributions. Extracted geometry is independent. */
  reset(): void {
    this.values.fill(0);
    this.palette?.fill(0);
  }

  #cellIndex(x: number, y: number, z: number): number {
    const n = this.resolution;
    if (
      !Number.isInteger(x) ||
      !Number.isInteger(y) ||
      !Number.isInteger(z) ||
      x < 0 ||
      x >= n ||
      y < 0 ||
      y >= n ||
      z < 0 ||
      z >= n
    )
      throw new RangeError(
        "Marching cubes cell coordinates must be integer grid indices.",
      );
    return x + n * (y + n * z);
  }

  /** Reads one scalar sample by its integer grid coordinates. */
  getCell(x: number, y: number, z: number): number {
    return this.values[this.#cellIndex(x, y, z)];
  }

  /** Replaces one scalar sample without changing the other cells or their colors. */
  setCell(x: number, y: number, z: number, value: number): void {
    const index = this.#cellIndex(x, y, z);
    const sample = Math.fround(value);
    if (!Number.isFinite(sample))
      throw new RangeError("Scalar samples must fit finite Float32 storage.");
    this.values[index] = sample;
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
          if (value - value !== 0)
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
    if (
      !Number.isFinite(x) ||
      !Number.isFinite(y) ||
      !Number.isFinite(z) ||
      !Number.isFinite(strength) ||
      !Number.isFinite(subtract) ||
      subtract <= 0
    )
      throw new RangeError(
        "Metaballs require finite coordinates and strength and a positive subtraction.",
      );
    const n = this.resolution,
      magnitude = Math.abs(strength),
      radius = n * Math.sqrt(magnitude / subtract);
    const x0 = Math.max(1, Math.floor(x * n - radius));
    const x1 = Math.min(n - 1, Math.floor(x * n + radius));
    const y0 = Math.max(1, Math.floor(y * n - radius));
    const y1 = Math.min(n - 1, Math.floor(y * n + radius));
    const z0 = Math.max(1, Math.floor(z * n - radius));
    const z1 = Math.min(n - 1, Math.floor(z * n + radius));
    const palette = this.palette;
    const rgb =
      palette && (color === undefined ? [x, y, z] : linearBallColor(color));
    const sign = Math.sign(strength);
    const field = this.values;
    if (x0 >= x1 || y0 >= y1 || z0 >= z1) return;

    const r0 = rgb ? rgb[0] : 0;
    const r1 = rgb ? rgb[1] : 0;
    const r2 = rgb ? rgb[2] : 0;
    const cxn = x * n;
    const cyn = y * n;
    const czn = z * n;
    const maxR2 = magnitude / subtract;

    // Single-pass clipped sphere evaluation buffered for atomic commit on overflow.
    let ballIdx = this.#ballIdx;
    let ballVal = this.#ballVal;
    let ballRgb = this.#ballRgb;
    let cap = ballIdx.length;
    let count = 0;

    for (let k = z0; k < z1; k++) {
      const dz = k / n - z;
      const dz2 = 0.000001 + dz * dz;
      if (dz2 >= maxR2) continue;
      const rz = k - czn;
      const rz2 = rz * rz;
      const kOff = n * k;
      for (let j = y0; j < y1; j++) {
        const dy = j / n - y;
        const dyz2 = dz2 + dy * dy;
        if (dyz2 >= maxR2) continue;
        const rem = maxR2 - dyz2;
        const dxSpan = Math.sqrt(rem) * n;
        const iStart = Math.max(x0, Math.floor(cxn - dxSpan));
        const iEnd = Math.min(x1, Math.ceil(cxn + dxSpan) + 1);
        const ry = j - cyn;
        const ryz2 = rz2 + ry * ry;
        let index = iStart + n * (j + kOff);
        for (let i = iStart; i < iEnd; i++, index++) {
          const dx = i / n - x;
          const contribution = magnitude / (dyz2 + dx * dx) - subtract;
          if (contribution <= 0) continue;
          const value = Math.fround(field[index] + sign * contribution);
          if (value - value !== 0)
            throw new RangeError(
              "Metaball sum exceeds finite Float32 storage.",
            );
          if (count === cap) {
            cap <<= 1;
            const nextIdx = new Int32Array(cap);
            nextIdx.set(ballIdx);
            ballIdx = nextIdx;
            const nextVal = new Float32Array(cap);
            nextVal.set(ballVal);
            ballVal = nextVal;
            if (palette) {
              const nextRgb = new Float32Array(cap * 3);
              nextRgb.set(ballRgb);
              ballRgb = nextRgb;
            }
          }
          if (palette && rgb) {
            // r187 gives carving balls the same positive quintic palette weight as additive ones.
            const rx = i - cxn;
            const ratio = Math.sqrt(rx * rx + ryz2) / radius;
            const weight =
              1 - ratio * ratio * ratio * (ratio * (ratio * 6 - 15) + 10);
            const base = index * 3;
            const n0 = Math.fround(palette[base] + r0 * weight);
            const n1 = Math.fround(palette[base + 1] + r1 * weight);
            const n2 = Math.fround(palette[base + 2] + r2 * weight);
            if (n0 - n0 !== 0 || n1 - n1 !== 0 || n2 - n2 !== 0)
              throw new RangeError(
                "Metaball palette exceeds finite Float32 storage.",
              );
            const dst = count * 3;
            ballRgb[dst] = n0;
            ballRgb[dst + 1] = n1;
            ballRgb[dst + 2] = n2;
          }
          ballIdx[count] = index;
          ballVal[count] = value;
          count++;
        }
      }
    }

    this.#ballIdx = ballIdx;
    this.#ballVal = ballVal;
    this.#ballRgb = ballRgb;

    if (palette) {
      for (let t = 0, p = 0; t < count; t++, p += 3) {
        const idx = ballIdx[t];
        field[idx] = ballVal[t];
        const base = idx * 3;
        palette[base] = ballRgb[p];
        palette[base + 1] = ballRgb[p + 1];
        palette[base + 2] = ballRgb[p + 2];
      }
    } else {
      for (let t = 0; t < count; t++) {
        field[ballIdx[t]] = ballVal[t];
      }
    }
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
          const next = result[index];
          if (next - next !== 0)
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
    const n = this.resolution;
    const plane = n * n;
    const source = this.values;
    const result = new Float32Array(source.length);
    const nMinus1 = n - 1;

    // Fast unrolled interior (all 8 diagonal neighbors guaranteed in bounds).
    const o0 = -1 - n - plane;
    const o1 = -1 - n + plane;
    const o2 = -1 + n - plane;
    const o3 = -1 + n + plane;
    const o4 = 1 - n - plane;
    const o5 = 1 - n + plane;
    const o6 = 1 + n - plane;
    const o7 = 1 + n + plane;
    for (let z = 1; z < nMinus1; z++) {
      const zOff = z * plane;
      for (let y = 1; y < nMinus1; y++) {
        let index = 1 + y * n + zOff;
        for (let x = 1; x < nMinus1; x++, index++) {
          let value = source[index];
          value += (intensity * (source[index + o0] - value)) / 2;
          value += (intensity * (source[index + o1] - value)) / 3;
          value += (intensity * (source[index + o2] - value)) / 4;
          value += (intensity * (source[index + o3] - value)) / 5;
          value += (intensity * (source[index + o4] - value)) / 6;
          value += (intensity * (source[index + o5] - value)) / 7;
          value += (intensity * (source[index + o6] - value)) / 8;
          value += (intensity * (source[index + o7] - value)) / 9;
          result[index] = value;
          const out = result[index];
          if (out - out !== 0)
            throw new RangeError("Blur exceeds finite Float32 storage.");
        }
      }
    }

    // Boundary voxels.
    for (let z = 0; z < n; z++) {
      const zBoundary = z === 0 || z === nMinus1;
      for (let y = 0; y < n; y++) {
        const yBoundary = zBoundary || y === 0 || y === nMinus1;
        for (let x = 0; x < n; x = yBoundary ? x + 1 : x === 0 ? nMinus1 : n) {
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
          const out = result[index];
          if (out - out !== 0)
            throw new RangeError("Blur exceeds finite Float32 storage.");
        }
      }
    }
    this.values.set(result);
  }

  /** Extracts independent triangle geometry with outward unit gradient normals. The outer sample layer supplies central differences. */
  extract(
    isolation = 80,
    maxTriangles = 100_000,
    options: { uvs?: boolean; flatShading?: boolean } = {},
  ): BufferGeometry {
    return this.#polygonize(isolation, maxTriangles, options);
  }

  /** Refreshes a preallocated nonindexed triangle mesh and sets its active draw range.
   * The target supplies positions, normals and any desired UVs. A colored field also requires RGBA storage.
   * Capacity and sample validation finish before any previous surface is overwritten.
   */
  extractInto(
    target: BufferGeometry,
    isolation = 80,
    options: { flatShading?: boolean } = {},
  ): BufferGeometry {
    if (
      target.disposed ||
      target.indices ||
      target.mode !== "triangles" ||
      !target.normals ||
      (this.palette && !target.colors)
    )
      throw new RangeError(
        "Marching cubes requires live, nonindexed triangle geometry with normals and storage for the field's colors.",
      );
    return this.#polygonize(
      isolation,
      Math.min(1_000_000, Math.floor(target.vertexCount / 3)),
      { ...options, uvs: target.uvs !== undefined },
      target,
    );
  }

  #polygonize(
    isolation: number,
    maxTriangles: number,
    options: { uvs?: boolean; flatShading?: boolean },
    target?: BufferGeometry,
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
    for (let i = 0; i < field.length; i++) {
      const v = field[i];
      if (v - v !== 0)
        throw new RangeError(
          "Marching cubes field contains a nonfinite sample.",
        );
    }
    const palette = this.palette;
    if (palette) {
      for (let i = 0; i < palette.length; i++) {
        const v = palette[i];
        if (v - v !== 0)
          throw new RangeError(
            "Marching cubes palette contains a nonfinite sample.",
          );
      }
    }

    const c1 = 1;
    const c2 = n + 1;
    const c3 = n;
    const c4 = plane;
    const c5 = plane + 1;
    const c6 = plane + n + 1;
    const c7 = plane + n;
    const corner = [0, c1, c2, c3, c4, c5, c6, c7];
    const maxVerts = 3 * maxTriangles;
    const limit = n - 2;

    // Pass 1: find active surface cubes and count emitted vertices.
    let activeCubes = this.#activeCubes;
    let activeQ = this.#activeQ;
    let activeCap = activeCubes.length;
    let activeCount = 0;
    let count = 0;

    for (let z = 1; z < limit; z++) {
      const zOff = plane * z;
      const zShift = z << 16;
      for (let y = 1; y < limit; y++) {
        const yOff = n * y + zOff;
        const yzShift = zShift | (y << 8);
        for (let x = 1; x < limit; x++) {
          const q = x + yOff;
          let mask = 0;
          if (field[q] < isolation) mask |= 1;
          if (field[q + c1] < isolation) mask |= 2;
          if (field[q + c2] < isolation) mask |= 4;
          if (field[q + c3] < isolation) mask |= 8;
          if (field[q + c4] < isolation) mask |= 16;
          if (field[q + c5] < isolation) mask |= 32;
          if (field[q + c6] < isolation) mask |= 64;
          if (field[q + c7] < isolation) mask |= 128;
          if (mask === 0 || mask === 255) continue;
          const edges = marchingCubesCases[mask];
          const eLen = edges.length;
          if (eLen === 0) continue;
          count += eLen;
          if (count > maxVerts)
            throw new RangeError("Marching cubes exceeds the triangle budget.");
          if (activeCount === activeCap) {
            activeCap <<= 1;
            const nextCubes = new Int32Array(activeCap);
            nextCubes.set(activeCubes);
            activeCubes = nextCubes;
            const nextQ = new Int32Array(activeCap);
            nextQ.set(activeQ);
            activeQ = nextQ;
          }
          activeCubes[activeCount] = (mask << 24) | yzShift | x;
          activeQ[activeCount] = q;
          activeCount++;
        }
      }
    }
    this.#activeCubes = activeCubes;
    this.#activeQ = activeQ;

    const positions = target?.positions ?? new Float32Array(count * 3);
    const normals = target?.normals ?? new Float32Array(count * 3);
    const colors = palette
      ? (target?.colors ?? new Float32Array(count * 4))
      : undefined;
    const edgeColors = this.#edgeColors;
    const vertex = this.#edgeVertex;
    const flatShading = !!options.flatShading;

    // Pass 2: polygonize only active surface cubes.
    let out = 0;
    let colorOut = 0;
    for (let idx = 0; idx < activeCount; idx++) {
      const packed = activeCubes[idx];
      const q = activeQ[idx];
      const x = packed & 255;
      const y = (packed >>> 8) & 255;
      const z = (packed >>> 16) & 255;
      const edges = marchingCubesCases[packed >>> 24];
      const eLen = edges.length;
      let computed = 0;

      for (let ei = 0; ei < eLen; ei++) {
        const edge = edges[ei];
        const offset = edge * 6;
        const bit = 1 << edge;
        if ((computed & bit) === 0) {
          computed |= bit;
          const a = start[edge];
          const b = end[edge];
          const p = q + corner[a];
          const r = q + corner[b];
          const fp = field[p];
          const t = (isolation - fp) / (field[r] - fp);
          vertex[offset] = (2 * (x + cx[a] + t * (cx[b] - cx[a]))) / n - 1;
          vertex[offset + 1] = (2 * (y + cy[a] + t * (cy[b] - cy[a]))) / n - 1;
          vertex[offset + 2] = (2 * (z + cz[a] + t * (cz[b] - cz[a]))) / n - 1;

          const gx0 = field[p - 1] - field[p + 1];
          const gx1 = field[r - 1] - field[r + 1];
          let gx = gx0 + (gx1 - gx0) * t;
          const gy0 = field[p - n] - field[p + n];
          const gy1 = field[r - n] - field[r + n];
          let gy = gy0 + (gy1 - gy0) * t;
          const gz0 = field[p - plane] - field[p + plane];
          const gz1 = field[r - plane] - field[r + plane];
          let gz = gz0 + (gz1 - gz0) * t;

          if (!flatShading) {
            const lenSq = gx * gx + gy * gy + gz * gz;
            const length =
              lenSq > 1e-300 && lenSq < 1e300
                ? Math.sqrt(lenSq)
                : Math.hypot(gx, gy, gz);
            if (length) {
              gx /= length;
              gy /= length;
              gz /= length;
            }
          }
          vertex[offset + 3] = gx;
          vertex[offset + 4] = gy;
          vertex[offset + 5] = gz;

          if (palette && edgeColors) {
            const p3 = p * 3;
            const r3 = r * 3;
            const e3 = edge * 3;
            const c0 = palette[p3];
            const c1p = palette[p3 + 1];
            const c2p = palette[p3 + 2];
            edgeColors[e3] = c0 + (palette[r3] - c0) * t;
            edgeColors[e3 + 1] = c1p + (palette[r3 + 1] - c1p) * t;
            edgeColors[e3 + 2] = c2p + (palette[r3 + 2] - c2p) * t;
          }
        }
        positions[out] = vertex[offset];
        positions[out + 1] = vertex[offset + 1];
        positions[out + 2] = vertex[offset + 2];
        if (!flatShading) {
          normals[out] = vertex[offset + 3];
          normals[out + 1] = vertex[offset + 4];
          normals[out + 2] = vertex[offset + 5];
        }
        out += 3;
        if (colors && edgeColors) {
          const e3 = edge * 3;
          colors[colorOut] = edgeColors[e3];
          colors[colorOut + 1] = edgeColors[e3 + 1];
          colors[colorOut + 2] = edgeColors[e3 + 2];
          colors[colorOut + 3] = 1;
          colorOut += 4;
        }
      }
      if (flatShading) {
        // Keep gradients in double precision until their mean is normalized.
        let dest = out - eLen * 3;
        for (let i = 0; i < eLen; i += 3) {
          const a = edges[i] * 6 + 3;
          const b = edges[i + 1] * 6 + 3;
          const c = edges[i + 2] * 6 + 3;
          const nx = vertex[a] + vertex[b] + vertex[c];
          const ny = vertex[a + 1] + vertex[b + 1] + vertex[c + 1];
          const nz = vertex[a + 2] + vertex[b + 2] + vertex[c + 2];
          const lenSq = nx * nx + ny * ny + nz * nz;
          const length =
            lenSq > 1e-300 && lenSq < 1e300
              ? Math.sqrt(lenSq)
              : Math.hypot(nx, ny, nz) || 1;
          const fnx = nx / length;
          const fny = ny / length;
          const fnz = nz / length;
          normals[dest] = fnx;
          normals[dest + 1] = fny;
          normals[dest + 2] = fnz;
          normals[dest + 3] = fnx;
          normals[dest + 4] = fny;
          normals[dest + 5] = fnz;
          normals[dest + 6] = fnx;
          normals[dest + 7] = fny;
          normals[dest + 8] = fnz;
          dest += 9;
        }
      }
    }

    const uvs = options.uvs
      ? (target?.uvs ?? new Float32Array(count * 2))
      : undefined;
    if (uvs) {
      for (let i = 0, u = 0, p = 0; i < count; i++, u += 2, p += 3) {
        uvs[u] = positions[p];
        uvs[u + 1] = positions[p + 2];
      }
    }
    if (target) {
      target.setDrawRange(0, count);
      target.markDirty();
      return target;
    }
    return new BufferGeometry({ positions, normals, uvs, colors });
  }
}
