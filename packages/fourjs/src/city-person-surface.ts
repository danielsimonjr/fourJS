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

const cell = 32,
  width = cell * 4,
  height = cell * 3;
// Constant skin, trouser and handle colors need only a few texels.
// Reserve the largest chart for the hairline and facial features.
const charts = [
  [64, 0, 4],
  [0, 0, 64],
  [96, 0, 32],
  [68, 0, 4],
  [64, 64, 32],
  [0, 64, 32],
  [64, 32, 32],
  [72, 0, 4],
  [96, 32, 32],
  [32, 64, 32],
] as const;
const groups = [
  [0xc68863, 0xa96f4c, 0x8a5535, 0x6b3d24, 0xd9a077],
  [0x1a1512, 0x3a2a1a, 0x584022, 0x6e6862, 0x2a2624],
  [
    0x2b3a52, 0x33332f, 0x8a6a44, 0x5a2f2f, 0x4f5238, 0x6a6a66, 0x222024,
    0x7d3f22,
  ],
  [0xe8e6e0, 0xb8c4d8, 0xcfc8b8, 0x9aa7b8],
  [0x22242c, 0x35485b, 0x51473d, 0x7c7160, 0x252526],
];
const colors = new Map<number, ColorRGB>();
function rgb(hex: number): ColorRGB {
  let c = colors.get(hex);
  if (!c) {
    c = [
      srgbToLinear(((hex >>> 16) & 255) / 255),
      srgbToLinear(((hex >>> 8) & 255) / 255),
      srgbToLinear((hex & 255) / 255),
    ];
    colors.set(hex, c);
  }
  return c;
}
const mix = (a: ColorRGB, b: ColorRGB, t: number): ColorRGB => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
const scale = (a: ColorRGB, t: number): ColorRGB => [
  a[0] * t,
  a[1] * t,
  a[2] * t,
];
const clamp = (x: number) => Math.max(0, Math.min(1, x));
function smooth(a: number, b: number, x: number) {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}
// The large multiplier in r187's sine hash makes even sub-ULP trig differences
// select different outfits. Use a deterministic float32 quarter-wave interpolation
// through π/6, π/3 and π/2, as in Chromium's SwiftShader reference renderer.
const f32 = Math.fround;
const quarterWave = (() => {
  const t = [1 / 12, 1 / 6, 1 / 4],
    x = t.map((v) => v * v),
    y = t.map((v) => Math.sin(2 * Math.PI * v) / v);
  const d = (y[1] - y[0]) / (x[1] - x[0]);
  const a = ((y[2] - y[1]) / (x[2] - x[1]) - d) / (x[2] - x[0]);
  const b = d - a * (x[0] + x[1]);
  return [f32(a), f32(b), f32(y[0] - x[0] * (b + a * x[0]))];
})();
function outfitLane(seed: number, salt: number) {
  const a = f32(f32(seed + salt) * f32(12.9898));
  const turn = f32(0.25 - a * f32(1 / (2 * Math.PI)));
  const t = f32(0.25 - Math.abs(turn - Math.round(turn))),
    t2 = f32(t * t);
  const [p, q, r] = quarterWave;
  const sine = f32(t * f32(f32(p * t2 + q) * t2 + r));
  const hash = f32(sine * f32(43758.5453));
  return hash - Math.floor(hash);
}
function palette(seed: number) {
  const lane = (salt: number) => outfitLane(seed, salt);
  const pick = (i: number, salt: number) =>
    rgb(
      groups[i][
        Math.min(
          groups[i].length - 1,
          Math.floor(lane(salt) * groups[i].length),
        )
      ],
    );
  const skin = pick(0, 17),
    hair = pick(1, 3),
    coat = pick(2, 29),
    shirt = pick(3, 71),
    legs = pick(4, 47);
  const jacket = lane(89) > 0.42,
    sneaker = lane(5) > 0.4,
    style = lane(13);
  const upper = sneaker
    ? lane(31) >= 0.55
      ? rgb(0xc8c3b8)
      : rgb(0x252b32)
    : mix(rgb(0x201e1c), rgb(0x4a3524), lane(23));
  return (id: number, u: number, v: number): [ColorRGB, number] => {
    switch (id) {
      case 0:
        return [skin, 0.6];
      case 1: {
        const a = u * Math.PI * 2,
          x = Math.sin(a) * 0.09,
          z = Math.cos(a) * 0.09,
          y = 1.53 + v * 0.23;
        const line =
          (1.55 + 0.06 * style) * (1 - smooth(-0.025, 0.07, z)) +
          (1.67 + 0.04 * style) * smooth(-0.025, 0.07, z) +
          x * (style - 0.5) * 0.35;
        const fringe = smooth(line - 0.003, line + 0.003, y),
          front = smooth(0.045, 0.075, z);
        const eyes =
          smooth(0.013, 0.006, Math.abs(Math.abs(x) - 0.036)) * front;
        const shade =
          1 -
          eyes *
            (0.65 * smooth(0.005, 0.0015, Math.abs(y - 1.651)) +
              0.35 * smooth(0.0035, 0.001, Math.abs(y - 1.665))) -
          0.25 *
            smooth(0.03, 0.016, Math.abs(x)) *
            smooth(0.004, 0.001, Math.abs(y - 1.58)) *
            front;
        return [mix(scale(skin, shade), hair, fringe), 0.6 + 0.25 * fringe];
      }
      case 2:
      case 8: {
        const x = Math.abs((u - 0.5) * 0.42),
          y = 1 + v * 0.52,
          front = id === 2 ? 1 : 0;
        const opening = (y - 1.33) * 0.42,
          shirtV =
            smooth(1.33, 1.35, y) *
            smooth(1.5, 1.48, y) *
            smooth(0.004, 0, x - opening) *
            front;
        const lapel =
            smooth(0.025, 0.009, Math.abs(x - opening)) *
            (1 - shirtV) *
            smooth(1.32, 1.37, y) *
            front,
          zip = smooth(0.008, 0.003, x) * front;
        return [
          jacket
            ? mix(scale(coat, 1 - lapel * 0.25 - zip * 0.35), shirt, shirtV)
            : scale(
                coat,
                1 -
                  Math.max(smooth(1.065, 1.035, y), smooth(1.455, 1.48, y)) *
                    0.18 -
                  zip * 0.3,
              ),
          0.85,
        ];
      }
      case 3:
        return [legs, 0.85];
      case 4: {
        const y = -0.09 + u * 0.12,
          z = -0.08 + v * 0.27,
          sole = smooth(-0.064, -0.074, y),
          lace = z * 110;
        const laces =
          smooth(0.68, 0.78, lace - Math.floor(lace)) *
          smooth(-0.015, 0.005, y) *
          smooth(-0.01, 0.015, z);
        return [
          mix(
            mix(upper, rgb(sneaker ? 0xd5d1c8 : 0x191816), sole),
            rgb(0xaba89f),
            laces * 0.45,
          ),
          0.85,
        ];
      }
      case 5:
      case 9: {
        const seam = smooth(0.045, 0.02, Math.min(u, v, 1 - u, 1 - v)),
          flap = smooth(0.02, 0.008, Math.abs(v - 0.72));
        const buckle =
          id === 9
            ? smooth(0.06, 0.045, Math.abs(u - 0.5)) *
              smooth(0.07, 0.05, Math.abs(v - 0.72))
            : 0;
        return [
          mix(
            scale(rgb(0x49372a), 1 - Math.max(seam, flap) * 0.35),
            rgb(0x8f8878),
            buckle,
          ),
          0.55,
        ];
      }
      case 6:
        return [
          mix(coat, jacket ? shirt : scale(coat, 0.75), smooth(0.94, 0.985, u)),
          0.85,
        ];
      default:
        return [rgb(0x30261f), 0.55];
    }
  };
}
/** Assigns pose-stable face, clothing and accessory charts to an unindexed pedestrian mesh, shared by the crowd. */
export function mapPersonGeometry(source: BufferGeometry) {
  const g = source.toNonIndexed(),
    ids = g.getAttribute("partId")!.array,
    uv0 = g.uvs!,
    p = g.positions,
    uv = new Float32Array(g.vertexCount * 2);
  for (let i = 0; i < g.vertexCount; i++) {
    const v = i * 3,
      tri = Math.floor(i / 3) * 9;
    let id = ids[i],
      u = uv0[i * 2],
      w = uv0[i * 2 + 1];
    if (id === 1) {
      const y = u;
      u = w;
      w = (y - 1.53) / 0.23;
    }
    if (id === 2) {
      u = p[v] / 0.42 + 0.5;
      w = (p[v + 1] - 1) / 0.52;
      if ((p[tri + 2] + p[tri + 5] + p[tri + 8]) / 3 < 0.05) id = 8;
    }
    if (id === 4) {
      u = (u + 0.09) / 0.12;
      w = (w + 0.08) / 0.27;
    }
    if (id === 5 && Math.abs(g.normals![v]) > 0.8) id = 9;
    const [ox, oy, edge] = charts[id];
    uv[2 * i] = (ox + 1.5 + clamp(u) * (edge - 3)) / width;
    uv[2 * i + 1] = (oy + 1.5 + clamp(w) * (edge - 3)) / height;
  }
  g.uvs1 = uv;
  return g;
}
/** Creates a compact per-seed physical material for a pedestrian's charted pose; the caller owns both textures. */
export function cityPersonMaterial(
  seed: number,
  own: (texture: Texture) => Texture,
) {
  const evaluate = palette(seed),
    data = new Uint8Array(width * height * 4),
    rough = new Uint8Array(data.length);
  for (let id = 0; id < 10; id++) {
    const [ox, oy, edge] = charts[id];
    for (let j = 0; j < edge; j++)
      for (let i = 0; i < edge; i++) {
        const [c, r] = evaluate(
            id,
            clamp((i - 1) / (edge - 3)),
            clamp((j - 1) / (edge - 3)),
          ),
          k = ((j + oy) * width + i + ox) * 4;
        for (let ch = 0; ch < 3; ch++)
          data[k + ch] = Math.round(255 * clamp(c[ch]));
        data[k + 3] = 255;
        rough[k + 1] = Math.round(255 * r);
        rough[k + 3] = 255;
      }
  }
  const tex = (d: Uint8Array) =>
    own(
      new Texture({
        width,
        height,
        data: d,
        colorSpace: "linear",
        filter: "linear",
      }),
    );
  const uv = { texCoord: 1 as const };
  return new StandardMaterial({
    map: tex(data),
    metalRoughnessMap: tex(rough),
    metalness: 0,
    roughness: 1,
    textureTransforms: { map: uv, metalRoughnessMap: uv },
  });
}
