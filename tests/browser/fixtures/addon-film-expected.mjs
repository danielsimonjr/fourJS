/**
 * Independent expected values for the r187 film-family add-on comparisons.
 *
 * This file imports no renderer and no fourJS package: every number here is
 * plain arithmetic over the known input image and the uniform value a row
 * names. `addon-film-page.mjs` imports the same image, so the pixels both
 * engines are asked to produce are the ones this file describes.
 *
 * ## Readback order
 *
 * `bx`/`by` address a texel in the order both sides are read back: row 0 is
 * the **bottom** row. fourJS's `readPixels` returns that order on both
 * backends (`packages/render-webgpu/src/wgpu-readback.ts` flips WebGPU's
 * top-first copy rows into it), and the r187 side of every row is its **WebGL**
 * renderer reading its own render target, which is bottom-up by definition.
 * No row treats one backend's row 0 as the other's.
 *
 * ## What each module's oracle pins down, and what it does not
 *
 * `FilmShader` and `DigitalGlitch` call r187's `rand()`, namely
 * `fract(sin(dot(uv, vec2(12.9898, 78.233))) * 43758.5453)`. That hash is
 * chaotic in the low bits of its argument: one float ulp of difference in the
 * argument moves the result by tenths, and a GPU's `sin` is not the CPU's
 * `Math.sin`. No CPU function therefore reproduces it from `uv` alone, and this
 * file does not pretend to. It treats the hash as **one sample per texel whose
 * value the reference render supplies**, and then pins every uniform down
 * exactly:
 *
 * - `solveFilmGrain` recovers the single factor `1 + c` that multiplies all
 *   three channels, and reports `spread` — the disagreement between the
 *   channels. The shader multiplies rgb by one factor, so a well-formed pixel
 *   has `spread` at rounding scale; a per-channel disagreement means the
 *   arithmetic is not this shader's.
 * - `filmExpected` then predicts `intensity = 0`, `0.5` and `1` from that one
 *   factor, including the `clamp(0.1 + noise, 0, 1)` saturation.
 * - `filmGrayFromColor` predicts a grayscale row from the colour row at the
 *   same `time` **without the factor at all**: luminance is linear and the
 *   factor is channel-independent, so `luma(rgb * f) == luma(rgb) * f`.
 * - `glitchExpected` is exact at `amount = 0`, where the snow term and the rgb
 *   offset both vanish. `solveGlitchSnow` derives the snow from a pair of rows
 *   at identical settings differing only in `amount`, and reports `spread`
 *   across the four channels, because `200 * amount * vec4(rand(...) * 0.2)`
 *   adds one scalar to each.
 *
 * `DotScreenShader` and `AfterimageShader` are exact arithmetic at every row,
 * with no free sample anywhere.
 */

/** Source width in texels. */
export const WIDTH = 8;
/** Source height in texels. */
export const HEIGHT = 4;
/** The magenta every destination is cleared to before a row is drawn. */
export const CLEAR = [1, 0, 1, 1];

/**
 * One input texel. Every component is a multiple of 1/16, so it is exact as a
 * half float: the `rgba16float` source holds the same value on both sides with
 * no upload rounding. `(0, 0)` is neutral grey and every other texel is a
 * saturated colour. The pattern is asymmetric in both axes, so a mirrored
 * sampler cannot pass.
 */
export function sourceTexel(bx, by) {
  if (bx === 0 && by === 0) return [0.5, 0.5, 0.5, 1];
  return [
    (((bx * 3 + by * 5) % 13) + 2) / 16,
    (((bx * 7 + by) % 13) + 1) / 16,
    (((bx * 5 + by * 9) % 13) + 3) / 16,
    (bx + by) % 3 === 0 ? 0.75 : 1,
  ];
}

/** The input image in readback order. */
export function sourceImage(width = WIDTH, height = HEIGHT) {
  const texels = [];
  for (let by = 0; by < height; by++)
    for (let bx = 0; bx < width; bx++) texels.push(sourceTexel(bx, by));
  return texels;
}

