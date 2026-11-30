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
import { unwrapUVs, type BufferGeometry } from "@fourjs/geometry";
import { StandardMaterial } from "@fourjs/materials";
import { srgbToLinear } from "@fourjs/math";
import { Texture } from "@fourjs/render";
import { carBodySpec, carGeometry, carParts } from "./city-car.js";

type Body = Parameters<typeof carGeometry>[0];
type Spec = ReturnType<typeof carBodySpec>;
const size = 512;
// Quantize 16-bit linear samples to the nearest sRGB byte. One table serves all paint variants.
let encoding: Uint8Array | undefined;
function colorEncoding() {
  if (!encoding) {
    encoding = new Uint8Array(65536);
    let from = 0;
    for (let code = 0; code < 256; code++) {
      const to = Math.ceil(65535 * srgbToLinear((code + 0.5) / 255));
      encoding.fill(code, from, to);
      from = to;
    }
  }
  return encoding;
}
function rgb(hex: number) {
  return [16, 8, 0].map((s) => srgbToLinear(((hex >>> s) & 255) / 255));
}
const seal = rgb(0x13191c),
  glass = rgb(0x1d2b35),
  mirror = rgb(0x70808a),
  trim = rgb(0x202326),
  sign = rgb(0xffd66a),
  tyre = rgb(0x18191b),
  alloy = rgb(0xafb6ba),
  hub = rgb(0x171b20),
  grille = rgb(0x161a1c),
  plate = rgb(0xd8d9d3),
  head = rgb(0xd1e4eb),
  tail = rgb(0x7b1015),
  headLight = rgb(0xd9efff),
  tailLight = rgb(0xf00008),
  signLight = rgb(0xffd77b);
