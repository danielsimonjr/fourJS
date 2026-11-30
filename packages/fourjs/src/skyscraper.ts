import { SkyscraperWeather } from "./skyscraper-weather.js";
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
import { StandardMaterial, type NodeMaterial } from "@fourjs/materials";
import type { ColorRGB } from "@fourjs/math";
import {
  hash,
  linearSwatchFromHex as linear,
  mix,
  roomRandom,
  times,
} from "./skyscraper-palette.js";
import {
  furnishRoom,
  createStockAtlas,
  createRoomAtlas,
  createRoomMaterial,
} from "./skyscraper-interior.js";
import { Mesh, Texture } from "@fourjs/render";

/** Native façade appearance. Set interiors to true for furnished glazing, "average" (default) for distant rooms, or false for dark panes. */
export interface SkyscraperSurfaceOptions {
  color?: number;
  interiors?: "average" | boolean;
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
function roomAverage(x: number, y: number, z: number, enabled: boolean) {
  if (!enabled) return { color: linear(0x1d2328), lit: 0 };
  const random = roomRandom(x, y, z);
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
export class Skyscraper<
  M extends StandardMaterial | NodeMaterial = StandardMaterial,
> extends Mesh<readonly M[]> {
  constructor(
    geometry: BufferGeometry,
    materials: readonly M[],
    private readonly ownedTextures: readonly Texture[],
    private readonly weather?: SkyscraperWeather,
  ) {
    super(geometry, materials);
    this.name = "Skyscraper";
  }
  override get bindGeometry(): BufferGeometry {
    const geometry = super.bindGeometry;
    this.weather?.update(
      geometry,
      this.transform.worldMatrix,
      this.transform.worldVersion,
    );
    return geometry;
  }
  override get geometry(): BufferGeometry {
    const geometry = super.geometry;
    this.weather?.update(
      geometry,
      this.transform.worldMatrix,
      this.transform.worldVersion,
    );
    return geometry;
  }
  override set geometry(geometry: BufferGeometry) {
    super.geometry = geometry;
  }
  override dispose(): void {
    for (const t of this.ownedTextures) t.dispose();
    for (const m of this.material) m.dispose();
    super.geometry.dispose();
    super.dispose();
  }
}
/** Builds the detailed tower for a city shape or a standalone seeded building. */
export function createSkyscraper(
  options?: SkyscraperOptions,
  surface?: SkyscraperSurfaceOptions & { interiors?: false | "average" },
): Skyscraper;
export function createSkyscraper(
  options: SkyscraperOptions | undefined,
  surface: SkyscraperSurfaceOptions,
): Skyscraper<StandardMaterial | NodeMaterial>;
export function createSkyscraper(
  options: SkyscraperOptions = {},
  surface: SkyscraperSurfaceOptions = {},
): Skyscraper<StandardMaterial | NodeMaterial> {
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
  const furnished = surface.interiors === true;
  const furniture: number[][] = [];
  const shops: Parameters<typeof createStockAtlas>[0][number][] = [];
  const sizes = geometry.getAttribute("roomSize")!.array;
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
        if (furnished) {
          const random = roomRandom(
              rooms[i * 3],
              rooms[i * 3 + 1],
              rooms[i * 3 + 2],
            ),
            width = sizes[i * 2],
            height = sizes[i * 2 + 1];
          const record = furnishRoom(id === 6, width, height, random);
          if (id === 6) {
            record[7] = shops.length;
            shops.push({ width, height, random });
          }
          furniture.push(record);
        } else {
          room = roomAverage(
            rooms[i * 3],
            rooms[i * 3 + 1],
            rooms[i * 3 + 2],
            surface.interiors !== false,
          );
          emission.push(
            times(
              room.color,
              room.lit * (id === 6 ? 2 : 2.2 * (1 - 0.68 * 0.6)),
            ),
          );
        }
      }
      panes.push(i);
      uvs[i * 2] = (furnished ? furniture : emission).length - 1;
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
  const side = Math.max(
      1,
      Math.ceil(Math.sqrt((furnished ? furniture : emission).length)),
    ),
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
  const lights = furnished
    ? null
    : new Texture({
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
  const weather =
    surface.weathering === false
      ? undefined
      : new SkyscraperWeather(geometry, furnished);
  const fallback = furnished
    ? new Texture({
        width: 1,
        height: 1,
        dimension: "cube",
        data: new Uint8Array(24),
        role: "data",
      })
    : null;
  const stock = furnished ? createStockAtlas(shops) : null;
  const atlas = stock ? createRoomAtlas(furniture, side, stock.side) : null;
  const materials = [0.82, 0.82, 0.82, 0.8, 0.24, 0.52, 0.14, 0.6, 0.85].map(
    (roughness, id) => {
      if ((id === 4 || id === 6) && atlas && stock && fallback)
        return createRoomMaterial(
          atlas,
          side,
          id === 6,
          stock,
          fallback,
          weather?.film ?? null,
        );
      return new StandardMaterial({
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
      });
    },
  );
  const textures = [...masonry];
  if (weather?.film) textures.push(weather.film);
  if (fallback) textures.push(fallback);
  if (lights) textures.push(lights);
  if (atlas && stock) textures.push(atlas, stock.texture);
  return new Skyscraper(geometry, materials, textures, weather);
}
