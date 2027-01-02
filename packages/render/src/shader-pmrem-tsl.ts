import { MathUtils } from "@fourjs/math";
import type { Node } from "@fourjs/scene";
import { decodeFloat16, encodeFloat16 } from "./float16.js";
import { CubeRenderTarget } from "./shader-quad-cube.js";
import type { Renderer } from "./renderer.js";
import { Texture } from "./texture.js";

/**
 * r187's minimum PMREM face size: smaller inputs are upsampled so that every
 * PMREM has enough mip levels (`MIN_SIZE` in
 * `src/renderers/common/extras/PMREMGenerator.js`).
 */
export const PMREM_MIN_SIZE = 256;

/** Log2 of the roughest mip's face size — r187's `LOD_MIN`. */
export const PMREM_LOD_MIN = 3;

/** VNDF samples per texel for the sharp mip levels — r187's `GGX_SAMPLES`. */
export const PMREM_GGX_SAMPLES = 256;

/** Source mip edge the rough levels integrate — r187's `INTEGRATION_SIZE`. */
export const PMREM_INTEGRATION_SIZE = 16;

/** How many of the roughest levels integrate the source instead of sampling it. */
export const PMREM_INTEGRATION_LEVELS = 3;

/** Stratified spiral samples per blur pass — r187's `BLUR_SAMPLES`. */
export const PMREM_BLUR_SAMPLES = 20;

/** The golden angle r187's spiral kernels use, in radians. */
const GOLDEN_ANGLE = 2.399963229728653;

/**
 * The six GL cube faces as `forward`, `right` and `up` basis vectors, so that
 * `forward + s * right + t * up` is the direction of the face-local coordinate
 * `(s, t)` in `[-1, 1]` — GL's own cube-map lookup, which every fourJS sampler
 * implements on both backends. `PMREM_TSL_CHECK`'s CPU oracle states the same
 * table as a switch, and the two must agree.
 */
