/*! Native implementation of MaterialX gradient noise for tree bark. MaterialX is licensed under Apache-2.0. The accompanying LICENSE-MaterialX contains its notice and license. */
import type { BufferGeometry } from "@fourjs/geometry";
import { StandardMaterial } from "@fourjs/materials";
import { srgbToLinear, type ColorRGB } from "@fourjs/math";
import { Texture } from "@fourjs/render";

/** Bark tint (packed sRGB or linear RGB), object-space grain scale and baking resolution in texels. */
export interface TreeBarkOptions {
  barkColor?: number | Readonly<ColorRGB>;
  barkScale?: readonly [number, number, number];
  textureSize?: number;
}
function rotate(bits: number, k: number): number {
  return (bits << k) | (bits >>> (32 - k));
}
/** MaterialX uses the final stage of lookup3 for its three-integer lattice hash. */
function hash(x: number, y: number, z: number): number {
  const seed = 0xdeadbeef + 25;
  let a = seed + x,
    b = seed + y,
    c = seed + z;
  c = (c ^ b) - rotate(b, 14);
  a = (a ^ c) - rotate(c, 11);
  b = (b ^ a) - rotate(a, 25);
  c = (c ^ b) - rotate(b, 16);
  a = (a ^ c) - rotate(c, 4);
  b = (b ^ a) - rotate(a, 14);
  return (c ^ b) - rotate(b, 24);
}
function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}
function noise(x: number, y: number, z: number): number {
  const ix = Math.floor(x),
    iy = Math.floor(y),
    iz = Math.floor(z);
  const fx = x - ix,
    fy = y - iy,
    fz = z - iz;
  const sx = fade(fx),
    sy = fade(fy),
    sz = fade(fz);
  let sum = 0;
  for (let k = 0; k < 8; k++) {
    const a = k & 1,
      b = (k >>> 1) & 1,
      c = k >>> 2;
    const h = hash(ix + a, iy + b, iz + c) & 15;
    const u = h < 8 ? fx - a : fy - b;
    const v = h < 4 ? fy - b : h === 12 || h === 14 ? fx - a : fz - c;
    const g = (h & 1 ? -u : u) + (h & 2 ? -v : v);
    sum += g * (a ? sx : 1 - sx) * (b ? sy : 1 - sy) * (c ? sz : 1 - sz);
  }
  return 0.982 * sum;
}
/** Evaluates the reference's three-octave, vertically stretched bark multiplier. */
export function treeBarkGrain(
  x: number,
  y: number,
  z: number,
  scale: readonly [number, number, number] = [2.5, 0.4, 2.5],
): number {
  x *= scale[0];
  y *= scale[1];
  z *= scale[2];
  return (
    0.9 +
    0.18 *
      (noise(x, y, z) +
        0.5 * noise(2 * x, 2 * y, 2 * z) +
        0.25 * noise(4 * x, 4 * y, 4 * z))
  );
}
/** Bakes position-space noise onto the geometry's non-overlapping UV charts. Every texel interpolates the mesh's local position. */
function bakeGrain(
  geometry: BufferGeometry,
  size: number,
  scale: TreeBarkOptions["barkScale"],
): Texture {
  const { positions, indices, uvs } = geometry;
  if (!indices || !uvs)
    throw new RangeError(
      "Bark baking requires indexed geometry with UV charts.",
    );
  const values = new Uint8Array(size * size);
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i],
      b = indices[i + 1],
      c = indices[i + 2];
    const ax = uvs[a * 2] * size,
      ay = uvs[a * 2 + 1] * size,
      bx = uvs[b * 2] * size,
      by = uvs[b * 2 + 1] * size,
      cx = uvs[c * 2] * size,
      cy = uvs[c * 2 + 1] * size;
    const det = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (!det) continue;
    const left = Math.max(0, Math.ceil(Math.min(ax, bx, cx) - 0.5)),
      bottom = Math.max(0, Math.ceil(Math.min(ay, by, cy) - 0.5));
    const right = Math.min(size - 1, Math.floor(Math.max(ax, bx, cx) - 0.5)),
      top = Math.min(size - 1, Math.floor(Math.max(ay, by, cy) - 0.5));
    for (let y = bottom; y <= top; y++)
      for (let x = left; x <= right; x++) {
        const dx = x + 0.5 - ax,
          dy = y + 0.5 - ay;
        const wb = (dx * (cy - ay) - dy * (cx - ax)) / det,
          wc = ((bx - ax) * dy - (by - ay) * dx) / det,
          wa = 1 - wb - wc;
        if (Math.min(wa, wb, wc) < -1e-8) continue;
        const px =
          positions[a * 3] * wa + positions[b * 3] * wb + positions[c * 3] * wc;
        const py =
          positions[a * 3 + 1] * wa +
          positions[b * 3 + 1] * wb +
          positions[c * 3 + 1] * wc;
        const pz =
          positions[a * 3 + 2] * wa +
          positions[b * 3 + 2] * wb +
          positions[c * 3 + 2] * wc;
        values[y * size + x] = Math.round(
          treeBarkGrain(px, py, pz, scale) * 127.5,
        );
      }
  }
  // Extend the nearest covered texel into a one-texel border for bilinear samples at chart edges.
  const data = new Uint8Array(values.length * 4);
  for (let i = 0; i < values.length; i++) {
    const v =
      values[i] ||
      values[i - 1] ||
      values[i + 1] ||
      values[i - size] ||
      values[i + size] ||
      values[i - size - 1] ||
      values[i - size + 1] ||
      values[i + size - 1] ||
      values[i + size + 1] ||
      115;
    data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = v;
    data[i * 4 + 3] = 255;
  }
  return new Texture({
    width: size,
    height: size,
    data,
    role: "data",
    filter: "linear",
  });
}
/** Physical bark material with an owned, local-space grain atlas. Dispose the material to release its baked texture. */
export function createTreeMaterial(
  geometry: BufferGeometry,
  options: TreeBarkOptions = {},
): StandardMaterial {
  const size =
    options.textureSize ??
    Math.min(
      2048,
      Math.max(
        256,
        2 **
          Math.ceil(Math.log2(Math.sqrt(geometry.positions.length / 3) * 12)),
      ),
    );
  if (
    !Number.isInteger(size) ||
    size < 2 ||
    size > 4096 ||
    options.barkScale?.some((v) => !Number.isFinite(v))
  )
    throw new RangeError("Invalid bark texture size or scale.");
  const color = options.barkColor ?? 0x4b3a2b;
  const rgb =
    typeof color === "number"
      ? [
          srgbToLinear(((color >>> 16) & 255) / 255),
          srgbToLinear(((color >>> 8) & 255) / 255),
          srgbToLinear((color & 255) / 255),
        ]
      : color;
  const map = bakeGrain(geometry, size, options.barkScale);
  return new TreeBarkMaterial(map, [rgb[0] * 2, rgb[1] * 2, rgb[2] * 2]);
}
class TreeBarkMaterial extends StandardMaterial {
  constructor(
    private readonly grain: Texture,
    rgb: ColorRGB,
  ) {
    super({
      map: grain,
      baseColor: [...rgb, 1],
      metalness: 0,
      roughness: 0.95,
    });
  }
  override dispose(): void {
    this.grain.dispose();
    super.dispose();
  }
}
