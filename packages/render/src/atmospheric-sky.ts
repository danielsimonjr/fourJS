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
import { Vector3 } from "@fourjs/math";
import {
  cloudDefaults,
  cloudDaylight,
  sampleAtmosphericCloud,
  type AtmosphericCloudParameters,
} from "./atmospheric-clouds.js";
import { cubeFaceRay } from "./cube-face-ray.js";
import { encodeFloat16 } from "./float16.js";
import { Texture } from "./texture.js";

/** Parameters for cloud cover and the Preetham daylight model used by r187 Sky and SkyMesh. */
export interface AtmosphericSkyParameters extends AtmosphericCloudParameters {
  /** World-space sun position above or below the Y-up horizon. Magnitude affects the twilight fade. */
  readonly sunPosition?: readonly [number, number, number];
  readonly turbidity?: number;
  readonly rayleigh?: number;
  readonly mieCoefficient?: number;
  /** Henyey–Greenstein anisotropy in the open interval (-1, 1). */
  readonly mieDirectionalG?: number;
  /** Multiplier for the direct solar disc. Boolean values select zero or unit strength. */
  readonly showSunDisc?: boolean | number;
}
const defaults = {
  ...cloudDefaults,
  sunPosition: [0, 1, 0] as const,
  turbidity: 2,
  rayleigh: 1,
  mieCoefficient: 0.005,
  mieDirectionalG: 0.8,
  showSunDisc: true,
};
const rayleighRGB = [
  5.804542996261093e-6, 1.3562911419845635e-5, 3.0265902468824876e-5,
];
const mieRGB = [
  1.8399918514433978e14, 2.7798023919660528e14, 4.0790479543861094e14,
];
const ambient = [0, 0.0003, 0.00075];

/** A reusable linear RGBA16F radiance cube for native scene backgrounds and environment lighting. */
export class AtmosphericSky {
  readonly texture: Texture;
  private parameters: Required<AtmosphericSkyParameters>;
  private readonly words: Uint16Array;
  constructor(
    options: AtmosphericSkyParameters & { readonly faceSize?: number } = {},
  ) {
    const { faceSize = 129, ...parameters } = options;
    if (!Number.isSafeInteger(faceSize) || faceSize < 1 || faceSize > 1024)
      throw new RangeError("Sky faceSize must be 1–1024.");
    this.words = new Uint16Array(24 * faceSize * faceSize);
    this.texture = new Texture({
      width: faceSize,
      height: faceSize,
      dimension: "cube",
      format: "rgba16float",
      colorSpace: "linear",
      filter: "linear",
      data: new Uint8Array(this.words.buffer),
    });
    this.parameters = defaults;
    this.update(parameters);
  }