const CUBE_FORWARD: readonly (readonly number[])[] = Object.freeze([
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
]);
const CUBE_RIGHT: readonly (readonly number[])[] = Object.freeze([
  [0, 0, -1],
  [0, 0, 1],
  [1, 0, 0],
  [1, 0, 0],
  [1, 0, 0],
  [-1, 0, 0],
]);
const CUBE_UP: readonly (readonly number[])[] = Object.freeze([
  [0, -1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
  [0, -1, 0],
  [0, -1, 0],
]);

/**
 * The direction GL's cube lookup assigns to face-local `(s, t)`, both in
 * `[-1, 1]`, written into `out` and returned.
 *
 * `face` is 0–5 in GL order (+X, −X, +Y, −Y, +Z, −Z). This is the direction a
 * PMREM texel stands for, which is why the comparison evaluates its CPU oracle
 * with it.
 */
export function pmremCubeDirection(
  face: number,
  s: number,
  t: number,
  out: Float64Array | number[] = [0, 0, 0],
): Float64Array | number[] {
  if (!(face >= 0 && face <= 5 && Number.isInteger(face)))
    throw new RangeError("Cube face index must be 0 through 5.");
  const f = CUBE_FORWARD[face],
    r = CUBE_RIGHT[face],
    u = CUBE_UP[face];
  out[0] = f[0] + s * r[0] + t * u[0];
  out[1] = f[1] + s * r[1] + t * u[1];
  out[2] = f[2] + s * r[2] + t * u[2];
  return out;
}

/**
 * The roughness mip level `lod` of a PMREM with `maxLod` levels has been
 * prefiltered for — r187's `PMREMGenerator.lodToRoughness`, which its renderers
 * invert when sampling a PMREM. Level 0 is a mirror and the last level is fully
 * rough.
 */
export function pmremLodToRoughness(lod: number, maxLod: number): number {
  return maxLod > 0 ? 1 - Math.sqrt(1 - lod / maxLod) : 0;
}

/**
 * The face edge a PMREM actually uses for a requested `size`: the largest power
 * of two at or below it, never smaller than {@link PMREM_MIN_SIZE} — r187's
 * private `_setSize`, which is why a request for 64 also yields 256.
 */
export function pmremCaptureSize(size: number): number {
  if (!Number.isFinite(size) || size <= 0)
    throw new RangeError("A PMREM size must be a positive finite number.");
  return Math.max(PMREM_MIN_SIZE, MathUtils.floorPowerOfTwo(size));
}

/** Options accepted by {@link PmremGenerator.fromScene}. */
export interface PmremFromSceneOptions {
  /**
   * Requested face edge in texels. Defaults to 256 and resolves through
   * {@link pmremCaptureSize} — r187's `options.size`.
   */
  size?: number;
  /** Position of the internal cube camera that captures the scene. Defaults to the origin. */
  position?: readonly [number, number, number];
  /**
   * Cube texture to publish into instead of a fresh one. r187's
   * `options.renderTarget` is its `CubeRenderTarget`; fourJS filters into a cube
   * {@link Texture}, which is what its environment pipeline samples.
   */
  target?: Texture;
}

/** One level of a cube face pyramid: six RGBA faces, GL face order. Sampler levels carry a one-texel border, so their rows are edge + 2 wide. */
interface FaceLevel {
  readonly edge: number;
  readonly data: Float32Array;
}

/** The source cube and the box-filtered levels below it, level 0 first. */
interface FacePyramid {
  readonly base: FaceLevel;
  readonly levels: readonly FaceLevel[];
}

/**
 * A reusable cube sampler. The filter evaluates millions of samples per
 * capture, so a sample never allocates.
 *
 * Each level is stored with a one-texel border. A bilinear corner that falls
 * off its face is re-projected onto the neighbouring face once, when the
 * pyramid is built, and written into that border, so a sample reads its four
 * corners straight from the padded level and never branches on a face edge.
 * The border holds the texels the corner re-projection selects, so every
 * sample is the value the unpadded sampler produced.
 */
class CubeSampler {
  readonly levels: readonly FaceLevel[];

  /** The second corner read of a trilinear sample, reused so a sample allocates nothing. */
  readonly #second = new Float64Array(4);

  constructor(pyramid: FacePyramid) {
    this.levels = pyramid.levels;
  }

  /**
   * Bilinearly samples level `lod` at a direction, for all four channels at
   * once into `out`.
   */
  sample(
    lod: number,
    x: number,
    y: number,
    z: number,
    out: Float64Array,
  ): void {
    // Both mip levels use the same face and projected coordinates.
    const ax = Math.abs(x),
      ay = Math.abs(y),
      az = Math.abs(z);
    let face: number, s: number, t: number, major: number;
    if (ax >= ay && ax >= az) {
      major = ax || 1;
      if (x >= 0) {
        face = 0;
        s = -z / major;
        t = -y / major;
      } else {
        face = 1;
        s = z / major;
        t = -y / major;
      }
    } else if (ay >= az) {
      major = ay || 1;
      if (y >= 0) {
        face = 2;
        s = x / major;
        t = z / major;
      } else {
        face = 3;
        s = x / major;
        t = -z / major;
      }
    } else {
      major = az || 1;
      if (z >= 0) {
        face = 4;
        s = x / major;
        t = -y / major;
      } else {
        face = 5;
        s = -x / major;
        t = -y / major;
      }
    }
    const last = this.levels.length - 1;
    const low = Math.min(last, Math.max(0, Math.floor(lod)));
    const blend = Math.min(1, Math.max(0, lod - low));
    const a = this.levels[low];
    this.#read(a, face, s, t, out);
    if (blend === 0 || low === last) return;
    const b = this.levels[low + 1];
    const second = this.#second;
    this.#read(b, face, s, t, second);
    out[0] = out[0] * (1 - blend) + second[0] * blend;
    out[1] = out[1] * (1 - blend) + second[1] * blend;
    out[2] = out[2] * (1 - blend) + second[2] * blend;
    out[3] = out[3] * (1 - blend) + second[3] * blend;
  }

  /** Accumulates `weight × sample(level)` into `out`. */
  accumulate(
    lod: number,
    x: number,
    y: number,
    z: number,
    weight: number,
    out: Float64Array,
    scratch: Float64Array,
  ): void {
    this.sample(lod, x, y, z, scratch);
    out[0] = out[0] + scratch[0] * weight;
    out[1] = out[1] + scratch[1] * weight;
    out[2] = out[2] + scratch[2] * weight;
    out[3] = out[3] + scratch[3] * weight;
  }

  /** The single level-0 fetch a mirrored (roughness 0) texel needs. */
  sampleBase(x: number, y: number, z: number, out: Float64Array): void {
    this.sample(0, x, y, z, out);
  }

  /** Reads the four bilinear corners of a padded `level` for a direction. */
  #read(
    level: FaceLevel,
    face: number,
    s: number,
    t: number,
    out: Float64Array,
  ): void {
    const edge = level.edge;
    const px = ((s + 1) * edge) / 2 - 0.5,
      py = ((t + 1) * edge) / 2 - 0.5;
    const x0 = Math.floor(px),
      y0 = Math.floor(py);
    const fx = px - x0,
      fy = py - y0;
    const data = level.data,
      stride = edge + 2;
    const row0 = (face * stride + y0 + 1) * stride + x0 + 1,
      row1 = row0 + stride;
    const i00 = row0 * 4,
      i10 = (row0 + 1) * 4,
      i01 = row1 * 4,
      i11 = (row1 + 1) * 4;
    const w00 = (1 - fx) * (1 - fy),
      w10 = fx * (1 - fy),
      w01 = (1 - fx) * fy,
      w11 = fx * fy;
    out[0] =
      data[i00 + 0] * w00 +
      data[i10 + 0] * w10 +
      data[i01 + 0] * w01 +
      data[i11 + 0] * w11;
    out[1] =
      data[i00 + 1] * w00 +
      data[i10 + 1] * w10 +
      data[i01 + 1] * w01 +
      data[i11 + 1] * w11;
    out[2] =
      data[i00 + 2] * w00 +
      data[i10 + 2] * w10 +
      data[i01 + 2] * w01 +
      data[i11 + 2] * w11;
    out[3] =
      data[i00 + 3] * w00 +
      data[i10 + 3] * w10 +
      data[i01 + 3] * w01 +
      data[i11 + 3] * w11;
  }
}

