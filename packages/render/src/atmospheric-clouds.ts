/*! Atmospheric scattering model adapted from three.js r187 Sky / SkyMesh.
The MIT License

Copyright © 2010-2026 three.js authors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
*/
import type { Vector3 } from "@fourjs/math";

/** Authored cloud cover and elapsed simulation time for an atmospheric sky. */
export interface AtmosphericCloudParameters {
  readonly cloudScale?: number;
  readonly cloudSpeed?: number;
  readonly cloudCoverage?: number;
  readonly cloudDensity?: number;
  readonly cloudElevation?: number;
  /** Elapsed seconds, supplied by the application for repeatable cloud motion. */
  readonly time?: number;
  /** SkyMesh attenuates the direct disc through cloud. Set false for the r187 WebGL Sky formula. */
  readonly cloudOccludesSunDisc?: boolean;
}
/** Initial cloud controls matching the r187 atmospheric shaders. */
export const cloudDefaults = {
  cloudScale: 0.0002,
  cloudSpeed: 0.00002,
  cloudCoverage: 0.4,
  cloudDensity: 0.4,
  cloudElevation: 0.5,
  time: 0,
  cloudOccludesSunDisc: true,
};
const clamp = (v: number) => Math.max(0, Math.min(1, v));
const fract = (v: number) => v - Math.floor(v);
const f = Math.fround;
function smooth(t: number) {
  const a = clamp(t);
  return a * a * (3 - 2 * a);
}
function quintic(t: number) {
  return t * t * t * (t * (t * 6 - 15) + 10);
}
/** Dot the hashed single-precision lattice gradient with the displacement from its corner. */
function gradientDot(x: number, y: number, dx: number, dy: number) {
  const px = fract(f(x * f(0.1031))),
    py = fract(f(y * f(0.103))),
    pz = fract(f(x * f(0.0973)));
  const dot = f(
    f(f(px * f(py + f(33.33))) + f(py * f(pz + f(33.33)))) +
      f(pz * f(px + f(33.33))),
  );
  const a = f(px + dot),
    b = f(py + dot),
    c = f(pz + dot);
  return (
    (2 * fract(f(f(a + b) * c)) - 1) * dx +
    (2 * fract(f(f(a + c) * b)) - 1) * dy
  );
}
function noise(x: number, y: number) {
  const i = Math.floor(x),
    j = Math.floor(y),
    dx = x - i,
    dy = y - j;
  const u = quintic(dx),
    v = quintic(dy);
  const a = gradientDot(i, j, dx, dy),
    b = gradientDot(i + 1, j, dx - 1, dy),
    c = gradientDot(i, j + 1, dx, dy - 1),
    d = gradientDot(i + 1, j + 1, dx - 1, dy - 1);
  return 1.6 * ((a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v);
}
/** Samples four drifting noise octaves and returns extinction and forward scattering for this line of sight. */
export function sampleAtmosphericCloud(
  out: { alpha: number; light: number },
  direction: Vector3,
  cosine: number,
  p: Required<AtmosphericCloudParameters>,
) {
  out.alpha = 0;
  if (direction.y <= 0 || p.cloudCoverage === 0 || p.cloudDensity === 0) return;
  const elevation = 1 - 0.9 * p.cloudElevation,
    drift = p.time * p.cloudSpeed;
  const scale = p.cloudScale / (direction.y * elevation),
    u = direction.x * scale + drift,
    v = direction.z * scale + drift;
  let x = u * 1000,
    y = v * 1000,
    field = 0,
    amplitude = 1;
  for (let octave = 0; octave < 4; octave++) {
    field += amplitude * noise(x, y);
    amplitude *= 0.5;
    x = x * 2 + drift * 300;
    y = y * 2 + drift * 300;
  }
  const density = clamp(0.7 * field + 0.5),
    threshold =
      1 - clamp(p.cloudCoverage + noise(u * 300, v * 300) * 0.37 * 0.6);
  const depth = Math.max(0, density - threshold);
  if (depth === 0) return;
  const horizon = smooth(direction.y / (0.03 + 0.06 * p.cloudElevation)),
    mask = smooth(depth / 0.3) * horizon;
  const beer = Math.exp(-4 * depth),
    shade = 0.45 + 0.55 * clamp(beer * (1 - beer * beer) * 2.6);
  const silver = Math.min(3, 0.51 / (1.49 - 1.4 * cosine) ** 1.5);
  out.alpha = (1 - Math.exp(-12 * depth * p.cloudDensity)) * horizon;
  out.light = shade + silver * mask * (1 - mask) * 4 * 0.6;
}
/** Daylight available to illuminate cloud banks after twilight. */
export function cloudDaylight(sunY: number): number {
  return Math.max(0.03, smooth((sunY + 0.08) / 0.38));
}
