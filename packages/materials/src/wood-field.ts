import {
  parseColorRGB,
  srgbToLinearRGB,
  type ColorRGB,
  type Matrix4,
} from "@fourjs/math";
import { woodNoise, woodCells } from "./wood-noise.js";
import {
  woodPresets,
  type WoodParameters,
  type WoodSpecies,
} from "./wood-presets.js";

const clamp = (v: number) => Math.max(0, Math.min(1, v));
const softLight = (base: number, blend: number, strength: number) =>
  base + strength * base * (1 - base) * (2 * blend - 1);
function warp(
  x: number,
  y: number,
  z: number,
  strength: number,
  xy: number,
  zScale: number,
): [number, number] {
  const radial = Math.hypot(x, y);
  if (!radial) return [0, 0];
  const a = x * xy * 2.4,
    b = y * xy * 2.4,
    c = z * zScale * 2.4;
  return [
    x + (woodNoise(a, b, c, 0) * 0.5 * strength * x) / radial,
    y + (woodNoise(a, b, c, 1) * 0.5 * strength * y) / radial,
  ];
}
/** Creates a sampler of linear RGB wood albedo in local 3D coordinates. View distance controls ring and pore filtering. */
export function createWoodSampler(
  species: WoodSpecies = "teak",
  overrides: Partial<WoodParameters> = {},
  matrix?: Matrix4,
) {
  const p = { ...woodPresets[species], ...overrides };
  if (
    !(p.ringThickness > 0 && p.ringBias > 0 && p.ringBias < 1) ||
    Object.values(p).some((v) => typeof v === "number" && !Number.isFinite(v))
  )
    throw new RangeError("Invalid wood grain parameters.");
  const dark = srgbToLinearRGB(parseColorRGB(p.darkGrainColor), [0, 0, 0]),
    light = srgbToLinearRGB(parseColorRGB(p.lightGrainColor), [0, 0, 0]);
  return (
    x: number,
    y: number,
    z: number,
    viewDistance: number,
    out: ColorRGB,
  ): ColorRGB => {
    if (matrix) {
      const e = matrix.elements;
      [x, y, z] = [
        e[0] * x + e[4] * y + e[8] * z + e[12],
        e[1] * x + e[5] * y + e[9] * z + e[13],
        e[2] * x + e[6] * y + e[10] * z + e[14],
      ];
    }
    const first = warp(
      x,
      y,
      z,
      clamp(Math.hypot(x, y)) * p.centerSize,
      p.largeWarpScale,
      p.largeGrainStretch,
    );
    const main = warp(...first, 0, p.smallWarpStrength, p.smallWarpScale, 0.17);
    const fine = warp(...main, 0, p.fineWarpStrength, p.fineWarpScale, 0.17);
    const radius = Math.hypot(...fine),
      variance = radius * p.ringVarianceScale;
    const phase =
      ((woodNoise(variance, variance, 0, 0, true) * 0.5 + 0.5) *
        p.ringSizeVariance +
        radius) /
      p.ringThickness;
    const sharp = clamp(
      ((phase - Math.floor(phase)) * p.barkThickness) / p.ringBias,
    );
    const t = clamp(0.5 + (sharp - 0.5) / (2 * Math.max(viewDistance / 10, 1)));
    const rings = 0.5 + 0.5 * t * t * (3 - 2 * t);
    const angle = (Math.atan2(fine[1], fine[0]) + Math.PI) * 3;
    const detail =
      0.5 +
      0.5 *
        woodNoise(
          Math.sin(angle) * 0.1 * p.splotchScale,
          radius * 1.19 * p.splotchScale,
          Math.cos(angle) * z * 0.05 * p.splotchScale,
        );
    const cellWarp = warp(
      (main[0] * p.cellScale) / 50,
      (main[1] * p.cellScale) / 50,
      0,
      p.cellScale / 1000,
      0.1,
      1.77,
    );
    const cells = clamp(
      (woodCells(cellWarp[0] * 75, cellWarp[1] * 75) -
        p.cellSize / Math.max(viewDistance * 10, 1)) /
        0.21,
    );
    for (let i = 0; i < 3; i++)
      out[i] = softLight(
        softLight(dark[i] + (light[i] - dark[i]) * rings, cells, 0.407),
        detail,
        p.splotchIntensity,
      );
    return out;
  };
}