/** Re-projects a bilinear corner that falls outside its face onto the neighbour. */
function remapCorner(
  edge: number,
  face: number,
  col: number,
  row: number,
  corners: Int32Array,
  corner: number,
): void {
  const direction = pmremCubeDirection(
    face,
    (2 * (col + 0.5)) / edge - 1,
    (2 * (row + 0.5)) / edge - 1,
  );
  const x = direction[0],
    y = direction[1],
    z = direction[2];
  const ax = Math.abs(x),
    ay = Math.abs(y),
    az = Math.abs(z);
  let target: number, s: number, t: number, major: number;
  if (ax >= ay && ax >= az) {
    major = ax || 1;
    if (x >= 0) {
      target = 0;
      s = -z / major;
      t = -y / major;
    } else {
      target = 1;
      s = z / major;
      t = -y / major;
    }
  } else if (ay >= az) {
    major = ay || 1;
    if (y >= 0) {
      target = 2;
      s = x / major;
      t = z / major;
    } else {
      target = 3;
      s = x / major;
      t = -z / major;
    }
  } else {
    major = az || 1;
    if (z >= 0) {
      target = 4;
      s = x / major;
      t = -y / major;
    } else {
      target = 5;
      s = -x / major;
      t = -y / major;
    }
  }
  corners[corner * 3] = target;
  corners[corner * 3 + 1] = Math.min(
    edge - 1,
    Math.max(0, Math.round(((s + 1) * edge) / 2 - 0.5)),
  );
  corners[corner * 3 + 2] = Math.min(
    edge - 1,
    Math.max(0, Math.round(((t + 1) * edge) / 2 - 0.5)),
  );
}

/** Copies an unpadded `6 × edge × edge` level into a level with a one-texel border. */
function padLevel(edge: number, faces: Float32Array): FaceLevel {
  const stride = edge + 2;
  const data = new Float32Array(6 * stride * stride * 4);
  const corners = new Int32Array(3);
  for (let face = 0; face < 6; face++)
    for (let row = -1; row <= edge; row++)
      for (let col = -1; col <= edge; col++) {
        let sourceFace = face,
          sourceCol = col,
          sourceRow = row;
        if (col < 0 || row < 0 || col >= edge || row >= edge) {
          corners[0] = face;
          corners[1] = col;
          corners[2] = row;
          remapCorner(edge, face, col, row, corners, 0);
          sourceFace = corners[0];
          sourceCol = corners[1];
          sourceRow = corners[2];
        }
        const from = ((sourceFace * edge + sourceRow) * edge + sourceCol) * 4;
        const to = ((face * stride + row + 1) * stride + col + 1) * 4;
        for (let c = 0; c < 4; c++) data[to + c] = faces[from + c];
      }
  return { edge, data };
}