  /** Rebakes the existing texture in place and schedules its new pixels for upload on the next draw. */
  update(changes: AtmosphericSkyParameters): void {
    if (this.texture.disposed) throw new Error("Atmospheric sky is disposed.");
    const next = { ...this.parameters, ...changes };
    const {
      sunPosition,
      turbidity,
      rayleigh,
      mieCoefficient,
      mieDirectionalG: g,
      showSunDisc,
    } = next;
    const discStrength = Number(showSunDisc);
    if (!Number.isFinite(discStrength) || discStrength < 0)
      throw new RangeError("Sun disc strength must be finite and nonnegative.");
    const [sx, sy, sz] = sunPosition,
      length = Math.hypot(sx, sy, sz);
    if (
      !Number.isFinite(length) ||
      length === 0 ||
      ![turbidity, rayleigh, mieCoefficient].every(
        (v) => Number.isFinite(v) && v >= 0,
      ) ||
      !Number.isFinite(g) ||
      Math.abs(g) >= 1
    )
      throw new RangeError(
        "Invalid atmospheric scattering parameters or sun position.",
      );
    if (
      ![next.cloudCoverage, next.cloudElevation].every(
        (v) => Number.isFinite(v) && v >= 0 && v <= 1,
      ) ||
      ![next.cloudScale, next.cloudDensity].every(
        (v) => Number.isFinite(v) && v >= 0,
      ) ||
      !Number.isFinite(next.time * next.cloudSpeed)
    )
      throw new RangeError("Invalid atmospheric cloud parameters.");
    const sunX = sx / length,
      sunY = sy / length,
      sunZ = sz / length;
    const sunE =
      1000 *
      Math.max(0, 1 - Math.exp((Math.acos(sunY) - 1.6110731556870734) / 1.5));
    const fade = Math.exp(Math.min(0, sy / 450000));
    const betaR = rayleighRGB.map((k) => k * Math.max(0, rayleigh + fade - 1));
    const betaM = mieRGB.map(
      (k) => 0.434 * 0.2e-17 * turbidity * mieCoefficient * k,
    );
    if (!betaM.every(Number.isFinite))
      throw new RangeError("Atmospheric extinction exceeds the finite range.");
    const absG = Math.abs(g),
      minimumPhaseDenominator = (1 - absG) ** 2;
    const twilight = Math.min(1, (1 - sunY) ** 5);
    const dir = new Vector3(),
      size = this.texture.width;
    const cloud = { alpha: 0, light: 0 },
      daylight = cloudDaylight(sunY);
    let offset = 0;
    for (let face = 0; face < 6; face++)
      for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++) {
          cubeFaceRay(
            face,
            1 - (2 * (x + 0.5)) / size,
            1 - (2 * (y + 0.5)) / size,
            dir,
          ).normalize();
          const elevation = Math.max(0, dir.y);
          const airMass =
            1 /
            (elevation +
              0.15 *
                (93.885 - (Math.acos(elevation) * 180) / Math.PI) ** -1.253);
          const cosine = Math.max(
            -1,
            Math.min(1, dir.x * sunX + dir.y * sunY + dir.z * sunZ),
          );
          const rayleighPhase =
            (3 / (16 * Math.PI)) * (1 + (cosine * 0.5 + 0.5) ** 2);
          const miePhase =
            (1 - g * g) /
            (4 *
              Math.PI *
              (minimumPhaseDenominator +
                2 * absG * (1 - Math.sign(g) * cosine)) **
                1.5);
          const disc = discStrength
            ? Math.min(1, Math.max(0, (cosine - 0.9999566769464484) * 50000))
            : 0;
          sampleAtmosphericCloud(cloud, dir, cosine, next);
          for (let c = 0; c < 3; c++) {
            const r = betaR[c],
              m = betaM[c],
              extinction = Math.exp(-(r * 8400 + m * 1250) * airMass);
            const scattered =
              r + m > 0
                ? sunE *
                  ((r / (r + m)) * rayleighPhase + (m / (r + m)) * miePhase)
                : 0;
            const lin =
              (scattered * (1 - extinction)) ** 1.5 *
              (1 + twilight * (Math.sqrt(scattered * extinction) - 1));
            let solarDisc = 760 * disc * Math.min(sunE * extinction, 80);
            const skyAmbient = lin * 0.04 + ambient[c],
              night = 0.004 * extinction;
            let radiance = skyAmbient + night;
            if (cloud.alpha > 0) {
              const cloudColor =
                (skyAmbient + sunE * extinction * 0.0088 * cloud.light) *
                daylight;
              radiance -= cloud.alpha * night;
              if (next.cloudOccludesSunDisc) solarDisc *= 1 - cloud.alpha;
              solarDisc *= 1 - cloud.alpha * extinction;
              radiance += cloud.alpha * extinction * (cloudColor - radiance);
            }
            this.words[offset++] = encodeFloat16(
              Math.min(65504, radiance + solarDisc * discStrength),
            );
          }
          this.words[offset++] = 0x3c00;
        }
    this.parameters = { ...next, sunPosition: [sx, sy, sz] };
    this.texture.markDirty();
  }
  /** Releases the radiance cube. */
  dispose(): void {
    this.texture.dispose();
  }
}
