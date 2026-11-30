/**
 * Component geometry adapted from Three.js r187 city generators.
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
import type { BufferGeometry } from "@fourjs/geometry";
import { StandardMaterial } from "@fourjs/materials";
import { srgbToLinear } from "@fourjs/math";
import { Texture } from "@fourjs/render";

const tile = 6,
  size = 256,
  spacing = tile / size;
const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
const rotate = (x: number, n: number) => (x << n) | (x >>> (32 - n));
function gradient(
  ix: number,
  iy: number,
  iz: number,
  x: number,
  y: number,
  z: number,
) {
  const init = 0xdeadbeef + 25;
  let a = init + ix,
    b = init + iy,
    c = init + iz;
  c = (c ^ b) - rotate(b, 14);
  a = (a ^ c) - rotate(c, 11);
  b = (b ^ a) - rotate(a, 25);
  c = (c ^ b) - rotate(b, 16);
  a = (a ^ c) - rotate(c, 4);
  b = (b ^ a) - rotate(a, 14);
  c = (c ^ b) - rotate(b, 24);
  const h = c & 15,
    u = h < 8 ? x : y,
    v = h < 4 ? y : h === 12 || h === 14 ? x : z;
  return (h & 1 ? -u : u) + (h & 2 ? -v : v);
}
/** Samples the three-dimensional MaterialX gradient field used by r187 street surfaces. */
export function streetNoise(x: number, y: number, z: number) {
  const ix = Math.floor(x),
    iy = Math.floor(y),
    iz = Math.floor(z);
  x -= ix;
  y -= iy;
  z -= iz;
  const u = fade(x),
    v = fade(y),
    w = fade(z);
  let sum = 0;
  for (let k = 0; k < 2; k++)
    for (let j = 0; j < 2; j++)
      for (let i = 0; i < 2; i++) {
        sum +=
          gradient(ix + i, iy + j, iz + k, x - i, y - j, z - k) *
          (i ? u : 1 - u) *
          (j ? v : 1 - v) *
          (k ? w : 1 - w);
      }
  return sum * 0.982;
}
const rgb = (hex: number) =>
  [16, 8, 0].map((s) => srgbToLinear(((hex >>> s) & 255) / 255));
function joint(x: number, width: number) {
  const distance = Math.abs(x - Math.round(x / 1.5) * 1.5);
  const t = Math.min(
    1,
    Math.max(0, (width + spacing / 2 - distance) / spacing),
  );
  return t * t * (3 - 2 * t);
}
/** Supplies independent metric pavement UVs and the darker granite wall tone. */
export function mapCityPaving(g: BufferGeometry, curb: boolean) {
  const uv = new Float32Array(g.vertexCount * 2),
    tint = new Float32Array(g.vertexCount * 4).fill(1);
  for (let i = 0; i < g.vertexCount; i++) {
    const k = i * 3,
      ny = g.normals![k + 1];
    uv[2 * i] = g.positions[k] / tile + 0.5;
    uv[2 * i + 1] = -g.positions[k + 2] / tile + 0.5;
    if (curb && ny < 0.85) {
      const t = Math.min(1, Math.max(0, (ny - 0.5) / 0.35));
      const shade = 0.7 + 0.3 * t * t * (3 - 2 * t);
      tint.fill(shade, i * 4, i * 4 + 3);
    }
  }
  g.uvs1 = uv;
  if (curb) g.colors = tint;
}
/** A bounded six-metre pavement tile with independent albedo, relief and roughness maps. */
export function createCityPaving(
  curb: boolean,
  height: number,
  own: (texture: Texture) => Texture,
) {
  const albedo = new Uint8Array(size * size * 4),
    normal = new Uint8Array(albedo.length),
    metalRough = new Uint8Array(albedo.length);
  const relief = new Float32Array(size * size);
  const low = rgb(curb ? 0x46463f : 0x6f6f68),
    high = rgb(curb ? 0x5c5c54 : 0x8c8c82);
  for (let j = 0; j < size; j++)
    for (let i = 0; i < size; i++) {
      const x = (i + 0.5) * spacing - tile / 2,
        z = tile / 2 - (j + 0.5) * spacing,
        index = j * size + i,
        offset = index * 4;
      const hash =
        Math.sin(Math.floor(x / 1.5) * 127.1 + Math.floor(z / 1.5) * 311.7) *
        43758.5453;
      const panel = hash - Math.floor(hash),
        scale = curb ? 0.6 : 0.5,
        tone = streetNoise(x * scale, height * scale, z * scale) * 0.5 + 0.5;
      const frequency = curb ? 18 : 14,
        grit =
          streetNoise(x * frequency, height * frequency, z * frequency) *
          (curb ? 0.05 : 0.07);
      const groove = Math.max(
        joint(x, curb ? 0.04 : 0.045),
        joint(z, curb ? 0.04 : 0.045),
      );
      for (let k = 0; k < 3; k++) {
        const stone =
          (low[k] + (high[k] - low[k]) * tone) *
            (curb ? 1 : 1 + (panel - 0.5) * 0.16) +
          grit;
        albedo[offset + k] = Math.round(
          255 * Math.max(0, stone * (1 - groove * (curb ? 0.4 : 0.45))),
        );
      }
      albedo[offset + 3] = 255;
      metalRough[offset + 1] = Math.round(
        255 * (curb ? 0.7 + tone * 0.1 : 0.92 - panel * 0.05),
      );
      metalRough[offset + 3] = 255;
      const f = curb ? 4 : 3;
      relief[index] =
        streetNoise(x * f, height * f, z * f) * (curb ? 0.002 : 0.003) -
        (curb ? 0 : groove * 0.012);
    }
  const at = (x: number, y: number) =>
    relief[((y + size) % size) * size + ((x + size) % size)];
  for (let j = 0; j < size; j++)
    for (let i = 0; i < size; i++) {
      const x = (at(i - 1, j) - at(i + 1, j)) / (2 * spacing),
        y = (at(i, j - 1) - at(i, j + 1)) / (2 * spacing),
        len = Math.hypot(x, y, 1),
        offset = (j * size + i) * 4;
      normal.set(
        [
          Math.round((0.5 + x / (2 * len)) * 255),
          Math.round((0.5 + y / (2 * len)) * 255),
          Math.round((0.5 + 1 / (2 * len)) * 255),
          255,
        ],
        offset,
      );
    }
  const tex = (data: Uint8Array) =>
    own(
      new Texture({
        width: size,
        height: size,
        data,
        wrapS: "repeat",
        wrapT: "repeat",
        filter: "linear",
        mipmaps: true,
        colorSpace: "linear",
      }),
    );
  const uv = { texCoord: 1 as const };
  return new StandardMaterial({
    map: tex(albedo),
    normalMap: tex(normal),
    metalRoughnessMap: tex(metalRough),
    roughness: 1,
    metalness: 0,
    vertexColors: curb,
    textureTransforms: { map: uv, normalMap: uv, metalRoughnessMap: uv },
  });
}
