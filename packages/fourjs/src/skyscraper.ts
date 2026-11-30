/*!
 * Palette and average room shading adapted from the Three.js r187 SkyscraperGenerator addon.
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
import {
  skyscraperGeometry,
  type SkyscraperOptions,
  type BufferGeometry,
} from "@fourjs/geometry";
import { StandardMaterial } from "@fourjs/materials";
import { srgbToLinear, type ColorRGB } from "@fourjs/math";
import { Mesh, Texture } from "@fourjs/render";

/** Native distant facade appearance. Glazing can show deterministic average rooms or unlit dark interiors. */
export interface SkyscraperSurfaceOptions {
  color?: number;
  interiors?: "average" | false;
  weathering?: boolean;
  relief?: boolean;
}
const palette = [
  0xa8553c, 0x9c4a34, 0x8a6a52, 0x7d6450, 0xc4a370, 0xb89a6f, 0xc2b183,
  0xc6c0b2, 0xc6c0b2, 0xbdb7a8, 0xd1ccbe, 0xb4afa1, 0x9a988f, 0x8b8983,
  0xa5a39a, 0xdbd6cb, 0x7c868d,
];
/** Returns the reference city palette's packed sRGB facade tint for a seed. */
export function skyscraperColor(seed: number): number {
  const h = Math.abs(Math.sin(seed * 12.9898) * 43758.5453);
  return palette[Math.floor((h - Math.floor(h)) * palette.length)];
}
const linear = (hex: number): ColorRGB => [
  srgbToLinear(((hex >>> 16) & 255) / 255),
  srgbToLinear(((hex >>> 8) & 255) / 255),
  srgbToLinear((hex & 255) / 255),
];
function mix(a: ColorRGB, b: ColorRGB, t: number): ColorRGB {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}
function times(a: ColorRGB, n: number): ColorRGB {
  return [a[0] * n, a[1] * n, a[2] * n];
}
function hash(key: number) {
  const state = (Math.imul(key, 747796405) + 2891336453) >>> 0,
    word = Math.imul((state >>> ((state >>> 28) + 4)) ^ state, 277803737);
  return ((word ^ (word >>> 22)) >>> 0) / 4294967296;
}
function roomAverage(x: number, y: number, z: number, enabled: boolean) {
  if (!enabled) return { color: linear(0x1d2328), lit: 0 };
  const key =
    Math.imul(Math.floor(x * 2) + 2097152, 73856093) ^
    Math.imul(Math.floor(y * 2) + 2097152, 19349663) ^
    Math.imul(Math.floor(z * 2) + 2097152, 83492791);
  const random = (a: number, b: number, c: number) =>
    hash(key + Math.round((a + b * 7 + c * 13) * 100));
  const warm = mix(linear(0xffb845), linear(0xffe49c), random(27.1, 4.9, 61.7)),
    cool = mix(linear(0xdfe8ff), linear(0x9fb6ff), random(8.3, 51.2, 17.6));
  const bulb = random(44.7, 19.3, 6.1) > 0.88 ? cool : warm,
    lit = random(63.21, 9.17, 51.43) >= 0.8 ? 1 : 0;
  const wall = mix(
    mix(linear(0x9a8b73), linear(0x6f7a82), random(12.9898, 78.233, 37.719)),
    linear(0xb9ad97),
    random(39.346, 11.135, 83.155) * 0.6,
  );
  const color: ColorRGB = [0, 0, 0];
  for (let ch = 0; ch < 3; ch++)
    color[ch] =
      (wall[ch] * 0.62 + bulb[ch] * lit * 0.25) *
      (1 + (bulb[ch] - 1) * lit * 0.85) *
      (1 + lit * 0.3);
  return { color, lit };
}
/** Generates a tiled staggered masonry course and its tangent-space relief. */
function masonryMaps(weathering: boolean, relief: boolean): Texture[] {
  const size = 128,
    out = new Uint8Array(size * size * 4),
    normal = new Uint8Array(out.length);
  function height(x: number, y: number) {
    const row = Math.floor(y / 32),
      cx = (((x + (row % 2) * 16) % 32) + 32) % 32,
      cy = ((y % 32) + 32) % 32;
    return Math.min(1, (Math.min(cx, 32 - cx, cy, 32 - cy) + 0.2) / 1.5);
  }
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const h = height(x, y),
        row = Math.floor(y / 32),
        column = Math.floor((x + (row % 2) * 16) / 32) % 4;
      const grain = weathering ? (hash(row * 4 + column) - 0.5) * 0.14 : 0;
      const i = (y * size + x) * 4;
      out[i] =
        out[i + 1] =
        out[i + 2] =
          Math.round(235 * (1 + grain) * (0.65 + 0.35 * h));
      out[i + 3] = 255;
      normal[i] = Math.round(
        127.5 - 18 * (height(x + 1, y) - height(x - 1, y)),
      );
      normal[i + 1] = Math.round(
        127.5 - 18 * (height(x, y + 1) - height(x, y - 1)),
      );
      normal[i + 2] = normal[i + 3] = 255;
    }
  const map = (data: Uint8Array) =>
    new Texture({
      width: size,
      height: size,
      data,
      role: "data",
      filter: "linear",
      wrapS: "repeat",
      wrapT: "repeat",
      mipmaps: true,
    });
  return relief ? [map(out), map(normal)] : [map(out)];
}
/** A generated, independently owned facade. Disposal releases its mesh, geometry, material slots and baked textures. */
export class Skyscraper extends Mesh<readonly StandardMaterial[]> {
  constructor(
    geometry: BufferGeometry,
    materials: readonly StandardMaterial[],
    private readonly ownedTextures: readonly Texture[],
  ) {
    super(geometry, materials);
    this.name = "Skyscraper";
  }
  override dispose(): void {
    for (const t of this.ownedTextures) t.dispose();
    for (const m of this.material) m.dispose();
    this.geometry.dispose();
    super.dispose();
  }
}
/** Builds the detailed tower for a city shape or a standalone seeded building. */
export function createSkyscraper(
  options: SkyscraperOptions = {},
  surface: SkyscraperSurfaceOptions = {},
): Skyscraper {
  const geometry = skyscraperGeometry(options),
    n = geometry.vertexCount,
    ids = geometry.getAttribute("partId")!.array,
    rooms = geometry.getAttribute("roomCenter")!.array;
  const colors = new Float32Array(n * 4),
    uvs = new Float32Array(n * 2),
    pos = geometry.positions,
    normal = geometry.normals!,
    uv = geometry.uvs!;
  const base = linear(surface.color ?? skyscraperColor(options.seed ?? 35)),
    white: ColorRGB = [1, 1, 1];
  const slots: ColorRGB[] = [
    base,
    mix(base, white, 0.12),
    times(base, 0.55),
    mix(base, white, 0.22),
    white,
    mix(linear(0xf2f1ec), linear(0xcfccc2), 0.5),
    white,
    mix(times(base, 0.3), linear(0x24201c), 0.5),
    white,
  ];
  const awnings = [0x6a2f2f, 0x244a32, 0x22384f, 0x5a5e58, 0x201f22].map(
    linear,
  );
  const panes: number[] = [],
    emission: ColorRGB[] = [];
  const backing = mix(linear(0x13161a), linear(0x232b31), 0.5),
    shopBacking = linear(0x161a1e);
  const windowTint = linear(0xb6c6bf),
    shopTint = linear(0xccd4cf);
  let room: ReturnType<typeof roomAverage> = { color: white, lit: 0 };
  for (let i = 0; i < n; i++) {
    const id = ids[i],
      x = pos[i * 3],
      y = pos[i * 3 + 1],
      z = pos[i * 3 + 2];
    let color = slots[id];
    if (id === 4 || id === 6) {
      if (i % 6 === 0) {
        room = roomAverage(
          rooms[i * 3],
          rooms[i * 3 + 1],
          rooms[i * 3 + 2],
          surface.interiors !== false,
        );
        emission.push(
          times(room.color, room.lit * (id === 6 ? 2 : 2.2 * (1 - 0.68 * 0.6))),
        );
      }
      panes.push(i);
      uvs[i * 2] = emission.length - 1;
      const shop = id === 6,
        tint = shop ? shopTint : windowTint;
      const film = shop
        ? 0.14
        : Math.min(0.95, 0.68 + 0.4 * Math.max(0, 1 - uv[i * 2 + 1] / 0.32));
      const tinted: ColorRGB = [
        room.color[0] * tint[0],
        room.color[1] * tint[1],
        room.color[2] * tint[2],
      ];
      color = mix(tinted, shop ? shopBacking : backing, film);
    } else if (id === 0 || id === 1) {
      if (Math.abs(normal[i * 3 + 1]) < 0.7) {
        uvs[i * 2] = (x * normal[i * 3 + 2] - z * normal[i * 3]) / 2.4;
        uvs[i * 2 + 1] = y / 1.2;
      } else {
        uvs[i * 2] = uvs[i * 2 + 1] = 0.125;
      }
    } else if (id === 8) {
      const key =
        Math.imul(Math.floor(x * 0.2) + 65536, 73856093) ^
        Math.imul(Math.floor(z * 0.2) + 65536, 19349663);
      color = awnings[Math.floor(hash(key) * 5)];
    }
    colors.set(color, i * 4);
    colors[i * 4 + 3] = 1;
  }
  const side = Math.max(1, Math.ceil(Math.sqrt(emission.length))),
    pixels = new Uint8Array(side * side * 4);
  emission.forEach((rgb, i) => {
    for (let k = 0; k < 3; k++)
      pixels[i * 4 + k] = Math.round(Math.min(1, rgb[k]) * 255);
    pixels[i * 4 + 3] = 255;
  });
  for (const v of panes) {
    const key = uvs[v * 2];
    uvs[v * 2] = ((key % side) + 0.5) / side;
    uvs[v * 2 + 1] = (Math.floor(key / side) + 0.5) / side;
  }
  const lights = new Texture({
    width: side,
    height: side,
    data: pixels,
    role: "data",
    filter: "nearest",
  });
  const masonry = masonryMaps(
    surface.weathering !== false,
    surface.relief !== false,
  );
  geometry.colors = colors;
  geometry.uvs1 = uvs;
  const materials = [0.82, 0.82, 0.82, 0.8, 0.24, 0.52, 0.14, 0.6, 0.85].map(
    (roughness, id) =>
      new StandardMaterial({
        roughness,
        metalness: 0,
        vertexColors: true,
        ...(id <= 1
          ? {
              map: masonry[0],
              normalMap: masonry[1],
              textureTransforms: {
                map: { texCoord: 1 },
                normalMap: { texCoord: 1 },
              },
            }
          : {}),
        ...(id === 4 || id === 6
          ? {
              emissive: [1, 1, 1],
              emissiveMap: lights,
              textureTransforms: { emissiveMap: { texCoord: 1 } },
            }
          : {}),
      }),
  );
  return new Skyscraper(geometry, materials, [lights, ...masonry]);
}