function smooth(a: number, b: number, x: number) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
function rect(x: number, y: number, w: number, h: number, r: number) {
  const u = Math.abs(x) - w + r,
    v = Math.abs(y) - h + r;
  const d =
    Math.hypot(Math.max(u, 0), Math.max(v, 0)) +
    Math.min(Math.max(u, v), 0) -
    r;
  return smooth(0.001, -0.001, d);
}
/** Stores fixed linear RGB plus a scalar paint contribution, physical factors and linear emission. */
function sample(
  out: Float64Array,
  s: Spec,
  id: number,
  x: number,
  y: number,
  z: number,
  nx: number,
  nz: number,
  u: number,
  v: number,
) {
  const wheelX = Math.abs(z) - s.wheelZ,
    wheelY = y - s.wheelRadius,
    d = Math.hypot(wheelX, wheelY);
  const flank = smooth(0.65, 0.85, Math.abs(x)),
    belt = s.front.base[1];
  let fixed: number[] = trim,
    fixedAmount = 0,
    paint = 0,
    rough = 0.32,
    metal = 0.25;
  let secondary = trim,
    secondaryAmount = 0,
    emission = headLight,
    intensity = 0;
  if (id === carParts.WINDOW) {
    let pane = rect(u - 0.5, v - 0.5, 0.455, 0.405, 0.035);
    let gasket = rect(u - 0.5, v - 0.5, 0.47, 0.43, 0.045);
    if (Math.abs(nx) > 0.5)
      for (const p of s.pillars) {
        pane *= smooth(0.043, 0.053, Math.abs(z - p));
        gasket *= smooth(0.026, 0.035, Math.abs(z - p));
      }
    paint = (1 - gasket) * (1 - pane);
    fixed = seal;
    fixedAmount = gasket * (1 - pane);
    secondary = glass;
    secondaryAmount = pane;
    rough += pane * (0.055 - rough);
    metal += pane * (0.85 - metal);
  } else if (id === carParts.TYRE) {
    fixed = tyre;
    fixedAmount =
      0.8 + 0.2 * smooth(s.wheelRadius * 0.85, s.wheelRadius * 0.94, d);
    rough = 0.85;
    metal = 0;
  } else if (id === carParts.ALLOY) {
    const angle = (Math.atan2(wheelY, wheelX) * 5) / (2 * Math.PI);
    const a = Math.max(
      smooth(0.62, 0.42, Math.abs(angle - Math.floor(angle) - 0.5) * 2),
      smooth(s.wheelRadius * 0.53, s.wheelRadius * 0.59, d),
      smooth(0.06, 0.035, d),
    );
    fixed = hub;
    fixedAmount = 1 - a;
    secondary = alloy;
    secondaryAmount = a;
    metal = 0.8;
  } else if (id === carParts.TRIM) {
    fixedAmount = 1;
    rough = 0.85;
    metal = 0;
  } else if (id === carParts.MIRROR && nz < -0.5) {
    fixed = mirror;
    fixedAmount = 1;
    rough = 0.055;
    metal = 0.85;
  } else if (id === carParts.SIGN) {
    fixed = sign;
    fixedAmount = 1;
    metal = 0;
    emission = signLight;
    intensity = 2;
  } else {
    const end = s.rails ? s.pillars[1] - 0.08 : s.rear.base[2] + 0.1;
    let seam = 0;
    for (const p of [s.front.base[2] - 0.04, s.pillars[0], end])
      seam = Math.max(seam, smooth(0.012, 0.004, Math.abs(z - p)));
    for (const p of [s.pillars[0], end])
      seam = Math.max(
        seam,
        rect(z - p - 0.17, y - belt + 0.1, 0.06, 0.011, 0.006),
      );
    seam *= flank * smooth(0.36, 0.43, y) * smooth(belt, belt - 0.025, y);
    paint =
      (1 +
        flank *
          (smooth(s.wheelRadius + 0.025, s.wheelRadius + 0.095, d) - 1) *
          0.28) *
      (0.7 + 0.3 * smooth(0.25, 0.65, y)) *
      (1 - 0.5 * seam);
    if (id === carParts.FRONT || id === carParts.REAR) {
      const front = id === carParts.FRONT,
        lamp = s.lamps[front ? 0 : 1],
        lampMask = rect(Math.abs(x) - 0.61, y - lamp, 0.19, 0.055, 0.018);
      const vent = Math.max(
        front ? rect(x, y - s.lamps[0] + 0.025, 0.3, 0.075, 0.025) : 0,
        rect(x, y - lamp + 0.29, 0.66, 0.045, 0.03),
      );
      const plateMask = rect(
        x,
        y - lamp + (front ? 0.2 : 0.17),
        0.155,
        0.055,
        0.008,
      );
      const stripe = y * 65 - Math.floor(y * 65) >= 0.5 ? 1 : 0.65;
      for (let k = 0; k < 3; k++)
        out[k] =
          (1 - lampMask) *
            ((1 - plateMask) * vent * grille[k] * stripe +
              plateMask * plate[k]) +
          lampMask * (front ? head : tail)[k];
      paint *= (1 - vent) * (1 - plateMask) * (1 - lampMask);
      emission = front ? headLight : tailLight;
      intensity = lampMask * (front ? 4 : 1.5);
    }
  }
  if (id !== carParts.FRONT && id !== carParts.REAR)
    for (let k = 0; k < 3; k++)
      out[k] = fixed[k] * fixedAmount + secondary[k] * secondaryAmount;
  out[3] = paint;
  out[4] = rough;
  out[5] = metal;
  for (let k = 0; k < 3; k++) out[6 + k] = emission[k] * intensity;
}