/** The 2×2 box reduction a generated cube mip level applies. */
function reduceLevel(level: FaceLevel): FaceLevel {
  const edge = Math.max(1, level.edge >> 1);
  const data = new Float32Array(6 * edge * edge * 4);
  const width = level.edge;
  for (let face = 0; face < 6; face++)
    for (let y = 0; y < edge; y++)
      for (let x = 0; x < edge; x++) {
        const index = ((face * edge + y) * edge + x) * 4;
        const sx = Math.min(width - 1, x * 2),
          sy = Math.min(width - 1, y * 2);
        const sx1 = Math.min(width - 1, x * 2 + 1),
          sy1 = Math.min(width - 1, y * 2 + 1);
        const a = ((face * width + sy) * width + sx) * 4,
          b = ((face * width + sy) * width + sx1) * 4,
          c = ((face * width + sy1) * width + sx) * 4,
          d = ((face * width + sy1) * width + sx1) * 4;
        for (let channel = 0; channel < 4; channel++)
          data[index + channel] =
            (level.data[a + channel] +
              level.data[b + channel] +
              level.data[c + channel] +
              level.data[d + channel]) /
            4;
      }
  return { edge, data };
}

function pyramidOf(faces: Float32Array, edge: number): FacePyramid {
  const base: FaceLevel = { edge, data: faces };
  const levels: FaceLevel[] = [padLevel(edge, faces)];
  let current = base;
  while (current.edge > 1) {
    current = reduceLevel(current);
    levels.push(padLevel(current.edge, current.data));
  }
  return { base, levels };
}

/** Van der Corput radical inverse — r187's `radicalInverse_VdC`. */
function radicalInverse(bits: number): number {
  let value = bits >>> 0;
  value = ((value << 16) | (value >>> 16)) >>> 0;
  value =
    ((((value & 0x55555555) << 1) | ((value & 0xaaaaaaaa) >>> 1)) >>> 0) >>> 0;
  value =
    ((((value & 0x33333333) << 2) | ((value & 0xcccccccc) >>> 2)) >>> 0) >>> 0;
  value =
    ((((value & 0x0f0f0f0f) << 4) | ((value & 0xf0f0f0f0) >>> 4)) >>> 0) >>> 0;
  value =
    ((((value & 0x00ff00ff) << 8) | ((value & 0xff00ff00) >>> 8)) >>> 0) >>> 0;
  return value * 2.3283064365386963e-10;
}

/** The tangent basis r187 builds for a direction: a canonical `up`, then `T × N`. */
function tangentBasis(
  x: number,
  y: number,
  z: number,
): [number, number, number, number, number, number] {
  const ux = Math.abs(z) < 0.999 ? 0 : 1,
    uy = 0,
    uz = Math.abs(z) < 0.999 ? 1 : 0;
  // T = normalize( up × N )
  let tx = uy * z - uz * y,
    ty = uz * x - ux * z,
    tz = ux * y - uy * x;
  const length = Math.hypot(tx, ty, tz) || 1;
  tx /= length;
  ty /= length;
  tz /= length;
  // B = N × T
  return [tx, ty, tz, y * tz - z * ty, z * tx - x * tz, x * ty - y * tx];
}

// Only the tangent basis varies across a face. Keep the angular factors
// separate so rotating each sample preserves the order of operations.
interface KernelSample {
  cosPhi: number;
  sinPhi: number;
  cosTheta: number;
  sinTheta: number;
  lod: number;
  weight: number;
}

interface FilterKernel {
  samples: KernelSample[];
  weight: number;
}

function filterRadiance(
  sampler: CubeSampler,
  nx: number,
  ny: number,
  nz: number,
  kernel: FilterKernel,
  out: Float64Array,
  scratch: Float64Array,
): void {
  out[0] = out[1] = out[2] = out[3] = 0;
  const [tx, ty, tz, bx, by, bz] = tangentBasis(nx, ny, nz);
  for (const {
    cosPhi,
    sinPhi,
    cosTheta,
    sinTheta,
    lod,
    weight,
  } of kernel.samples) {
    const ox = tx * cosPhi + bx * sinPhi,
      oy = ty * cosPhi + by * sinPhi,
      oz = tz * cosPhi + bz * sinPhi;
    sampler.accumulate(
      lod,
      nx * cosTheta + ox * sinTheta,
      ny * cosTheta + oy * sinTheta,
      nz * cosTheta + oz * sinTheta,
      weight,
      out,
      scratch,
    );
  }
  for (let c = 0; c < 4; c++)
    out[c] = kernel.weight > 0 ? out[c] / kernel.weight : 0;
}

