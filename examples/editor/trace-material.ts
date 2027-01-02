import type { SurfaceHit } from "./ray-index.js";
import type { TraceTexture } from "./trace-types.js";
import type { Vec } from "./types.js";

// Decode color before interpolation. Every other channel is linear data.
const srgb = Float64Array.from({ length: 256 }, (_, i) => {
  const u = i / 255;
  return u <= 0.04045 ? u / 12.92 : ((u + 0.055) / 1.055) ** 2.4;
});

function address(x: number, size: number, wrap: TraceTexture["wrapS"]) {
  if (x >= 0 && x < size) return x;
  if (wrap === "clamp-to-edge") return x < 0 ? 0 : size - 1;
  const span = wrap === "mirrored-repeat" ? 2 * size : size;
  const wrapped = ((x % span) + span) % span;
  return wrapped < size ? wrapped : span - 1 - wrapped;
}

function scalar(
  image: TraceTexture,
  x: number,
  y: number,
  channel: number,
  color: boolean,
) {
  const i = address(x, image.width, image.wrapS);
  const j = address(y, image.height, image.wrapT);
  const value = image.rgba[4 * (i + j * image.width) + channel];
  return color ? srgb[value] : value / 255;
}

interface MipLevel {
  readonly width: number;
  readonly height: number;
  readonly data: Float32Array;
}

const mipCache = new WeakMap<
  TraceTexture,
  { color?: MipLevel[]; linear?: MipLevel[] }
>();

/** The texels below each texel of the next level, with the share of each. An odd size gives the
 * texel on a border to both sides. */
function footprints(from: number, to: number) {
  return Array.from({ length: to }, (_, i) => {
    const start = (i * from) / to;
    const end = ((i + 1) * from) / to;
    const taps: [index: number, weight: number][] = [];
    for (let j = Math.floor(start); j < end; j++)
      taps.push([j, ((Math.min(end, j + 1) - Math.max(start, j)) * to) / from]);
    return taps;
  });
}

function buildMipPyramid(image: TraceTexture, color: boolean): MipLevel[] {
  const entry = mipCache.get(image) ?? {};
  const existing = color ? entry.color : entry.linear;
  if (existing) return existing;
  const levels: MipLevel[] = [];
  let prevW = image.width;
  let prevH = image.height;
  let prev = new Float32Array(prevW * prevH * 4);
  for (let i = 0; i < prevW * prevH; i++) {
    const o = i * 4;
    if (color) {
      prev[o] = srgb[image.rgba[o]];
      prev[o + 1] = srgb[image.rgba[o + 1]];
      prev[o + 2] = srgb[image.rgba[o + 2]];
      prev[o + 3] = image.rgba[o + 3] / 255;
    } else {
      prev[o] = image.rgba[o] / 255;
      prev[o + 1] = image.rgba[o + 1] / 255;
      prev[o + 2] = image.rgba[o + 2] / 255;
      prev[o + 3] = image.rgba[o + 3] / 255;
    }
  }
  levels.push({ width: prevW, height: prevH, data: prev });
  while (prevW > 1 || prevH > 1) {
    const nextW = Math.max(1, prevW >> 1);
    const nextH = Math.max(1, prevH >> 1);
    const next = new Float32Array(nextW * nextH * 4);
    const columns = footprints(prevW, nextW);
    const rows = footprints(prevH, nextH);
    for (let y = 0; y < nextH; y++) {
      for (let x = 0; x < nextW; x++) {
        const dst = (y * nextW + x) * 4;
        for (const [sy, wy] of rows[y])
          for (const [sx, wx] of columns[x]) {
            const src = (sy * prevW + sx) * 4;
            for (let k = 0; k < 4; k++)
              next[dst + k] += wx * wy * prev[src + k];
          }
      }
    }
    levels.push({ width: nextW, height: nextH, data: next });
    prev = next;
    prevW = nextW;
    prevH = nextH;
  }
  if (color) entry.color = levels;
  else entry.linear = levels;
  mipCache.set(image, entry);
  return levels;
}

function sampleMipLevel(
  level: MipLevel,
  image: TraceTexture,
  u: number,
  v: number,
  k: number,
): number {
  const x = u * level.width;
  const y = v * level.height;
  const a = Math.floor(x - 0.5);
  const b = Math.floor(y - 0.5);
  const s = x - 0.5 - a;
  const t = y - 0.5 - b;
  const read = (px: number, py: number) => {
    const i = address(px, level.width, image.wrapS);
    const j = address(py, level.height, image.wrapT);
    return level.data[4 * (i + j * level.width) + k];
  };
  return (
    (1 - t) * ((1 - s) * read(a, b) + s * read(a + 1, b)) +
    t * ((1 - s) * read(a, b + 1) + s * read(a + 1, b + 1))
  );
}

