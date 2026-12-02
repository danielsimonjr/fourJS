/** Default Rec. 709 luminance weights used by r187 CDL and grayscale fallbacks. */
export const SHADER_DISPLAY_REFERENCE_LUMA = [0.2126, 0.7152, 0.0722] as const;

/** Independent color-burn blend matching r187 `blendBurn`. */
export function referenceBlendBurn(
  base: readonly [number, number, number],
  blend: readonly [number, number, number],
): [number, number, number] {
  return base.map((channel, index) => {
    const divisor = blend[index] === 0 ? 1e-10 : blend[index];
    return 1 - Math.min(1, (1 - channel) / divisor);
  }) as [number, number, number];
}

/** Independent color-dodge blend matching r187 `blendDodge`. */
export function referenceBlendDodge(
  base: readonly [number, number, number],
  blend: readonly [number, number, number],
): [number, number, number] {
  return base.map((channel, index) =>
    Math.min(channel / (1 - blend[index] || 1e-10), 1),
  ) as [number, number, number];
}

/** Independent screen blend matching r187 `blendScreen`. */
export function referenceBlendScreen(
  base: readonly [number, number, number],
  blend: readonly [number, number, number],
): [number, number, number] {
  return base.map(
    (channel, index) => 1 - (1 - channel) * (1 - blend[index]),
  ) as [number, number, number];
}

/** Independent overlay blend matching r187 `blendOverlay`. */
export function referenceBlendOverlay(
  base: readonly [number, number, number],
  blend: readonly [number, number, number],
): [number, number, number] {
  return base.map((channel, index) => {
    const partner = blend[index];
    if (channel < 0.5) return 2 * channel * partner;
    return 1 - 2 * (1 - channel) * (1 - partner);
  }) as [number, number, number];
}

/** Independent straight-alpha source-over matching r187 `blendColor`. */
export function referenceBlendColor(
  base: readonly [number, number, number, number],
  top: readonly [number, number, number, number],
): [number, number, number, number] {
  const outAlpha = top[3] + base[3] * (1 - top[3]);
  if (outAlpha === 0) return [0, 0, 0, 0];
  const rgb = [0, 1, 2].map(
    (index) =>
      (top[index] * top[3] + base[index] * base[3] * (1 - top[3])) / outAlpha,
  ) as [number, number, number];
  return [...rgb, outAlpha];
}

/** Linear luminance for RGB using optional weights. */
export function referenceShaderLuminance(
  rgb: readonly [number, number, number],
  weights: readonly [number, number, number] = SHADER_DISPLAY_REFERENCE_LUMA,
): number {
  return weights.reduce((sum, weight, index) => sum + weight * rgb[index], 0);
}

/** Scalar grayscale matching r187 `grayscale` (the luminance of RGB). */
export function referenceShaderGrayscale(
  rgb: readonly [number, number, number],
  weights: readonly [number, number, number] = SHADER_DISPLAY_REFERENCE_LUMA,
): number {
  return referenceShaderLuminance(rgb, weights);
}

/** Saturation mix around input luminance. */
export function referenceShaderSaturation(
  rgb: readonly [number, number, number],
  amount = 1,
  weights: readonly [number, number, number] = SHADER_DISPLAY_REFERENCE_LUMA,
): [number, number, number] {
  const gray = referenceShaderLuminance(rgb, weights);
  return rgb.map((channel) =>
    Math.max(0, gray + (channel - gray) * amount),
  ) as [number, number, number];
}

/** Vibrance mix toward the strongest RGB channel. */
export function referenceShaderVibrance(
  rgb: readonly [number, number, number],
  amount = 0,
): [number, number, number] {
  const average = (rgb[0] + rgb[1] + rgb[2]) / 3;
  const largest = Math.max(rgb[0], rgb[1], rgb[2]);
  const weight = (largest - average) * amount * -3;
  return rgb.map((channel) =>
    Math.max(0, channel * (1 - weight) + largest * weight),
  ) as [number, number, number];
}

/** Hue rotation in radians around the gray axis. */
export function referenceShaderHue(
  rgb: readonly [number, number, number],
  radians = 1,
): [number, number, number] {
  const k = [0.57735, 0.57735, 0.57735];
  const cosine = Math.cos(radians);
  const sine = Math.sin(radians);
  const dotK = k.reduce((sum, weight, index) => sum + weight * rgb[index], 0);
  const cross = [
    k[1] * rgb[2] - k[2] * rgb[1],
    k[2] * rgb[0] - k[0] * rgb[2],
    k[0] * rgb[1] - k[1] * rgb[0],
  ];
  return rgb
    .map(
      (channel, index) =>
        channel * cosine + cross[index] * sine + k[index] * dotK * (1 - cosine),
    )
    .map((channel) => Math.max(0, channel)) as [number, number, number];
}

/** Posterize a scalar or vector channel count. */
export function referenceShaderPosterize(value: number, steps: number): number {
  return Math.floor(value * steps) / steps;
}

/** ASC CDL grading with per-channel power only when the slope term is positive. */
export function referenceShaderCdl(
  rgba: readonly [number, number, number, number],
  options: {
    slope?: readonly [number, number, number];
    offset?: readonly [number, number, number];
    power?: readonly [number, number, number];
    saturation?: number;
    coefficients?: readonly [number, number, number];
  } = {},
): [number, number, number, number] {
  const slope = options.slope ?? [1, 1, 1];
  const offset = options.offset ?? [0, 0, 0];
  const power = options.power ?? [1, 1, 1];
  const saturation = options.saturation ?? 1;
  const coefficients = options.coefficients ?? SHADER_DISPLAY_REFERENCE_LUMA;
  const luma = referenceShaderLuminance(
    rgba.slice(0, 3) as [number, number, number],
    coefficients,
  );
  const graded = rgba.slice(0, 3).map((channel, index) => {
    const biased = Math.max(0, channel * slope[index] + offset[index]);
    const powered = biased ** power[index];
    const mixed = biased > 0 ? powered : biased;
    return Math.max(0, luma + (mixed - luma) * saturation);
  }) as [number, number, number];
  return [...graded, rgba[3]];
}