/** VNDF importance samples and source mip levels for one roughness. */
function ggxKernel(roughness: number, lodBias: number): FilterKernel {
  const samples: KernelSample[] = [];
  const alpha = roughness * roughness,
    alpha2 = alpha * alpha;
  let weight = 0;
  for (let i = 0; i < PMREM_GGX_SAMPLES; i++) {
    const xi = i / PMREM_GGX_SAMPLES;
    const invQ = 1 / (1 - xi + alpha2 * xi);
    const ndotl = (1 - xi - alpha2 * xi) * invQ;
    if (ndotl <= 0) continue;
    const phi = radicalInverse(i) * 2 * Math.PI;
    const sinTheta = 2 * alpha * Math.sqrt(xi * (1 - xi)) * invQ;
    const cosPhi = Math.cos(phi),
      sinPhi = Math.sin(phi);
    const lod = Math.max(Math.log2(alpha2 * invQ) + lodBias, 0);
    samples.push({
      cosPhi,
      sinPhi,
      cosTheta: ndotl,
      sinTheta,
      lod,
      weight: ndotl,
    });
    weight += ndotl;
  }
  return { samples, weight };
}

// Integration visits the same directions for every output texel. Only the
// hemisphere and weight depend on the output normal. Keep both samples in
// double precision and preserve the original face, row and column order.
interface IntegrationPoint {
  dx: number;
  dy: number;
  dz: number;
  inverseDistance: number;
  positive: Float64Array;
  negative: Float64Array;
}

function integrationPoints(
  sampler: CubeSampler,
  sourceLod: number,
): IntegrationPoint[] {
  const points: IntegrationPoint[] = [];
  const texel = 2 / PMREM_INTEGRATION_SIZE;
  for (let face = 0; face < 3; face++)
    for (let y = 0; y < PMREM_INTEGRATION_SIZE; y++)
      for (let x = 0; x < PMREM_INTEGRATION_SIZE; x++) {
        const u = (x + 0.5) * texel - 1,
          v = (y + 0.5) * texel - 1;
        const dx = face === 0 ? 1 : u,
          dy = face === 1 ? 1 : face === 2 ? v : u,
          dz = face === 0 ? v : face === 1 ? v : 1;
        const inverseDistance = 1 / Math.sqrt(u * u + v * v + 1);

        const positive = new Float64Array(4);
        const negative = new Float64Array(4);
        sampler.sample(sourceLod, dx, dy, dz, positive);
        sampler.sample(sourceLod, -dx, -dy, -dz, negative);
        points.push({ dx, dy, dz, inverseDistance, positive, negative });
      }
  return points;
}

/**
 * The GGX lobe integrated over every texel of a small source mip — r187's
 * `ggxIntegration`, which the roughest levels use because it is noise free
 * where importance sampling is not.
 */
function integratedRadiance(
  points: readonly IntegrationPoint[],
  nx: number,
  ny: number,
  nz: number,
  roughness: number,
  out: Float64Array,
): void {
  out[0] = out[1] = out[2] = out[3] = 0;
  const alpha = roughness * roughness,
    alpha2 = alpha * alpha;
  let weight = 0;
  for (const { dx, dy, dz, inverseDistance, positive, negative } of points) {
    const along = nx * dx + ny * dy + nz * dz;
    const rgba = along < 0 ? negative : positive;
    const ndotl = Math.abs(along) * inverseDistance;
    const denominator = alpha2 + 1 + (alpha2 - 1) * ndotl;
    const sample =
      (ndotl * inverseDistance * inverseDistance * inverseDistance) /
      (denominator * denominator);
    for (let c = 0; c < 4; c++) out[c] += rgba[c] * sample;
    weight += sample;
  }
  if (weight === 0) out[0] = out[1] = out[2] = 0;
  else for (let c = 0; c < 4; c++) out[c] = out[c] / weight;
}

