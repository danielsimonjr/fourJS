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
import { srgbToLinear, type ColorRGB } from "@fourjs/math";
import { Texture } from "@fourjs/render";
import { streetNoise } from "./city-paving.js";

type Prop = "lights" | "signals" | "cans" | "benches" | "hydrants" | "trees";
interface Surface {
  color: ColorRGB;
  rough: number;
  metal: number;
  emission?: ColorRGB;
}
const palette = new Map<number, ColorRGB>();
function rgb(hex: number): ColorRGB {
  let c = palette.get(hex);
  if (!c) {
    c = [
      srgbToLinear(((hex >>> 16) & 255) / 255),
      srgbToLinear(((hex >>> 8) & 255) / 255),
      srgbToLinear((hex & 255) / 255),
    ];
    palette.set(hex, c);
  }
  return c;
}
const mix = (a: ColorRGB, b: ColorRGB, t: number): ColorRGB => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
const mul = (a: ColorRGB, t: number): ColorRGB => [
  a[0] * t,
  a[1] * t,
  a[2] * t,
];
const fract = (x: number) => x - Math.floor(x);
function smooth(a: number, b: number, x: number) {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
function turbulence(x: number, y: number, z: number, octaves = 2) {
  let sum = 0,
    weight = 1;
  for (let i = 0; i < octaves; i++) {
    sum += weight * streetNoise(x, y, z);
    x *= 2;
    y *= 2;
    z *= 2;
    weight *= 0.5;
  }
  return sum;
}
function sample(
  role: Prop,
  id: number,
  x: number,
  y: number,
  z: number,
  ny: number,
  u: number,
  v: number,
): Surface {
  switch (role) {
    case "lights":
      return id === 1
        ? {
            color: rgb(0xfff0cc),
            rough: 0.3,
            metal: 0,
            emission: rgb(0xffe2a6),
          }
        : { color: rgb(0x40433d), rough: 0.5, metal: 0.7 };
    case "signals":
      return {
        color: rgb([0x233029, 0x3a0a06, 0x402608, 0x2bd24b][id]),
        rough: id === 0 ? 0.5 : 0.3,
        metal: id === 0 ? 0.7 : 0,
        emission: id === 3 ? rgb(0x2bd24b) : undefined,
      };
    case "benches": {
      if (id === 1) return { color: rgb(0x232322), rough: 0.5, metal: 0.6 };
      const grain = turbulence(x * 3, y * 60, z * 60) * 0.5 + 0.5;
      const board = fract(
        Math.sin((Math.floor(z * 10.5) + Math.floor(y * 8) * 7.3) * 17.53) *
          43758.5453,
      );
      const stained = mix(
        rgb(0x5e412a),
        rgb(0x8a6242),
        grain * 0.7 + board * 0.3,
      );
      return {
        color: mix(
          stained,
          rgb(0x7c7468),
          (turbulence(x * 1.6, y * 1.6, z * 1.6) * 0.5 + 0.5) * 0.45,
        ),
        rough: grain * 0.25 + 0.65,
        metal: 0,
      };
    }
    case "hydrants": {
      if (id === 1) return { color: rgb(0x8a8a80), rough: 0.45, metal: 0.8 };
      const wear = turbulence(x * 9, y * 9, z * 9, 3) * 0.5 + 0.5,
        rust = Math.max(smooth(0.28, 0.02, y), smooth(0.55, 0.85, wear) * 0.5);
      return {
        color: mix(
          mix(rgb(0x8f2f1e), rgb(0xb85a38), wear * 0.6),
          rgb(0x4a2c1a),
          rust * 0.8,
        ),
        rough: wear * 0.3 + rust * 0.25 + 0.5,
        metal: 0.15,
      };
    }
    case "cans": {
      if (id === 2)
        return {
          color: mix(
            rgb(0x24221d),
            rgb(0xa89e88),
            turbulence(x * 34, y * 34, z * 34) * 0.5 + 0.5 >= 0.82
              ? smooth(0.6, 0.75, y)
              : 0,
          ),
          rough: 0.9,
          metal: 0,
        };
      const green = mul(rgb(0x39543a), 1 - smooth(0.45, 0.05, y) * 0.5);
      const wires = smooth(
        0.3,
        0.2,
        Math.min(
          Math.abs(fract(u * 26 + v * 9) - 0.5),
          Math.abs(fract(u * 26 - v * 9) - 0.5),
        ),
      );
      return {
        color: id === 1 ? mul(green, 1.15) : mix(rgb(0x101210), green, wires),
        rough: 0.55,
        metal: 0.5,
      };
    }
    case "trees": {
      if (id === 2)
        return {
          color: mix(
            rgb(0x121110),
            rgb(0x3a3835),
            smooth(0.35, 0.5, fract(Math.hypot(x, z) * 11)),
          ),
          rough: 0.7,
          metal: 0.4,
        };
      if (id === 0) {
        const ridge = 1 - Math.abs(turbulence(x * 9, y * 1.4, z * 9));
        return {
          color: mix(
            rgb(0x4a3a2a),
            rgb(0x6f5e46),
            smooth(0.55, 1, ridge) * 0.7,
          ),
          rough: ridge * 0.12 + 0.82,
          metal: 0,
        };
      }
      const patch = turbulence(x * 0.55, y * 0.55, z * 0.55) * 0.5 + 0.5,
        tuft = turbulence(x * 2.2, y * 2.2, z * 2.2) * 0.5 + 0.5,
        sparkle = streetNoise(x * 9, y * 9, z * 9) * 0.5 + 0.5;
      const ao =
        smooth(0.1, 1.05, Math.hypot(x, y - 3.9, z - 0.1) / 3.1) * 0.5 + 0.5;
      return {
        color: mul(
          mix(
            mix(rgb(0x33511f), rgb(0x5d7c33), ny * 0.5 + 0.5),
            rgb(0x77822f),
            patch * 0.55,
          ),
          (tuft * 0.35 + 0.75) * (sparkle * 0.24 + 0.88) * ao,
        ),
        rough: sparkle * 0.15 + 0.8,
        metal: 0,
      };
    }
  }
}
function pixel(data: Uint8Array, index: number, c: ColorRGB) {
  for (let i = 0; i < 3; i++)
    data[index + i] = Math.round(Math.max(0, Math.min(1, c[i])) * 255);
  data[index + 3] = 255;
}
/** Bakes native physical street-prop shading into padded triangle charts; placements share the resulting draw resources. */
export function cityPropSurface(
  role: Prop,
  source: BufferGeometry,
  own: <T extends { dispose(): void }>(resource: T) => T,
) {
  const constant = role === "lights" || role === "signals",
    geometry = constant ? source : own(source.toNonIndexed()),
    ids = geometry.getAttribute("partId")!.array,
    charts = constant ? (role === "lights" ? 2 : 4) : geometry.vertexCount / 3;
  const columns = Math.ceil(Math.sqrt(charts)),
    cell = constant ? 4 : Math.min(24, Math.floor(512 / columns)),
    width = columns * cell,
    height = Math.ceil(charts / columns) * cell;
  const bytes = width * height * 4,
    albedo = new Uint8Array(bytes),
    mr = new Uint8Array(bytes),
    emission = constant ? new Uint8Array(bytes) : null;
  const uv = new Float32Array(geometry.vertexCount * 2),
    p = geometry.positions,
    n = geometry.normals!,
    t = geometry.uvs!;
  for (let v = 0; v < geometry.vertexCount; v++) {
    const chart = constant ? ids[v] : Math.floor(v / 3),
      ox = (chart % columns) * cell,
      oy = Math.floor(chart / columns) * cell;
    uv[v * 2] = (ox + 1.5 + (!constant && v % 3 === 1 ? cell - 3 : 0)) / width;
    uv[v * 2 + 1] =
      (oy + 1.5 + (!constant && v % 3 === 2 ? cell - 3 : 0)) / height;
  }
  for (let chart = 0; chart < charts; chart++) {
    const vertex = chart * 3,
      ox = (chart % columns) * cell,
      oy = Math.floor(chart / columns) * cell;
    for (let j = 0; j < cell; j++)
      for (let i = 0; i < cell; i++) {
        let a = Math.max(0, (i - 1) / (cell - 3)),
          b = Math.max(0, (j - 1) / (cell - 3));
        const sum = a + b;
        if (sum > 1) {
          a /= sum;
          b /= sum;
        }
        const interp = (arr: Float32Array, step: number, k: number) => {
          const v = vertex * step + k;
          return (
            arr[v] * (1 - a - b) + arr[v + step] * a + arr[v + 2 * step] * b
          );
        };
        const s = constant
          ? sample(role, chart, 0, 0, 0, 0, 0, 0)
          : sample(
              role,
              ids[vertex],
              interp(p, 3, 0),
              interp(p, 3, 1),
              interp(p, 3, 2),
              interp(n, 3, 1),
              interp(t, 2, 0),
              interp(t, 2, 1),
            );
        const offset = ((oy + j) * width + ox + i) * 4;
        pixel(albedo, offset, s.color);
        pixel(mr, offset, [0, s.rough, s.metal]);
        if (emission) pixel(emission, offset, s.emission ?? [0, 0, 0]);
      }
  }
  geometry.uvs1 = uv;
  const tex = (data: Uint8Array) =>
    own(
      new Texture({
        width,
        height,
        data,
        colorSpace: "linear",
        filter: "linear",
      }),
    );
  const uv1 = { texCoord: 1 as const },
    gain = role === "lights" ? 60 : 18;
  const material = own(
    new StandardMaterial({
      map: tex(albedo),
      metalRoughnessMap: tex(mr),
      roughness: 1,
      metalness: 1,
      ...(emission
        ? {
            emissive: [gain, gain, gain] as ColorRGB,
            emissiveMap: tex(emission),
          }
        : {}),
      textureTransforms: { map: uv1, metalRoughnessMap: uv1, emissiveMap: uv1 },
    }),
  );
  return { geometry, material };
}
