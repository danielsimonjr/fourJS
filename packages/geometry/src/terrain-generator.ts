/**
 * Height field and erosion adapted from Three.js r187 TerrainGenerator.
 * The MIT License
 *
 * Copyright © 2010-2026 three.js authors
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in
 * all copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
 * THE SOFTWARE.
 */
import { createMulberry32, improvedNoise } from "@fourjs/math";
import { BufferGeometry } from "./buffer-geometry.js";
const defaults = {
  seed: 1,
  size: 200, // world units across the square patch
  segments: 192, // grid quads per side; vertices = ( segments + 1 )²
  heightScale: 65, // peak-to-valley exaggeration, in world units
  frequency: 0.01, // base noise frequency ( the footprint of a mountain )
  octaves: 5,
  lacunarity: 1.97, // per-octave frequency step; off 2 so octaves don't grid-lock
  gain: 0.5, // per-octave amplitude step ( persistence )
  erosion: 0.7, // derivative damping: higher flattens valleys and sharpens ridges
  warp: 0.35, // domain-warp strength ( noise units ): bends ridges and valleys
  valleyBias: 1.2, // power curve over the height, to flatten the mist floor
  seaLevel: 0.15, // 0..1, subtracted before scaling so the valley floor sinks below y = 0
  talus: 1, // thermal-erosion angle of repose ( rise / run ): lower settles flatter
  talusPasses: 12, // thermal-erosion iterations ( 0 = off )
};
/** Seeded mountain shape, grid resolution and thermal erosion controls. */
export type TerrainOptions = Partial<typeof defaults>;
/** A baked, Y-up square terrain with clamped bilinear height queries and upward slope samples. */
export interface GeneratedTerrain {
  readonly geometry: BufferGeometry;
  readonly heights: Float32Array;
  readonly gridSize: number;
  readonly parameters: Required<TerrainOptions>;
  readonly minY: number;
  readonly maxY: number;
  sampleHeight(x: number, z: number): number;
  sampleSlope(x: number, z: number): number;
}
/** Generates a seeded mountain range. The caller owns the returned indexed geometry. */
export function generateTerrain(
  options: TerrainOptions = {},
): GeneratedTerrain {
  const p = Object.freeze({ ...defaults, ...options });
  if (
    !Object.values(p).every(Number.isFinite) ||
    p.size <= 0 ||
    !Number.isInteger(p.segments) ||
    p.segments < 1 ||
    p.segments > 1024 ||
    !Number.isInteger(p.octaves) ||
    p.octaves < 1 ||
    p.octaves > 16 ||
    !Number.isInteger(p.talusPasses) ||
    p.talusPasses < 0 ||
    p.talusPasses > 128 ||
    p.gain < 0 ||
    p.valleyBias <= 0 ||
    p.erosion < 0
  )
    throw new RangeError(
      "Invalid terrain dimensions, noise parameters or erosion limits.",
    );
  const N = p.segments + 1;
  const half = p.size / 2;

  // world coordinate of each grid line, shared by the bake and layout below
  const coord = new Float64Array(N);
  for (let i = 0; i < N; i++) coord[i] = (i / p.segments) * p.size - half;

  // bake the height grid; kept around so the surface can be sampled ( bilinearly )
  // afterwards — e.g. to sit a scattered forest on it
  const height = heightField(p);
  const heights = new Float32Array(N * N);

  for (let iz = 0; iz < N; iz++) {
    for (let ix = 0; ix < N; ix++) {
      heights[iz * N + ix] = height(coord[ix], coord[iz]);
    }
  }

  // relax slopes past the angle of repose, shedding the fractal's needle-spikes
  if (p.talusPasses > 0)
    thermalErode(heights, N, p.size / p.segments, p.talus, p.talusPasses);

  // lay the grid out flat in the XZ plane ( Y-up ) and find the height range
  const positions = new Float32Array(N * N * 3);
  const normals = new Float32Array(N * N * 3);
  const cellSize = p.size / p.segments;
  let min = Infinity,
    max = -Infinity;

  for (let iz = 0; iz < N; iz++) {
    for (let ix = 0; ix < N; ix++) {
      const o = iz * N + ix;
      const y = heights[o];

      positions[o * 3] = coord[ix];
      positions[o * 3 + 1] = y;
      positions[o * 3 + 2] = coord[iz];

      // Sample the grid's gradient so alternating triangle fans have equal weight.
      const left = Math.max(0, ix - 1),
        right = Math.min(N - 1, ix + 1);
      const back = Math.max(0, iz - 1),
        front = Math.min(N - 1, iz + 1);
      const nx =
        (heights[iz * N + left] - heights[iz * N + right]) /
        ((right - left) * cellSize);
      const nz =
        (heights[back * N + ix] - heights[front * N + ix]) /
        ((front - back) * cellSize);
      const length = Math.hypot(nx, 1, nz);
      normals[o * 3] = nx / length;
      normals[o * 3 + 1] = 1 / length;
      normals[o * 3 + 2] = nz / length;

      if (y < min) min = y;
      if (y > max) max = y;
    }
  }

  // flip the quad diagonal on every other quad, so the mesh reads as diamonds
  // rather than a one-way grain
  const IndexArray = N * N > 65535 ? Uint32Array : Uint16Array;
  const indices = new IndexArray(p.segments * p.segments * 6);
  let index = 0;

  for (let iz = 0; iz < p.segments; iz++) {
    for (let ix = 0; ix < p.segments; ix++) {
      const a = iz * N + ix,
        b = a + 1,
        c = a + N,
        d = c + 1;
      const even = (ix + iz) % 2 === 0;

      indices[index++] = a;
      indices[index++] = c;
      indices[index++] = even ? b : d;
      indices[index++] = even ? b : a;
      indices[index++] = even ? c : d;
      indices[index++] = even ? d : b;
    }
  }

  function sampleHeight(x: number, z: number): number {
    const half = p.size / 2;

    const fx = Math.max(
      0,
      Math.min(p.segments, ((x + half) / p.size) * p.segments),
    );
    const fz = Math.max(
      0,
      Math.min(p.segments, ((z + half) / p.size) * p.segments),
    );

    const ix = Math.min(N - 2, Math.floor(fx));
    const iz = Math.min(N - 2, Math.floor(fz));
    const tx = fx - ix;
    const tz = fz - iz;

    const h = heights;
    const h00 = h[iz * N + ix];
    const h10 = h[iz * N + ix + 1];
    const h01 = h[(iz + 1) * N + ix];
    const h11 = h[(iz + 1) * N + ix + 1];

    return (
      (h00 * (1 - tx) + h10 * tx) * (1 - tz) + (h01 * (1 - tx) + h11 * tx) * tz
    );
  }

  // surface flatness at ( x, z ): the normal's y component ( 1 on the flat, → 0 on a
  // cliff ). allocation-free, for cheaply testing many candidate forest positions.
  function sampleSlope(x: number, z: number): number {
    const e = p.size / p.segments;
    const hx = sampleHeight(x + e, z) - sampleHeight(x - e, z);
    const hz = sampleHeight(x, z + e) - sampleHeight(x, z - e);

    return (2 * e) / Math.sqrt(hx * hx + 4 * e * e + hz * hz);
  }

  return {
    parameters: p,
    gridSize: N,
    heights,
    minY: min,
    maxY: max,
    geometry: new BufferGeometry({ positions, normals, indices }),
    sampleHeight,
    sampleSlope,
  };
}
function heightField(p: Required<TerrainOptions>) {
  const random = createMulberry32(p.seed >>> 0 || 1);

  // ImprovedNoise's permutation is fixed, so a seed can only shift the sample window:
  // a translation and a per-octave z-slice, drawn from the PRNG to decorrelate seeds
  const offsetX = random.nextFloat01() * 256;
  const offsetZ = random.nextFloat01() * 256;
  const slice = random.nextFloat01() * 256;

  const {
    frequency,
    octaves,
    lacunarity,
    gain,
    erosion,
    warp,
    valleyBias,
    seaLevel,
    heightScale,
  } = p;

  // low-frequency fractal sum that warps the sample position
  function warpField(x: number, z: number, zr: number) {
    let freq = 1,
      amp = 1,
      sum = 0,
      norm = 0;

    for (let i = 0; i < 2; i++) {
      sum +=
        amp *
        improvedNoise(x * freq + offsetX, z * freq + offsetZ, zr + i * 1.7);
      norm += amp;
      freq *= lacunarity;
      amp *= gain;
    }

    return sum / norm;
  }

  // derivative-damped fractal sum: each octave is divided down where the running
  // gradient is already steep, keeping ridges crisp and valleys smooth. the domain
  // rotates between octaves to break the noise's axis-aligned grid.
  function eroded(x: number, z: number) {
    let sum = 0,
      amp = 1,
      dX = 0,
      dZ = 0,
      px = x,
      pz = z,
      freq = 1;
    const e = 0.004; // finite-difference step, in noise units

    for (let i = 0; i < octaves; i++) {
      const zr = slice + i * 1.7;
      const bx = px * freq + offsetX,
        bz = pz * freq + offsetZ;
      const n = improvedNoise(bx, bz, zr);
      const nx = improvedNoise(bx + e, bz, zr);
      const nz = improvedNoise(bx, bz + e, zr);

      // this octave's world-space gradient ( chain rule: × freq )
      dX += ((nx - n) / e) * freq;
      dZ += ((nz - n) / e) * freq;

      sum += (amp * n) / (1 + erosion * (dX * dX + dZ * dZ));

      // rotate the domain ~37° ( the matrix [ 0.8 -0.6 ; 0.6 0.8 ] )
      const rx = 0.8 * px - 0.6 * pz;
      pz = 0.6 * px + 0.8 * pz;
      px = rx;

      freq *= lacunarity;
      amp *= gain;
    }

    return sum * 0.5 + 0.5;
  }

  return function (worldX: number, worldZ: number) {
    const x = worldX * frequency,
      z = worldZ * frequency;

    // warp the sample so ridges and valleys meander instead of running straight
    const wx = x + warp * warpField(x + 1.3, z + 7.2, slice + 40);
    const wz = z + warp * warpField(x + 5.2, z + 1.3, slice + 70);

    // power curve that settles the low ground into a flat mist bed
    const h = Math.pow(Math.min(eroded(wx, wz) * 1.1, 1), valleyBias);

    return (h - seaLevel) * heightScale;
  };
}