/** Both blur passes use the same spherical Gaussian on a golden-angle spiral. */
function blurKernel(sigma: number): FilterKernel {
  const samples: KernelSample[] = [];
  const thetaMax = Math.min(sigma * 3, Math.PI);
  const truncation = 1 - Math.exp((-thetaMax * thetaMax) / (2 * sigma * sigma));
  let weight = 0;
  for (let i = 0; i < PMREM_BLUR_SAMPLES; i++) {
    const stratum = (i + 0.5) / PMREM_BLUR_SAMPLES;
    const theta = sigma * Math.sqrt(-2 * Math.log1p(-stratum * truncation));
    const phi = i * GOLDEN_ANGLE;
    const sinTheta = Math.sin(theta);
    const sampleWeight = theta === 0 ? 1 : sinTheta / theta;
    samples.push({
      cosPhi: Math.cos(phi),
      sinPhi: Math.sin(phi),
      cosTheta: Math.cos(theta),
      sinTheta,
      lod: 0,
      weight: sampleWeight,
    });
    weight += sampleWeight;
  }
  return { samples, weight };
}

function blurFaces(
  faces: Float32Array,
  edge: number,
  kernel: FilterKernel,
): Float32Array {
  const base: FaceLevel = { edge, data: faces };
  const sampler = new CubeSampler({
    base,
    levels: [padLevel(edge, faces)],
  });
  const out = new Float32Array(faces.length);
  const scratch = new Float64Array(4),
    sum = new Float64Array(4);
  for (let face = 0; face < 6; face++)
    for (let y = 0; y < edge; y++)
      for (let x = 0; x < edge; x++) {
        const index = ((face * edge + y) * edge + x) * 4;
        const direction = pmremCubeDirection(
          face,
          (2 * (x + 0.5)) / edge - 1,
          (2 * (y + 0.5)) / edge - 1,
        );
        const length = Math.hypot(direction[0], direction[1], direction[2]);
        const nx = direction[0] / length,
          ny = direction[1] / length,
          nz = direction[2] / length;
        filterRadiance(sampler, nx, ny, nz, kernel, sum, scratch);
        out.set(sum, index);
      }
  return out;
}

/** A PMREM cube: level 0 plus the filtered levels that follow it. */
export interface PmremCube {
  /** Face edge of level 0, in texels. */
  readonly size: number;
  /** The last level r187's own chain reaches, `log2(size) − 3`. */
  readonly maxLod: number;
  /** Level 0 and every following level down to the 1×1 faces, as RGBA16F bytes. */
  readonly levels: readonly Uint8Array[];
}

/**
 * Rounds a level to the precision it is stored at. r187's source target and
 * every PMREM level are half-float textures, so its filter reads back
 * half-float texels; rounding here keeps fourJS's pyramid in the same
 * arithmetic instead of computing a level from unrounded intermediates.
 */
function quantizeLevel(data: Float32Array): Float32Array {
  return Float32Array.from(data, (value) =>
    decodeFloat16(encodeFloat16(value)),
  );
}

function encodeLevel(data: Float32Array): Uint8Array {
  const words = new Uint16Array(data.length);
  for (let i = 0; i < data.length; i++) words[i] = encodeFloat16(data[i]);
  return new Uint8Array(words.buffer);
}

/**
 * Prefilters six captured faces into a PMREM. The sharp levels integrate the
 * GGX lobe of their roughness with VNDF importance sampling and the three
 * roughest integrate a small source mip, exactly as r187's `_applyPMREM` does;
 * level 0 is the capture itself, because roughness 0 samples the source
 * directly. `sigma > 0` blurs the capture first in two half-variance passes,
 * r187's `_blur`.
 *
 * The returned chain continues past r187's last level at roughness 1 until the
 * 1×1 faces, because a fourJS cube texture's chain must reach them (§77).
 */