/** The texels every row is sampled at, off-axis in both directions. */
export const TEXELS = [
  ["grey", 0, 0],
  ["saturated", 3, 1],
  ["corner", 6, 2],
  ["edge", 5, 3],
];

/** Shorthand for one texel of a row at `(bx, by)`. */
export function texelAt(image, bx, by, width = WIDTH) {
  return image[by * width + bx];
}

/** The half-float unit near `value`: 1/1024 of its leading bit. */
export function channelUnit(value) {
  return 2 ** Math.max(-24, Math.floor(Math.log2(Math.abs(value || 1))) - 10);
}

/** Rec. 709 linear-light luminance, the weights r187's `luminance` prints. */
export function luminance(rgb) {
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}

/** Texel centre of `(bx, by)` as normalized uv, bottom row first. */
export function texelUv(bx, by, width = WIDTH, height = HEIGHT) {
  return [(bx + 0.5) / width, (by + 0.5) / height];
}

/**
 * Bilinear sample of the input image at normalized `u`, `v` with
 * clamp-to-edge addressing — what `texture2D(tDiffuse, p)` does with r187's
 * `LinearFilter` default on a non-repeating texture.
 */
export function sampleSource(u, v, width = WIDTH, height = HEIGHT) {
  const x = u * width - 0.5,
    y = v * height - 0.5;
  const x0 = Math.floor(x),
    y0 = Math.floor(y);
  const fx = x - x0,
    fy = y - y0;
  const at = (bx, by) =>
    sourceTexel(
      Math.min(width - 1, Math.max(0, bx)),
      Math.min(height - 1, Math.max(0, by)),
    );
  return [0, 1, 2, 3].map(
    (c) =>
      at(x0, y0)[c] * (1 - fx) * (1 - fy) +
      at(x0 + 1, y0)[c] * fx * (1 - fy) +
      at(x0, y0 + 1)[c] * (1 - fx) * fy +
      at(x0 + 1, y0 + 1)[c] * fx * fy,
  );
}

/**
 * `FilmShader`'s output for one texel, given the base colour and the grain
 * factor `1 + c` its coordinate hashes to. Every term after `factor` is the
 * shader's own arithmetic, including `clamp(0.1 + noise, 0, 1)` — the factor
 * is already clamped, so `factor` is never above `2`.
 */
export function filmExpected({ base, intensity, grayscale, factor }) {
  const rgb = [0, 1, 2].map(
    (i) => base[i] + (base[i] * factor - base[i]) * intensity,
  );
  const out = grayscale
    ? [luminance(rgb), luminance(rgb), luminance(rgb)]
    : rgb;
  return [out[0], out[1], out[2], base[3]];
}

/**
 * Recovers the grain factor a `FilmShader` row at a non-zero `intensity`
 * implies. `spread` is the disagreement between the three channels; the grain
 * multiplies all of them by one factor, so a well-formed pixel has `spread` at
 * rounding scale and `factor` inside `[1, 2]`. `clamped` is true where the
 * recovered factor is exactly the clamp's upper bound, where the row cannot
 * tell a saturated grain from a larger one.
 */
export function solveFilmGrain(base, pixel, intensity) {
  if (!(intensity > 0))
    throw new RangeError("Only a non-zero film intensity carries a grain.");
  const factors = [0, 1, 2].map(
    (i) => 1 + (pixel[i] / base[i] - 1) / intensity,
  );
  return {
    factor: factors[0],
    spread: Math.max(...factors) - Math.min(...factors),
    clamped: factors[0] >= 2,
    factors,
  };
}

/**
 * Predicts a grayscale `FilmShader` row from the colour row at the same
 * `time`, with no knowledge of the grain: the grain is one multiplicative
 * factor per texel, and luminance is linear in the colour.
 */
export function filmGrayFromColor(colourPixel) {
  const luma = luminance(colourPixel);
  return [luma, luma, luma, colourPixel[3]];
}

/**
 * `DotScreenShader`'s terms for one texel: the pattern argument on each axis,
 * its two sines, and the ink they produce.
 *
 * `uv` is the destination-normalized coordinate the shader samples at, and
 * `size` is `tSize` — the **source's** texel size, which r187's pass writes
 * from `readBuffer.width/height` each frame. Taking them separately is what
 * lets a row pair differ in `tSize` alone: two rows over uniform-coloured
 * sources of different sizes share a base colour and a `uv`, so the only term
 * that can move is the pattern's own argument.
 */