/** Sample a single component in bottom-left UV space, with optional trilinear mip filtering. */
export function channel(
  image: TraceTexture,
  u: number,
  v: number,
  k: number,
  color = false,
  lod = 0,
) {
  if (
    lod > 0 &&
    image.filter === "linear" &&
    image.mipmaps !== false &&
    (image.width > 1 || image.height > 1)
  ) {
    const levels = buildMipPyramid(image, color);
    const clamped = Math.min(lod, levels.length - 1);
    const lo = Math.floor(clamped);
    const hi = Math.min(levels.length - 1, lo + 1);
    const frac = clamped - lo;
    const v0 = sampleMipLevel(levels[lo], image, u, v, k);
    if (frac <= 0 || hi === lo) return v0;
    const v1 = sampleMipLevel(levels[hi], image, u, v, k);
    return v0 * (1 - frac) + v1 * frac;
  }
  const x = u * image.width,
    y = v * image.height;
  if (image.filter !== "linear")
    return scalar(image, Math.floor(x), Math.floor(y), k, color);
  const a = Math.floor(x - 0.5),
    b = Math.floor(y - 0.5);
  const s = x - 0.5 - a,
    t = y - 0.5 - b;
  return (
    (1 - t) *
      ((1 - s) * scalar(image, a, b, k, color) +
        s * scalar(image, a + 1, b, k, color)) +
    t *
      ((1 - s) * scalar(image, a, b + 1, k, color) +
        s * scalar(image, a + 1, b + 1, k, color))
  );
}

/** Sample three linear channels from a color texture with optional trilinear mip filtering. */
export function colorMap(
  image: TraceTexture,
  u: number,
  v: number,
  lod = 0,
): Vec {
  return [
    channel(image, u, v, 0, true, lod),
    channel(image, u, v, 1, true, lod),
    channel(image, u, v, 2, true, lod),
  ];
}

/** Estimate the mipmap LOD from world-space pixel differentials projected onto a triangle's UV Jacobian. */
export function hitUVLod(
  hit: SurfaceHit,
  image: TraceTexture,
  dpdx: Vec,
  dpdy: Vec,
  bias = 0,
): number {
  if (
    image.filter !== "linear" ||
    image.mipmaps === false ||
    (image.width <= 1 && image.height <= 1)
  ) {
    return 0;
  }
  const dx2 = dot(dpdx, dpdx);
  const dy2 = dot(dpdy, dpdy);
  if (!(dx2 > 0 || dy2 > 0)) return Math.max(0, bias);
  const { mesh, a, b, c } = hit;
  const uvs = image.uv1 ? mesh.uvs1 : mesh.uvs;
  if (!uvs) return Math.max(0, bias);
  const p = mesh.positions;
  const e1: Vec = [
    p[3 * b] - p[3 * a],
    p[3 * b + 1] - p[3 * a + 1],
    p[3 * b + 2] - p[3 * a + 2],
  ];
  const e2: Vec = [
    p[3 * c] - p[3 * a],
    p[3 * c + 1] - p[3 * a + 1],
    p[3 * c + 2] - p[3 * a + 2],
  ];
  const g00 = dot(e1, e1);
  const g01 = dot(e1, e2);
  const g11 = dot(e2, e2);
  const det = g00 * g11 - g01 * g01;
  if (!(det > 1e-18)) return Math.max(0, bias);
  const inv = 1 / det;
  const [au, av] = transformUV(image, uvs[2 * a], uvs[2 * a + 1]);
  const [bu, bv] = transformUV(image, uvs[2 * b], uvs[2 * b + 1]);
  const [cu, cv] = transformUV(image, uvs[2 * c], uvs[2 * c + 1]);
  const du1 = bu - au;
  const dv1 = bv - av;
  const du2 = cu - au;
  const dv2 = cv - av;
  const footprint2 = (dp: Vec) => {
    const r1 = dot(dp, e1);
    const r2 = dot(dp, e2);
    const db1 = (g11 * r1 - g01 * r2) * inv;
    const db2 = (g00 * r2 - g01 * r1) * inv;
    const du = (du1 * db1 + du2 * db2) * image.width;
    const dv = (dv1 * db1 + dv2 * db2) * image.height;
    return du * du + dv * dv;
  };
  const maxFootprint2 = Math.max(footprint2(dpdx), footprint2(dpdy));
  if (!(maxFootprint2 > 0)) return Math.max(0, bias);
  return Math.max(0, 0.5 * Math.log2(maxFootprint2) + bias);
}