export function createPmremCube(
  faces: Float32Array,
  options: { readonly size: number; readonly sigma?: number },
): PmremCube {
  const size = options.size;
  if (!Number.isSafeInteger(size) || size <= 0)
    throw new RangeError("A PMREM face size must be a positive integer.");
  if (faces.length !== 6 * size * size * 4)
    throw new RangeError("A PMREM needs six RGBA faces of the given size.");
  const sigma = options.sigma ?? 0;
  if (!Number.isFinite(sigma) || sigma < 0)
    throw new RangeError("A PMREM sigma must be a finite nonnegative angle.");
  const maxLod = Math.max(0, Math.round(Math.log2(size)) - PMREM_LOD_MIN);
  let capture = faces;
  if (sigma > 0) {
    const pass = blurKernel(Math.min(sigma, Math.PI) / Math.SQRT2);
    capture = blurFaces(blurFaces(capture, size, pass), size, pass);
  }
  capture = quantizeLevel(capture);
  const sampler = new CubeSampler(pyramidOf(capture, size));
  const points =
    size > 1
      ? integrationPoints(sampler, Math.log2(size / PMREM_INTEGRATION_SIZE))
      : [];
  const levels: Uint8Array[] = [encodeLevel(capture)];
  const filtered = new Float64Array(4),
    scratch = new Float64Array(4);
  for (let lod = 1; lod <= Math.round(Math.log2(size)); lod++) {
    const edge = Math.max(1, size >> lod);
    const data = new Float32Array(6 * edge * edge * 4);
    const roughness = pmremLodToRoughness(Math.min(lod, maxLod), maxLod);
    const integrate = lod > maxLod - PMREM_INTEGRATION_LEVELS;
    const lodBias =
      !integrate && roughness > 0
        ? Math.log2(size) +
          0.5 * Math.log2(6 / (PMREM_GGX_SAMPLES * roughness ** 4)) +
          0.5
        : 0;
    const kernel =
      !integrate && roughness >= 0.001 ? ggxKernel(roughness, lodBias) : null;
    for (let face = 0; face < 6; face++)
      for (let y = 0; y < edge; y++)
        for (let x = 0; x < edge; x++) {
          const direction = pmremCubeDirection(
            face,
            (2 * (x + 0.5)) / edge - 1,
            (2 * (y + 0.5)) / edge - 1,
          );
          const length = Math.hypot(direction[0], direction[1], direction[2]);
          const nx = direction[0] / length,
            ny = direction[1] / length,
            nz = direction[2] / length;
          if (integrate)
            integratedRadiance(points, nx, ny, nz, roughness, filtered);
          else if (kernel)
            filterRadiance(sampler, nx, ny, nz, kernel, filtered, scratch);
          else sampler.sampleBase(nx, ny, nz, filtered);
          const index = ((face * edge + y) * edge + x) * 4;
          data[index] = filtered[0];
          data[index + 1] = filtered[1];
          data[index + 2] = filtered[2];
          data[index + 3] = 1;
        }
    // These levels are only published. Encoding already rounds to half precision.
    levels.push(encodeLevel(data));
  }
  return { size, maxLod, levels };
}

/** A PMREM cube published as the cube {@link Texture} fourJS samplers read. */
export interface PmremResult {
  /** The filtered cube: level 0 in `data`, the following levels in `radianceMips`. */
  readonly texture: Texture;
  /** Face edge of level 0, in texels. */
  readonly size: number;
  /** The last level r187's chain reaches; higher levels continue at roughness 1. */
  readonly maxLod: number;
}

/**
 * A native PMREM generator — the fourJS counterpart of the `PMREMGenerator`
 * class exported by `three/tsl`
 * (`src/renderers/common/extras/PMREMGenerator.js`), which is a **different
 * class** from `three`'s `PMREMGenerator` (`src/extras/PMREMGenerator.js`).
 *
 * It captures `scene` from the origin through fourJS's cube render target and
 * prefilters the six faces with r187's VNDF GGX arithmetic. The result is a cube
 * {@link Texture} whose level 0 is the unfiltered capture and whose
 * `radianceMips` hold the rough levels — the shape `getEnvironmentLight` and
 * `bindNodeEnvironment` sample.
 *
 * ```ts
 * const pmrem = new PmremGenerator(renderer);
 * const { texture } = await pmrem.fromScene(scene, 0);
 * ```
 */
export class PmremGenerator {
  /** The renderer every capture draws through. */
  readonly renderer: Renderer;

  #size = PMREM_MIN_SIZE;
  #maxLod = 0;
  #disposed = false;

  constructor(renderer: Renderer) {
    this.renderer = renderer;
  }

  /** Face edge of the most recent capture, in texels. */
  get size(): number {
    return this.#size;
  }

  /** The last mip level r187's chain for {@link PmremGenerator.size} reaches. */
  get maxLod(): number {
    return this.#maxLod;
  }

