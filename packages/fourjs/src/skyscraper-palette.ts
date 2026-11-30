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
import { srgbToLinear, type ColorRGB } from "@fourjs/math";
/** Converts a packed sRGB swatch to the linear material working space. */
export const linearSwatchFromHex = (hex: number): ColorRGB => [
  srgbToLinear(((hex >>> 16) & 255) / 255),
  srgbToLinear(((hex >>> 8) & 255) / 255),
  srgbToLinear((hex & 255) / 255),
];
/** Interpolates two linear RGB colors. */
export function mix(a: ColorRGB, b: ColorRGB, t: number): ColorRGB {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}
/** Scales a linear RGB intensity. */
export function times(a: ColorRGB, n: number): ColorRGB {
  return [a[0] * n, a[1] * n, a[2] * n];
}
/** Portable unsigned PCG permutation used for the city materials. */
export function hash(key: number) {
  const state = (Math.imul(key, 747796405) + 2891336453) >>> 0,
    word = Math.imul((state >>> ((state >>> 28) + 4)) ^ state, 277803737);
  return ((word ^ (word >>> 22)) >>> 0) / 4294967296;
}

/** Creates the deterministic room random source from its pane-local center. */
export function roomRandom(x: number, y: number, z: number) {
  const key =
    Math.imul(Math.floor(x * 2) + 2097152, 73856093) ^
    Math.imul(Math.floor(y * 2) + 2097152, 19349663) ^
    Math.imul(Math.floor(z * 2) + 2097152, 83492791);
  const random = (a: number, b: number, c: number) =>
    hash(key + Math.round((a + b * 7 + c * 13) * 100));
  return random;
}