export function dotScreenTerms({ base, center, angle, scale, uv, size }) {
  const average = (base[0] + base[1] + base[2]) / 3;
  const s = Math.sin(angle),
    c = Math.cos(angle);
  const tx = uv[0] * size[0] - center[0],
    ty = uv[1] * size[1] - center[1];
  const px = (c * tx - s * ty) * scale,
    py = (s * tx + c * ty) * scale;
  const sinX = Math.sin(px),
    sinY = Math.sin(py);
  return {
    average,
    px,
    py,
    sinX,
    sinY,
    ink: average * 10 - 5 + sinX * sinY * 4,
  };
}

/** `DotScreenShader`'s output for one texel, from {@link dotScreenTerms}. */
export function dotScreenExpected(args) {
  const { ink } = dotScreenTerms(args);
  return [ink, ink, ink, args.base[3]];
}

/**
 * The largest deviation a GPU's `sin` shows from the correctly rounded value
 * over the arguments these rows use, measured rather than assumed: a full-
 * screen pass evaluating `sin(x)` for `x = 0 .. 5` read back through a float
 * target differed from `Math.sin` by at most `1.9e-4`, and this is the next
 * power of two above it. It is the only term the CPU oracle cannot compute —
 * the arithmetic around it is exact — so the row tolerance adds its
 * contribution explicitly rather than hiding it in a wider constant.
 */
export const SINE_DEVIATION = 2 ** -12;

/**
 * The `DotScreenShader` row tolerance: the half-float write unit of the row's
 * own value, plus the pattern's amplification of the two sine evaluations
 * (`4 * sin(px) * sin(py)`, so one deviating sine moves the ink by at most
 * `4 * SINE_DEVIATION` times the other sine). It is derived from the shader's
 * structure and the row's terms, never from the row's peak.
 */
export function dotScreenTolerance({ ink, sinX, sinY }) {
  return (
    channelUnit(ink) * (1 + Math.abs(ink)) +
    4 * SINE_DEVIATION * (Math.abs(sinX) + Math.abs(sinY))
  );
}

/**
 * The uniform colour the `tSize` rows paint their sources with: identical at
 * every texel, so a smaller source holds the same colours as a larger one and
 * only `tSize` differs between the two rows.
 */
export const FLAT = [0.625, 0.375, 0.875, 1];

/** Nearest-sample of the 4x4 displacement map's red channel, clamped in uv. */
export function nearestRed(displacement, u, v) {
  const x = Math.min(3, Math.max(0, Math.floor(u * 4)));
  const y = Math.min(3, Math.max(0, Math.floor(v * 4)));
  return displacement[y * 4 + x];
}

/**
 * `DigitalGlitch`'s coordinate displacement at one texel: the band wrap on
 * each axis, then the displacement-map jitter. Returned separately from the
 * colour so a row can assert the displacement itself.
 */
export function glitchPosition(uv, displacement, settings) {
  const { seed, seedX, seedY, distortionX, distortionY, bandWidth } = settings;
  const p = [uv[0], uv[1]];
  const disp = nearestRed(displacement, p[0] * seed * seed, p[1] * seed * seed);
  if (p[1] < distortionX + bandWidth && p[1] > distortionX - bandWidth * seed)
    p[1] = seedX > 0 ? 1 - (p[1] + distortionY) : distortionY;
  if (p[0] < distortionY + bandWidth && p[0] > distortionY - bandWidth * seed)
    p[0] = seedY > 0 ? distortionX : 1 - (p[0] + distortionX);
  const delta = (disp * seed) / 5;
  p[0] += seedX * delta;
  p[1] += seedY * delta;
  return { position: p, displacement: disp };
}

/**
 * `DigitalGlitch`'s fragment stage at one texel for an explicit snow sample.
 * `displacement` is the 4x4 red channel of `tDisp` in row-major order and
 * `settings` names every non-texture uniform the shader declares. At
 * `amount = 0` the snow is zero and the rgb offset vanishes, so the result is
 * exact; at a non-zero amount `solveGlitchSnow` supplies the snow.
 */