function thermalErode(
  h: Float32Array,
  N: number,
  cellSize: number,
  talus: number,
  passes: number,
) {
  const drop = talus * cellSize; // max height step a slope can hold between two cells
  const carry = 0.5; // fraction of the steepest overhang moved per pass ( <= 0.5 = stable )
  const delta = new Float32Array(N * N);
  const ex = [0, 0, 0, 0];
  const off = [-1, 1, -N, N];

  for (let p = 0; p < passes; p++) {
    delta.fill(0);

    for (let z = 0; z < N; z++) {
      for (let x = 0; x < N; x++) {
        const i = z * N + x;
        const hi = h[i];

        // overhang past the talus drop toward each of the 4 neighbours
        ex[0] = x > 0 ? hi - h[i - 1] - drop : 0;
        ex[1] = x < N - 1 ? hi - h[i + 1] - drop : 0;
        ex[2] = z > 0 ? hi - h[i - N] - drop : 0;
        ex[3] = z < N - 1 ? hi - h[i + N] - drop : 0;

        let sum = 0,
          peak = 0;

        for (let k = 0; k < 4; k++) {
          const d = ex[k];

          if (d <= 0) {
            ex[k] = 0;
            continue;
          }

          sum += d;
          if (d > peak) peak = d;
        }

        if (sum <= 0) continue;

        // move a slice of the steepest overhang, split across the downhill
        // neighbours in proportion to how far each sits below the talus line
        const move = carry * peak;
        delta[i] -= move;

        for (let k = 0; k < 4; k++) {
          if (ex[k] > 0) delta[i + off[k]] += (move * ex[k]) / sum;
        }
      }
    }

    for (let k = 0; k < N * N; k++) h[k] += delta[k];
  }
}