  /** Whether {@link PmremGenerator.dispose} has run. */
  get disposed(): boolean {
    return this.#disposed;
  }

  /**
   * Captures `scene` and returns its prefilters.
   *
   * **Asynchronous**, unlike r187's `fromScene`: fourJS reads a target back
   * through {@link Renderer.readPixels}, which §61 declares asynchronous and
   * permanently so. The argument order, the size resolution through
   * {@link pmremCaptureSize}, and the initialized-renderer guard match r187 — a
   * renderer that reports `initialized === false` rejects with r187's own
   * message.
   *
   * A supplied `options.target` is validated **before** the capture, so a
   * mismatched cube rejects without drawing six faces nobody will read.
   */
  async fromScene(
    scene: Node,
    sigma = 0,
    near = 0.1,
    far = 100,
    options: PmremFromSceneOptions = {},
  ): Promise<PmremResult> {
    if (this.#disposed)
      throw new Error("Cannot generate a PMREM from a disposed generator.");
    if (!(near > 0 && far > near))
      throw new RangeError(
        "PMREM clipping distances must satisfy 0 < near < far.",
      );
    const state = this.renderer as Renderer & { initialized?: boolean };
    if (state.initialized === false)
      throw new Error(
        "PmremGenerator: .fromScene() called before the backend is initialized. " +
          'Use "await renderer.initialize()" before using this method.',
      );
    const size = pmremCaptureSize(options.size ?? PMREM_MIN_SIZE);
    if (options.target) assertTarget(options.target, size);
    const capture = new CubeRenderTarget(size, { format: "rgba16float" });
    const position = options.position ?? [0, 0, 0];
    for (const camera of capture.cameras)
      camera.position.set(position[0], position[1], position[2]);
    let faces: Float32Array;
    try {
      faces = await captureFaces(
        this.renderer,
        capture,
        scene,
        size,
        near,
        far,
      );
    } finally {
      capture.dispose();
    }
    const cube = createPmremCube(faces, { size, sigma });
    this.#size = cube.size;
    this.#maxLod = cube.maxLod;
    return publish(cube, options.target);
  }

  /** Releases the generator. The textures it returned belong to the caller. */
  dispose(): void {
    this.#disposed = true;
  }
}

/** Captures six RGBA16F faces and de-interleaves the atlas into face order. */
async function captureFaces(
  renderer: Renderer,
  capture: CubeRenderTarget,
  scene: Node,
  size: number,
  near: number,
  far: number,
): Promise<Float32Array> {
  // `CubeRenderTarget.capture` already refuses an incomplete readback, so this
  // only has to lay the six faces out.
  const atlas = new Float32Array(
    await capture.capture(renderer, scene, { near, far }),
  );
  const faces = new Float32Array(6 * size * size * 4),
    atlasRow = 3 * size * 4,
    faceRow = size * 4;
  for (let face = 0; face < 6; face++) {
    const column = face % 3,
      row = Math.floor(face / 3);
    for (let y = 0; y < size; y++) {
      const start = (row * size + y) * atlasRow + column * faceRow;
      faces.set(
        atlas.subarray(start, start + faceRow),
        face * faceRow * size + y * faceRow,
      );
    }
  }
  return faces;
}

/** Wraps the filtered levels in the cube {@link Texture} fourJS samples. */
function publish(cube: PmremCube, target: Texture | undefined): PmremResult {
  const [level0, ...mips] = cube.levels;
  const source = {
    width: cube.size,
    height: cube.size,
    dimension: "cube" as const,
    format: "rgba16float" as const,
    colorSpace: "linear" as const,
    data: level0,
    radianceMips: mips,
    filter: "linear" as const,
    mipmaps: true,
    minFilter: "linear-mipmap-linear" as const,
  };
  if (!target)
    return {
      texture: new Texture(source),
      size: cube.size,
      maxLod: cube.maxLod,
    };
  target.source = source;
  return { texture: target, size: cube.size, maxLod: cube.maxLod };
}

/** The §85 checks a caller-supplied PMREM target must pass before any capture. */
function assertTarget(target: Texture, size: number): void {
  if (target.disposed || target.dimension !== "cube")
    throw new RangeError("A PMREM target must be a live cube texture.");
  if (target.width !== size || target.format !== "rgba16float")
    throw new RangeError(
      "A PMREM target must be an RGBA16F cube of the generated size.",
    );
}