/** Bakes attributes barycentrically on the remapped mesh. The geometric UV remains available for pane seals. */
function rasterize(geometry: BufferGeometry, spec: Spec) {
  const pixels = size * size,
    coefficients = new Float32Array(4 * pixels);
  const physical = new Uint8Array(4 * pixels),
    emission = new Uint8Array(4 * pixels);
  const scores = new Float32Array(pixels).fill(-Infinity),
    out = new Float64Array(9);
  const uv = geometry.uvs!,
    atlas = geometry.uvs1!,
    ids = geometry.getAttribute("partId")!.array,
    order = geometry.indices!;
  const positions = geometry.positions,
    normals = geometry.normals!;
  for (let i = 0; i < order.length; i += 3) {
    const a = order[i],
      b = order[i + 1],
      c = order[i + 2];
    const ax = atlas[2 * a] * size,
      ay = atlas[2 * a + 1] * size,
      bx = atlas[2 * b] * size,
      by = atlas[2 * b + 1] * size,
      cx = atlas[2 * c] * size,
      cy = atlas[2 * c + 1] * size;
    const det = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (det === 0) continue;
    const hA = Math.abs(det) / Math.hypot(bx - cx, by - cy),
      hB = Math.abs(det) / Math.hypot(cx - ax, cy - ay),
      hC = Math.abs(det) / Math.hypot(ax - bx, ay - by);
    const left = Math.max(0, Math.floor(Math.min(ax, bx, cx) - 2)),
      right = Math.min(size - 1, Math.ceil(Math.max(ax, bx, cx) + 2));
    const bottom = Math.max(0, Math.floor(Math.min(ay, by, cy) - 2)),
      top = Math.min(size - 1, Math.ceil(Math.max(ay, by, cy) + 2));
    for (let y = bottom; y <= top; y++)
      for (let x = left; x <= right; x++) {
        const dx = x + 0.5 - ax,
          dy = y + 0.5 - ay;
        let wb = (dx * (cy - ay) - dy * (cx - ax)) / det,
          wc = ((bx - ax) * dy - (by - ay) * dx) / det,
          wa = 1 - wb - wc;
        const score = Math.min(wa * hA, wb * hB, wc * hC),
          pixel = y * size + x;
        if (score < -2 || score <= scores[pixel]) continue;
        scores[pixel] = score;
        // Extend the closest triangle into the two-texel gutters for linear sampling at seams.
        wa = Math.max(0, wa);
        wb = Math.max(0, wb);
        wc = Math.max(0, wc);
        const sum = wa + wb + wc;
        wa /= sum;
        wb /= sum;
        wc /= sum;
        function read(values: Float32Array, stride: number, k: number) {
          return (
            wa * values[stride * a + k] +
            wb * values[stride * b + k] +
            wc * values[stride * c + k]
          );
        }
        sample(
          out,
          spec,
          ids[a],
          read(positions, 3, 0),
          read(positions, 3, 1),
          read(positions, 3, 2),
          read(normals, 3, 0),
          read(normals, 3, 2),
          read(uv, 2, 0),
          read(uv, 2, 1),
        );
        const base = 4 * pixel;
        for (let k = 0; k < 4; k++) coefficients[base + k] = out[k];
        physical[base + 1] = Math.round(out[4] * 255);
        physical[base + 2] = Math.round(out[5] * 255);
        for (let k = 0; k < 3; k++)
          emission[base + k] = Math.round((out[6 + k] * 255) / 4);
        physical[base + 3] = emission[base + 3] = 255;
      }
  }
  return { coefficients, physical, emission };
}

/** Owns a car body with a second UV chart for baked r187 paint, glazing, wheel and lamp responses. Paint variants share geometry, roughness, metalness and emission. */
export function createCityCarSurface(type: Body) {
  const source = carGeometry(type);
  let geometry: BufferGeometry;
  try {
    geometry = unwrapUVs(source, { resolution: size, padding: 2 })!.meshes[0]
      .geometry;
  } finally {
    source.dispose();
  }
  const baked = rasterize(geometry, carBodySpec(type));
  const texture = (data: Uint8Array, color = false) =>
    new Texture({
      width: size,
      height: size,
      data,
      role: color ? "color" : "data",
      filter: "linear",
    });
  const metalRoughnessMap = texture(baked.physical),
    emissiveMap = texture(baked.emission);
  const materials = new Map<number, StandardMaterial>(),
    maps: Texture[] = [];
  return {
    geometry,
    /** Returns a shared PBR material for this packed sRGB paint. */
    material(paint: number) {
      if (geometry.disposed)
        throw new Error("City car surface has been disposed.");
      let result = materials.get(paint);
      if (!result) {
        const { coefficients } = baked;
        const tint = rgb(paint),
          encode = colorEncoding(),
          bytes = new Uint8Array(coefficients.length);
        for (let i = 0; i < bytes.length; i += 4) {
          for (let k = 0; k < 3; k++) {
            const linear = coefficients[i + k] + coefficients[i + 3] * tint[k];
            bytes[i + k] = encode[Math.round(linear * 65535)];
          }
          bytes[i + 3] = 255;
        }
        const map = texture(bytes, true);
        maps.push(map);
        result = new StandardMaterial({
          map,
          metalRoughnessMap,
          emissiveMap,
          metalness: 1,
          roughness: 1,
          emissive: [4, 4, 4],
          textureTransforms: {
            map: { texCoord: 1 },
            metalRoughnessMap: { texCoord: 1 },
            emissiveMap: { texCoord: 1 },
          },
        });
        materials.set(paint, result);
      }
      return result;
    },
    /** Releases the body geometry and every texture and material made for it. */
    dispose() {
      baked.coefficients = new Float32Array(0);
      baked.physical = baked.emission = new Uint8Array(0);
      geometry.dispose();
      metalRoughnessMap.dispose();
      emissiveMap.dispose();
      for (const material of materials.values()) material.dispose();
      for (const map of maps) map.dispose();
      materials.clear();
      maps.length = 0;
    },
  };
}