export function glitchExpected({
  uv,
  displacement,
  settings,
  snow = 0,
  width = WIDTH,
  height = HEIGHT,
}) {
  const { amount, angle } = settings;
  const { position } = glitchPosition(uv, displacement, settings);
  const offset = [amount * Math.cos(angle), amount * Math.sin(angle)];
  const red = sampleSource(
    position[0] + offset[0],
    position[1] + offset[1],
    width,
    height,
  );
  const middle = sampleSource(position[0], position[1], width, height);
  const blue = sampleSource(
    position[0] - offset[0],
    position[1] - offset[1],
    width,
    height,
  );
  return [red[0] + snow, middle[1] + snow, blue[2] + snow, middle[3] + snow];
}

/**
 * Recovers `DigitalGlitch`'s snow sample from a row at `amount` and the same
 * row at `amount = 0`. `spread` is the disagreement between the four channels;
 * `200 * amount * vec4(rand(...) * 0.2)` adds one scalar to each, so a
 * well-formed pixel has `spread` at rounding scale and `snow` inside
 * `[0, 40 * amount]`.
 */
export function solveGlitchSnow(zeroAmountPixel, amountPixel, amount) {
  if (!(amount > 0))
    throw new RangeError("Only a non-zero glitch amount adds snow.");
  const samples = amountPixel.map(
    (value, i) => (value - zeroAmountPixel[i]) / (40 * amount),
  );
  return {
    snow: samples[0],
    spread: Math.max(...samples) - Math.min(...samples),
    samples,
  };
}

/**
 * `AfterimageShader`'s output for one texel: the newest frame against the
 * damped history, where history channels at or below 0.1 have expired.
 */
export function afterimageExpected(oldPixel, newPixel, damp) {
  return newPixel.map((value, i) =>
    Math.max(value, oldPixel[i] <= 0.1 ? 0 : oldPixel[i] * damp),
  );
}

/**
 * The history frame's texels: some channels expire at 0.1, some survive, and
 * every component is a multiple of 1/16 so it is exact in a half float — the
 * damped product is then the only rounding in the row.
 */
export function previousTexel(bx, by) {
  return [
    ((bx + 3) % 5) / 16,
    ((bx * 2 + by + 1) % 7) / 16,
    ((by * 3 + 1) % 5) / 16,
    (bx + by) % 2 === 0 ? 0.25 : 0.5,
  ];
}

/** The newest frame's texels, chosen so either side wins the maximum. */
export function latestTexel(bx, by) {
  return [
    ((bx * 5 + by * 3) % 11) / 16,
    ((bx + by * 7) % 9) / 16,
    ((bx * 3 + by) % 13) / 16,
    1,
  ];
}

/** The history image in readback order. */
export function previousImage(width = WIDTH, height = HEIGHT) {
  const texels = [];
  for (let by = 0; by < height; by++)
    for (let bx = 0; bx < width; bx++) texels.push(previousTexel(bx, by));
  return texels;
}

/** The newest image in readback order. */
export function latestImage(width = WIDTH, height = HEIGHT) {
  const texels = [];
  for (let by = 0; by < height; by++)
    for (let bx = 0; bx < width; bx++) texels.push(latestTexel(bx, by));
  return texels;
}

/** The glitch displacement map's red channel, row-major, used by both sides. */
export const DISPLACEMENT = Array.from(
  { length: 16 },
  (_, i) => ((i * 5 + 3) % 16) / 16,
);

/**
 * The `DigitalGlitch` settings every row starts from. The band window
 * (`distortionX/Y`) straddles the middle of the image and `bandWidth` is wide
 * enough that some sampled texels fall inside a band and some outside, so each
 * of the two band uniforms moves at least one sampled texel.
 */
export const GLITCH = {
  amount: 0.05,
  angle: 0.4,
  seed: 2,
  seedX: 0.6,
  seedY: -0.6,
  distortionX: 0.4,
  distortionY: 0.6,
  bandWidth: 0.15,
};