/** Apply the material slot's transform once, before filtering or computing bump gradients. */
export function transformUV(
  image: TraceTexture,
  u: number,
  v: number,
): [number, number] {
  const m = image.matrix;
  return m ? [m[0] * u + m[3] * v + m[6], m[1] * u + m[4] * v + m[7]] : [u, v];
}

/** Interpolate the selected UV attribute at one ray hit. */
export function hitUV(hit: SurfaceHit, image: TraceTexture): [number, number] {
  const { mesh, a, b, c, u, v } = hit;
  const data = image.uv1 ? mesh.uvs1 : mesh.uvs;
  if (!data) return [0, 0];
  const w = 1 - u - v;
  return transformUV(
    image,
    data[2 * a] * w + data[2 * b] * u + data[2 * c] * v,
    data[2 * a + 1] * w + data[2 * b + 1] * u + data[2 * c + 1] * v,
  );
}

function cross(a: Vec, b: Vec): Vec {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}
function dot(a: Vec, b: Vec) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

/** Reconstruct a tangent frame from the posed triangle. Preserve mirrored UV
 * handedness. Degenerate triangles and zero slopes use the input normal.
 */
export function detailNormal(hit: SurfaceHit, n: Vec): Vec {
  const { maps } = hit.mesh;
  if (maps?.normal) n = detail(hit, n, maps.normal, false);
  if (maps?.bump) n = detail(hit, n, maps.bump, true);
  return n;
}

function detail(
  hit: SurfaceHit,
  n: Vec,
  image: TraceTexture,
  height: boolean,
): Vec {
  const { mesh, a, b, c } = hit;
  const p = mesh.positions;
  const uvs = image.uv1 ? mesh.uvs1 : mesh.uvs;
  if (!uvs) return n;
  const [ax, ay] = transformUV(image, uvs[2 * a], uvs[2 * a + 1]);
  const [bx, by] = transformUV(image, uvs[2 * b], uvs[2 * b + 1]);
  const [cx, cy] = transformUV(image, uvs[2 * c], uvs[2 * c + 1]);
  const du = bx - ax,
    dv = by - ay,
    du2 = cx - ax,
    dv2 = cy - ay;
  const u = ax + du * hit.u + du2 * hit.v,
    v = ay + dv * hit.u + dv2 * hit.v;
  const det = du * dv2 - dv * du2;
  if (Math.abs(det) < 1e-12) return n;
  const t: Vec = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    const x = p[3 * a + i];
    t[i] =
      ((p[3 * b + i] - x) * dv2 - (p[3 * c + i] - x) * dv) * Math.sign(det);
  }
  const offset = dot(n, t);
  for (let i = 0; i < 3; i++) t[i] -= n[i] * offset;
  const length = Math.sqrt(dot(t, t));
  if (!(length > 1e-14)) return n;
  for (let i = 0; i < 3; i++) t[i] /= length;
  const bitangent = cross(n, t);
  let x = 0,
    y = 0,
    z = 1;
  if (!height) {
    const scale = mesh.normalScale ?? 1;
    x = (channel(image, u, v, 0) * 2 - 1) * scale;
    y = (channel(image, u, v, 1) * 2 - 1) * (mesh.normalScaleY ?? scale);
    z = channel(image, u, v, 2) * 2 - 1;
  } else {
    const h = image;
    const factor = (mesh.bumpScale ?? 1) * 0.5;
    // The worker has no screen derivatives. Use centered texel gradients.
    x +=
      factor *
      (channel(h, u - 1 / h.width, v, 0) - channel(h, u + 1 / h.width, v, 0));
    y +=
      factor *
      (channel(h, u, v - 1 / h.height, 0) - channel(h, u, v + 1 / h.height, 0));
  }
  y *= Math.sign(det * dot(n, hit.normal));
  const mapped: Vec = [0, 0, 0];
  for (let i = 0; i < 3; i++)
    mapped[i] = t[i] * x + bitangent[i] * y + n[i] * z;
  const size = Math.sqrt(dot(mapped, mapped));
  if (!(size > 1e-14)) return n;
  for (let i = 0; i < 3; i++) mapped[i] /= size;
  return mapped;
}
