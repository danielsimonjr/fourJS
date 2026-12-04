/**
 * Independent expected values for `BokehShader2` and `DOFMipMapShader`
 * (#1409e-2), the depth-of-field pair of the scene-input add-on packets.
 *
 * This file imports no renderer and no fourJS package. Every number is plain
 * arithmetic over the shared scene-input harness of #1409e-0
 * (`addon-scene-inputs-expected.mjs`): one box-and-sphere scene rendered by
 * both engines into a colour image, a window-depth image, and packed normals.
 * This packet samples two of those three inputs — the colour and the depth —
 * and never rebuilds the scene, the camera or the passes.
 *
 * ## How the two r187 modules read the harness
 *
 * - `BokehShader2` (`examples/jsm/shaders/BokehShader2.js`) reads depth with
 *   `texture2D( tDepth, vUv.xy ).x` — the **red channel**, no packing, and the
 *   module declares **no `DEPTH_PACKING` define at all**. (The v1
 *   `BokehShader.js` is the one whose default `DEPTH_PACKING` is 1 and which
 *   #1409e-1 must set to 0; this module never packs.) So the harness's
 *   window-depth-in-red texture is exactly what it expects, with nothing to
 *   configure.
 * - `DOFMipMapShader` reads the same red channel, and samples `tColor` with
 *   `texture2D( tColor, vUv, 2.0 * maxblur * abs( focus - depth.x ) )` — a
 *   **mip-level bias**, so its colour input must carry a mip chain. The page
 *   uploads the harness's own colour image as a mipmapped 32×32 texture on
 *   both engines; this file derives the chain it must have and the trilinear
 *   value the bias selects.
 *
 * ## Why the rows are exact
 *
 * The harness colour image is the analytic scene at every texel except one
 * silhouette texel `(11, 8)` where both engines rasterise the box one texel
 * past the centre-ray oracle (measured: the engines agree with each other
 * there bit for bit, and agree with the oracle at all other 1023 texels). The
 * flat rows sample the sphere interior and its neighbourhood, three to eleven
 * texels from that texel; the challenger's `maxblur` rows gather three texels
 * past it and do cross silhouettes, so their check gates the harness colour at
 * every footprint texel on both engines instead of assuming this paragraph.
 * {@link BOKEH2_ORACLE_EXCEPTION} names the texel and {@link bokeh2Footprint}
 * enumerates, for the schedule this file exports, every tap's bilinear
 * footprint — the check proves none of them touches it.
 *
 * ## The depth is quantised, and the oracle quantises it too
 *
 * The engines read window depth out of a half-float red channel, so the value
 * the shaders linearise is `half(windowDepth(distance))` — not the analytic
 * number. {@link halfRound} performs the same IEEE binary16 rounding, and
 * {@link depthAt} applies it to the harness oracle's analytic depth. Every
 * gate texel this file samples reproduces the engines' stored depth exactly
 * (asserted in the check), so `linearize(depthAt(...))` is the value both
 * shaders compute rather than an approximation of it.
 *
 * ## Readback order
 *
 * `bx`/`by` address a texel in the harness oracle's order: row 0 is the
 * **bottom** row, as in `addon-scene-inputs-expected.mjs` and every merged
 * film/blur family oracle.
 */

import {
  CLEAR,
  FAR,
  FIELD_OF_VIEW,
  NEAR,
  SIZE,
  SPHERE_CENTER,
  SPHERE_RADIUS,
  halfFloatUnit,
  sceneTexel,
} from "./addon-scene-inputs-expected.mjs";

export {
  CLEAR,
  FAR,
  FIELD_OF_VIEW,
  NEAR,
  SIZE,
  SPHERE_CENTER,
  SPHERE_RADIUS,
  halfFloatUnit,
};

// ---------------------------------------------------------------------------
// Depth: the harness's analytic window depth, quantised the way the engines
// store it
// ---------------------------------------------------------------------------

/** Round a float to the nearest IEEE binary16 value and back, as `rgba16float` storage does. */
export function halfRound(value) {
  const view = new DataView(new ArrayBuffer(2));
  view.setUint16(0, toHalfBits(value), true);
  return fromHalfBits(view.getUint16(0, true));
}

/**
 * The binary16 bit pattern nearest `value` (round to nearest, ties to even) —
 * the conversion `rgba16float` storage performs, written out so the oracle can
 * apply it without a renderer.
 */
export function toHalfBits(value) {
  if (!Number.isFinite(value)) return value > 0 ? 0x7c00 : 0xfc00;
  const sign = value < 0 ? 0x8000 : 0;
  const magnitude = Math.abs(value);
  if (magnitude >= 65520) return sign | 0x7c00;
  if (magnitude < 2 ** -24) return sign;
  let exponent = Math.floor(Math.log2(magnitude));
  // Normalise so the significand's leading bit is the hidden bit.
  let significand = magnitude / 2 ** exponent;
  if (significand >= 2) {
    significand /= 2;
    exponent += 1;
  }
  if (exponent < -14) {
    // Subnormal: no hidden bit; the quantum is 2^-24.
    const quantum = 2 ** -24;
    const steps = Math.round(magnitude / quantum);
    return sign | Math.min(0x3ff, steps);
  }
  let mantissa = Math.round((significand - 1) * 1024);
  let biased = exponent + 15;
  if (mantissa === 1024) {
    mantissa = 0;
    biased += 1;
  }
  if (biased >= 31) return sign | 0x7c00;
  return sign | (biased << 10) | mantissa;
}

/** Decode a binary16 bit pattern to a double. */
export function fromHalfBits(bits) {
  const sign = (bits & 0x8000) === 0 ? 1 : -1;
  const exponent = (bits >> 10) & 0x1f;
  const mantissa = bits & 0x3ff;
  if (exponent === 0) return sign * mantissa * 2 ** -24;
  if (exponent === 31) return mantissa === 0 ? sign * Infinity : NaN;
  return sign * (1 + mantissa / 1024) * 2 ** (exponent - 15);
}

/** The harness scene's window depth at one texel, quantised as the `rgba16float` depth target holds it. */
export function depthAt(bx, by) {
  return halfRound(sceneTexel(bx, by).depth);
}

/**
 * The harness scene's window depth at one texel as the **24-bit depth
 * attachment** holds it — the form fourJS's effect passes read.
 *
 * ## Why this file has two depth quantisations, and why the rows need both
 *
 * The two engines do not read the same number. r187's `BokehShader2` samples
 * `tDepth`, the harness's `rgba16float` red channel, so it sees
 * `half(windowDepth)`. fourJS's `createOpticalBokehPass` reads the colour
 * target's sampleable **`DEPTH_COMPONENT24` attachment** directly, so it sees
 * 24 bits of the same analytic value. The difference is one half-float unit —
 * about 2.4e-4 in window depth — and `BokehShader2`'s thin-lens term amplifies
 * it: `blur` is a *difference* of reciprocals, so near the focus plane a
 * 2.4e-4 depth step moves `blur` by up to 0.02, which crosses the module's
 * `if (blur < 0.05)` early-out and changes the pixel by a whole gather instead
 * of a rounding step.
 *
 * This is the same shape as the merged ACES rows of `addon-rest-b-expected.mjs`
 * (each engine predicted by its own transfer curve) and the `OutputShader` sRGB
 * literal: a *source-level* difference between the two engines that is real,
 * documented and below neither engine's control. The honest comparison is to
 * predict **each side from its own depth** — which this file does through
 * {@link bokeh2Expected}'s `precision` argument — and then to assert that the
 * two predictions still differ from the clear colour and from each other. The
 * alternative, an aperture chosen so narrow that one depth unit cannot move
 * `blur`, would make the rows blind to the focus plane they claim to test.
 */
export function depth24At(bx, by) {
  return Math.round(sceneTexel(bx, by).depth * 16777215) / 16777215;
}

// ---------------------------------------------------------------------------
// The harness colour image, as both engines sample it
// ---------------------------------------------------------------------------

/** One harness colour component quantised to the RGBA8 target's eight bits. */
const quantise = (value) => Math.round(value * 255) / 255;

/**
 * The one texel where the engines' rasterised colour differs from the
 * centre-ray oracle: `(11, 8)` on the box's lower-left silhouette. Both
 * engines write the box colour there and agree with each other bit for bit;
 * the oracle's texel-centre ray misses the box by four hundredths of a texel.
 * It is named here so the rows can prove they never sample it rather than
 * hiding the difference inside a tolerance — and so {@link imageTexel} can use
 * the value the engines actually wrote when it builds the mip chain, which
 * covers this texel by construction.
 */
export const BOKEH2_ORACLE_EXCEPTION = Object.freeze({
  bx: 11,
  by: 8,
  rendered: Object.freeze([1, 0, 0, 1]),
});

/**
 * The harness colour image's RGBA value at one texel, as the RGBA8 target
 * stores it — the analytic surface colour everywhere except
 * {@link BOKEH2_ORACLE_EXCEPTION}, where both engines wrote the box and this
 * file uses the measured value. Every row's sampled texels are asserted to be
 * away from that texel, so the substitution only ever matters to the mip
 * chain, which necessarily integrates it.
 */
export function imageTexel(bx, by) {
  if (bx === BOKEH2_ORACLE_EXCEPTION.bx && by === BOKEH2_ORACLE_EXCEPTION.by) {
    return BOKEH2_ORACLE_EXCEPTION.rendered.map(quantise);
  }
  return sceneTexel(bx, by).color.map(quantise);
}

/** Clamp a texel coordinate to the image, the sampler's `clamp-to-edge` addressing. */
const clampIndex = (value, max) => Math.min(max, Math.max(0, value));

/**
 * Bilinear sample of the harness colour image at a continuous texel
 * coordinate, `clamp-to-edge`, exactly what `texture2D(tColor, uv)` performs
 * with `LinearFilter` on a non-repeating texture. `(x, y)` are texel
 * coordinates: `(0.5, 0.5)` is the centre of texel `(0, 0)`.
 */
export function sampleImage(x, y) {
  const fx = x - 0.5;
  const fy = y - 0.5;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;
  const at = (bx, by) =>
    imageTexel(clampIndex(bx, SIZE - 1), clampIndex(by, SIZE - 1));
  const a = at(x0, y0);
  const b = at(x0 + 1, y0);
  const c = at(x0, y0 + 1);
  const d = at(x0 + 1, y0 + 1);
  return [0, 1, 2, 3].map(
    (channel) =>
      a[channel] * (1 - tx) * (1 - ty) +
      b[channel] * tx * (1 - ty) +
      c[channel] * (1 - tx) * ty +
      d[channel] * tx * ty,
  );
}

/** The four texels a bilinear sample at `(x, y)` mixes. */
export function bilinearFootprint(x, y) {
  const fx = x - 0.5;
  const fy = y - 0.5;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  return [
    [x0, y0],
    [x0 + 1, y0],
    [x0, y0 + 1],
    [x0 + 1, y0 + 1],
  ].map(([bx, by]) => [clampIndex(bx, SIZE - 1), clampIndex(by, SIZE - 1)]);
}

// ---------------------------------------------------------------------------
// BokehShader2
// ---------------------------------------------------------------------------

/** The `dithering` uniform every row sets, so the module's `rand()` term is identically zero. */
export const BOKEH2_DITHERING = 0;

/**
 * The texel of the 1×1 noise input the packet pins, from the plan's
 * `#1409e-2` paragraph. `BokehShader2`'s `noise` uniform is a **bool** and the
 * r187 fragment never reads it (the module's dithering comes from `rand()`,
 * scaled by `dithering`, which every row sets to 0). This packet therefore
 * pins the input to a known 1×1 texel and derives the bool from it, rather than
 * claiming a dither path it does not draw.
 */
export const BOKEH2_NOISE_TEXEL = Object.freeze([0.5, 0.5, 0.5, 1]);

/** The RGBA8 bytes of the 1×1 noise input, in the harness oracle's bottom-row-first order. */
export const BOKEH2_NOISE_BYTES = Uint8Array.from(BOKEH2_NOISE_TEXEL, (value) =>
  Math.round(value * 255),
);

/** The `noise` bool the module declares, derived from {@link BOKEH2_NOISE_TEXEL}. */
export const BOKEH2_NOISE_UNIFORM = BOKEH2_NOISE_TEXEL[0] !== 0;

/** The module's `RINGS` and `SAMPLES` defines — left at the values the shader requires, which r187's own examples pass. */
export const BOKEH2_RINGS = 3;
export const BOKEH2_SAMPLES = 4;

/** `focalLength`, millimetres — the module's default. */
export const BOKEH2_FOCAL_LENGTH = 24;

/** `CoC`, the circle-of-confusion size in millimetres — the fragment's own constant. */
export const BOKEH2_COC = 0.03;

/**
 * `BokehShader2`'s `linearize( depth )`:
 * `return -zfar * znear / (depth * (zfar - znear) - zfar);`
 * with the harness camera's `znear`/`zfar`.
 */
export function linearize(depth, znear = NEAR, zfar = FAR) {
  return (-zfar * znear) / (depth * (zfar - znear) - zfar);
}

/**
 * `BokehShader2`'s circle-of-confusion blur factor for a fragment whose
 * linearised depth is `viewDepth`, with `manualdof` off (the module default)
 * and `shaderFocus` off so `fDepth` is the `focalDepth` uniform:
 *
 * `a = (o*f)/(o-f); b = (d*f)/(d-f); c = (d-f)/(d*fstop*CoC);`
 * `blur = clamp(abs(a-b)*c, 0.0, 1.0);`
 */
export function bokeh2Blur(
  viewDepth,
  { focalDepth, fstop, focalLength = BOKEH2_FOCAL_LENGTH, coc = BOKEH2_COC },
) {
  const f = focalLength;
  const d = focalDepth * 1000;
  const o = viewDepth * 1000;
  const a = (o * f) / (o - f);
  const b = (d * f) / (d - f);
  const c = (d - f) / (d * fstop * coc);
  const blur = Math.abs(a - b) * c;
  return Math.min(1, Math.max(0, blur));
}

/** Rec. 709 weights the module's `lumcoeff` constant holds. */
const BOKEH2_LUMA = [0.299, 0.587, 0.114];

/** The module's `threshold`, `gain`, `bias` and `fringe` defaults, which every row leaves alone. */
export const BOKEH2_THRESHOLD = 0.5;
export const BOKEH2_GAIN = 2;
export const BOKEH2_BIAS = 0.5;
export const BOKEH2_FRINGE = 0.7;

/**
 * `BokehShader2`'s `color( coords, blur )`: three chromatic taps
 * (`fringe * blur` **texels** apart, one per channel), a luminance highlight
 * boost, and `col + mix(0, col, thresh * blur)`.
 *
 * `coords` are texel coordinates. The fragment works in uv
 * (`col.r = texture2D(tColor, coords + vec2(0.0,1.0) * texel * fringe * blur).r`
 * with `texel = vec2(1.0/textureWidth, 1.0/textureHeight)`), so one uv unit is
 * {@link SIZE} texels and the tap offset below is already in texels — the
 * `1/textureWidth` and the texel coordinate cancel exactly, and an oracle that
 * divided by `SIZE` twice would move the taps by 1/1024 of the shader's.
 */
export function bokeh2Colour(coords, blur) {
  const fringe = BOKEH2_FRINGE * blur;
  const r = sampleImage(coords[0], coords[1] + fringe)[0];
  const g = sampleImage(
    coords[0] - 0.866 * fringe,
    coords[1] - 0.5 * fringe,
  )[1];
  const b = sampleImage(
    coords[0] + 0.866 * fringe,
    coords[1] - 0.5 * fringe,
  )[2];
  const lum = r * BOKEH2_LUMA[0] + g * BOKEH2_LUMA[1] + b * BOKEH2_LUMA[2];
  const thresh = Math.max((lum - BOKEH2_THRESHOLD) * BOKEH2_GAIN, 0);
  const scale = 1 + thresh * blur;
  return [r * scale, g * scale, b * scale];
}

/**
 * `BokehShader2`'s full fragment value at one texel for one row, ported from
 * `main()` and `gather()` with `manualdof`, `pentagon`, `depthblur`,
 * `showFocus` and `vignetting` off (the module defaults), `shaderFocus` off so
 * `focalDepth` is the focus plane, `dithering` 0 and `maxblur` 1.
 *
 * Returns the RGB the fragment writes; the module sets `gl_FragColor.a = 1.0`.
 *
 * `settings.maxblur` is the module's own `maxblur` uniform (default 1): the
 * fragment multiplies the ring radius by it, `w = (1.0/textureWidth) * blur *
 * maxblur`, after clamping `blur` — so a row whose blur saturates at the clamp
 * still scales its taps with `maxblur`.
 */
export function bokeh2Expected(bx, by, settings) {
  const blur = bokeh2Blur(linearize(bokeh2Depth(bx, by, settings)), settings);
  const centre = [bx + 0.5, by + 0.5];
  if (blur < 0.05) {
    const direct = sampleImage(centre[0], centre[1]);
    return [direct[0], direct[1], direct[2]];
  }
  // `w` is the ring tap radius in **texels**: the fragment's `w` is in uv
  // (`(1.0/textureWidth) * blur * maxblur`), and `coords` there is uv, so the
  // ring step is `ring * blur * maxblur` texels.
  const w = blur * (settings?.maxblur ?? 1);
  let colour = sampleImage(centre[0], centre[1]).slice(0, 3);
  let weight = 1;
  for (let ring = 1; ring <= BOKEH2_RINGS; ring++) {
    const ringSamples = ring * BOKEH2_SAMPLES;
    const step = (2 * Math.PI) / ringSamples;
    for (let j = 0; j < ringSamples; j++) {
      const pw = Math.cos(j * step) * ring;
      const ph = Math.sin(j * step) * ring;
      const biasWeight = 1 + (ring / BOKEH2_RINGS - 1) * BOKEH2_BIAS;
      const tap = bokeh2Colour([centre[0] + pw * w, centre[1] + ph * w], blur);
      colour = colour.map(
        (value, channel) => value + tap[channel] * biasWeight,
      );
      weight += biasWeight;
    }
  }
  return colour.map((value) => value / weight);
}

/** The depth quantisation a Bokeh2 row is predicted with: the side's own depth read. */
function bokeh2Depth(bx, by, settings) {
  return settings?.precision === "24-bit" ? depth24At(bx, by) : depthAt(bx, by);
}

/** Every texel coordinate a {@link bokeh2Expected} row samples, for the exception proof. */
export function bokeh2Footprint(bx, by, settings) {
  const blur = bokeh2Blur(linearize(bokeh2Depth(bx, by, settings)), settings);
  const centre = [bx + 0.5, by + 0.5];
  const points = [centre];
  if (blur >= 0.05) {
    const w = blur * (settings?.maxblur ?? 1);
    const fringe = BOKEH2_FRINGE * blur;
    for (let ring = 1; ring <= BOKEH2_RINGS; ring++) {
      const ringSamples = ring * BOKEH2_SAMPLES;
      const step = (2 * Math.PI) / ringSamples;
      for (let j = 0; j < ringSamples; j++) {
        const x = centre[0] + Math.cos(j * step) * ring * w;
        const y = centre[1] + Math.sin(j * step) * ring * w;
        points.push(
          [x, y],
          [x, y + fringe],
          [x - 0.866 * fringe, y - 0.5 * fringe],
          [x + 0.866 * fringe, y - 0.5 * fringe],
        );
      }
    }
  }
  const texels = new Set();
  for (const [x, y] of points)
    for (const [tx, ty] of bilinearFootprint(x, y)) texels.add(`${tx},${ty}`);
  return [...texels].map((key) => key.split(",").map(Number));
}

// ---------------------------------------------------------------------------
// DOFMipMapShader
// ---------------------------------------------------------------------------

/**
 * The harness colour image's full mip chain, level 0 first, each level the
 * **eight-bit rounded** mean of its four children in the level above.
 *
 * `generateMipmap` on an RGBA8 power-of-two texture averages each 2×2 block and
 * stores the result back as eight-bit unorm, so every level is itself a
 * quantised image — a model that skipped the per-level rounding would drift up
 * to a whole level of error by level 3 and predict a texel the GPU never
 * writes. The check pins this against the pixels both engines actually
 * generate.
 */
export function mipChain() {
  const chain = [];
  let level = [];
  for (let by = 0; by < SIZE; by++) {
    const row = [];
    for (let bx = 0; bx < SIZE; bx++) row.push(imageTexel(bx, by));
    level.push(row);
  }
  chain.push(level);
  while (level.length > 1) {
    const next = [];
    for (let y = 0; y < level.length; y += 2) {
      const row = [];
      for (let x = 0; x < level[y].length; x += 2)
        row.push(
          [0, 1, 2, 3].map((channel) =>
            quantise(
              (level[y][x][channel] +
                level[y][x + 1][channel] +
                level[y + 1][x][channel] +
                level[y + 1][x + 1][channel]) /
                4,
            ),
          ),
        );
      next.push(row);
    }
    chain.push(next);
    level = next;
  }
  return chain;
}

/** The mip chain the page must upload: `rgba8` level 0 down to 1 × 1. */
export const MIP_LEVELS = (() => {
  let levels = 1;
  for (let size = SIZE; size > 1; size >>= 1) levels++;
  return levels;
})();

/** Bilinear sample of one mip level at a continuous texel coordinate, `clamp-to-edge`. */
export function sampleMip(level, x, y) {
  const size = level.length;
  const fx = x - 0.5;
  const fy = y - 0.5;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;
  const at = (bx, by) =>
    level[clampIndex(by, size - 1)][clampIndex(bx, size - 1)];
  const a = at(x0, y0);
  const b = at(x0 + 1, y0);
  const c = at(x0, y0 + 1);
  const d = at(x0 + 1, y0 + 1);
  return [0, 1, 2, 3].map(
    (channel) =>
      a[channel] * (1 - tx) * (1 - ty) +
      b[channel] * tx * (1 - ty) +
      c[channel] * (1 - tx) * ty +
      d[channel] * tx * ty,
  );
}

/**
 * `DOFMipMapShader`'s colour for one texel of the harness:
 *
 * `depth = texture2D( tDepth, vUv );`
 * `col = texture2D( tColor, vUv, 2.0 * maxblur * abs( focus - depth.x ) );`
 *
 * The third argument is a **bias**, so the sample is the trilinear blend
 * between the two mip levels adjacent to `lod = 0 + bias` of a full-screen 1:1
 * pass. Returns RGBA; the module forces alpha to 1.
 */
export function dofExpected(bx, by, { focus, maxblur }) {
  const bias = 2 * maxblur * Math.abs(focus - depthAt(bx, by));
  const chain = mipChain();
  const lod = Math.max(0, Math.min(chain.length - 1, bias));
  const low = Math.min(chain.length - 1, Math.floor(lod));
  const high = Math.min(chain.length - 1, low + 1);
  const t = lod - low;
  const scale = SIZE / chain[low].length;
  const a = sampleMip(chain[low], (bx + 0.5) / scale, (by + 0.5) / scale);
  const b =
    high === low
      ? a
      : sampleMip(
          chain[high],
          (bx + 0.5) / (scale * 2),
          (by + 0.5) / (scale * 2),
        );
  const rgb = [0, 1, 2].map((channel) => a[channel] * (1 - t) + b[channel] * t);
  return [rgb[0], rgb[1], rgb[2], 1];
}

/** The mip level a {@link dofExpected} row samples from, for the non-constancy assertion. */
export function dofLod(bx, by, { focus, maxblur }) {
  return 2 * maxblur * Math.abs(focus - depthAt(bx, by));
}

// ---------------------------------------------------------------------------
// The row schedule
// ---------------------------------------------------------------------------

/**
 * The texels every row samples: three inside the sphere at different depths
 * and one box-front texel. All four are `certain` in the harness oracle sense
 * (every corner ray of the texel hits the same surface), and each row's full
 * gather footprint — every bilinear texel of every ring tap and every chromatic
 * fringe tap — stays inside texels the harness already matched, which the check
 * proves with {@link bokeh2Footprint} rather than assuming.
 */
export const TEXELS = Object.freeze([
  Object.freeze({ name: "background", bx: 3, by: 3 }),
  Object.freeze({ name: "box-front", bx: 16, by: 12 }),
  Object.freeze({ name: "sphere-upper", bx: 22, by: 13 }),
  Object.freeze({ name: "sphere-centre", bx: 23, by: 14 }),
]);

/**
 * The `BokehShader2` rows: `focalDepth` at two values, then `fstop` at two
 * values, then the challenger's `maxblur` pair at a focus plane that
 * saturates the blur clamp (see the pair's own comment). `maxblur` stays at
 * the module default (1) on the flat rows and the dithering input at
 * the 1×1 texel above — `dithering` is 0 on every row, so the `rand()` term is
 * identically zero and the dither path is **not** claimed. `RINGS` (3) and
 * `SAMPLES` (4) are the values r187's own examples pass; the module declares no
 * default for either, so they are stated here and in the table rather than left
 * implied.
 *
 * `focalDepth` 3.6 focuses just behind the sphere's front surface, and
 * `fstop` 2/8 spans a wide and a narrow aperture at that focus. The two
 * settings per uniform are far enough apart to move every sampled channel by
 * hundreds of half-float units, and small enough that each gather footprint
 * stays on matched texels.
 */
export const BOKEH2_ROWS = Object.freeze([
  Object.freeze({
    id: "bokeh2-focal-near",
    module: "BokehShader2",
    uniform: "focalDepth",
    values: Object.freeze([4, 6]),
    settings: Object.freeze({ focalDepth: 4, fstop: 8 }),
  }),
  Object.freeze({
    id: "bokeh2-focal-far",
    module: "BokehShader2",
    uniform: "focalDepth",
    values: Object.freeze([4, 6]),
    settings: Object.freeze({ focalDepth: 6, fstop: 8 }),
  }),
  Object.freeze({
    id: "bokeh2-fstop-wide",
    module: "BokehShader2",
    uniform: "fstop",
    values: Object.freeze([8, 16]),
    settings: Object.freeze({ focalDepth: 5, fstop: 8 }),
  }),
  Object.freeze({
    id: "bokeh2-fstop-narrow",
    module: "BokehShader2",
    uniform: "fstop",
    values: Object.freeze([8, 16]),
    settings: Object.freeze({ focalDepth: 5, fstop: 16 }),
  }),
  /**
   * The challenger rows (added by the #1409e-2 adversarial pass): at
   * `focalDepth` 1 the thin-lens blur saturates at the `clamp(…, 0.0, 1.0)`
   * at **every** harness texel — 1.75 to 2.28 before the clamp at `fstop` 8 —
   * on both engines' depth reads, so the one measured engine divergence (the
   * 24-bit against the half-float depth) is clamped away and these rows are
   * held to the standard exact bound. What they buy is the gather's internal
   * structure, which the flat rows above cannot see: with `maxblur` 1 the
   * ring taps reach a radius of `3 * blur * maxblur` = 3 texels plus the
   * `0.7 * blur` fringe offsets, and at these four texels the disc crosses
   * the sphere's and the box's silhouettes — the taps no longer all read one
   * colour, so the ring-bias weight, the chromatic fringe offsets, `RINGS`,
   * `SAMPLES` and the `maxblur` scaling itself all move the mean (mutated:
   * bias 0.5 → 0.3 moves a pixel 1.1e-2, fringe 0.7 → 0.4 1.2e-1, `RINGS` 3 →
   * 2 2.0e-1, `SAMPLES` 4 → 6 2.6e-2, against a tolerance near 2e-3 — every
   * one of those passes unnoticed on the flat rows). The check gates the
   * harness colour at every footprint texel on both engines, so the crossing
   * is measured, not assumed.
   */
  Object.freeze({
    id: "bokeh2-maxblur-one",
    module: "BokehShader2",
    uniform: "maxblur",
    values: Object.freeze([0.5, 1]),
    settings: Object.freeze({ focalDepth: 1, fstop: 8, maxblur: 1 }),
  }),
  Object.freeze({
    id: "bokeh2-maxblur-half",
    module: "BokehShader2",
    uniform: "maxblur",
    values: Object.freeze([0.5, 1]),
    settings: Object.freeze({ focalDepth: 1, fstop: 8, maxblur: 0.5 }),
  }),
]);

/**
 * The two challenger rows whose gather crosses a silhouette. Their four
 * scheduled texels mix colours, so the check's per-surface floor does not
 * apply to them; the check instead asserts the mixing itself.
 */
export const BOKEH2_STRADDLE_IDS = Object.freeze([
  "bokeh2-maxblur-one",
  "bokeh2-maxblur-half",
]);

/**
 * The `DOFMipMapShader` rows: `focus` at two values, then `maxblur` at two
 * values. `focus = 0` is below every harness depth, so the bias is the depth
 * itself — level 1 to 2 at `maxblur` 1 — which is the range where the chain's
 * silhouette averaging changes the sample instead of leaving it on level 0.
 * The sampled texels sit far from the box silhouette so every level they read
 * is a block of texels the harness already matched.
 */
export const DOF_ROWS = Object.freeze([
  Object.freeze({
    id: "dof-focus-near",
    module: "DOFMipMapShader",
    uniform: "focus",
    values: Object.freeze([0, 0.9]),
    settings: Object.freeze({ focus: 0, maxblur: 1 }),
  }),
  Object.freeze({
    id: "dof-focus-far",
    module: "DOFMipMapShader",
    uniform: "focus",
    values: Object.freeze([0, 0.9]),
    settings: Object.freeze({ focus: 0.9, maxblur: 1 }),
  }),
  Object.freeze({
    id: "dof-maxblur-half",
    module: "DOFMipMapShader",
    uniform: "maxblur",
    values: Object.freeze([0.5, 1]),
    settings: Object.freeze({ focus: 0, maxblur: 0.5 }),
  }),
  Object.freeze({
    id: "dof-maxblur-one",
    module: "DOFMipMapShader",
    uniform: "maxblur",
    values: Object.freeze([0.5, 1]),
    settings: Object.freeze({ focus: 0, maxblur: 1 }),
  }),
]);

// ---------------------------------------------------------------------------
// Tolerances
// ---------------------------------------------------------------------------

/**
 * The half-float write unit at `value` plus its own magnitude — the same rule
 * the merged film family uses for an exact row, and the unit an `rgba16float`
 * destination quantises to.
 */
export function tolerance(value) {
  return halfFloatUnit(value) * (1 + Math.abs(value));
}

/**
 * The `DOFMipMapShader` rows' extra term: the error between the chain a backend
 * really builds and the exact 2×2 mean this file models.
 *
 * ## What the term covers, measured rather than assumed
 *
 * `generateMipmap` on an RGBA8 texture is a 2×2 box average *of eight-bit
 * texels*, rounded back to eight bits per level — this file models exactly
 * that, and at level 0 the model is bit-identical to both engines' colour (the
 * harness proves it). What remains is a driver's freedom to weight the four
 * taps of a reduction slightly differently from a flat quarter each; at a block
 * that straddles the box or sphere silhouette — the only place the harness
 * colour is not flat — that shifts a level texel by a little.
 *
 * ## The size, measured on this backend
 *
 * Across every `DOFMipMapShader` row and channel, the worst excess over the
 * half-float write unit is **1.26e-4** (`dof-focus-near` at `sphere-centre`,
 * red). The term is `2^-12` = 2.44e-4: above that measurement with better than
 * a factor of two of headroom for a different driver, and below two half-float
 * write units at mid grey, so a row cannot pass by ignoring a whole level. It
 * is a measurement of the filter's own latitude, not a widened window: the CPU
 * value still predicts each engine's trilinear sample to within this term, and
 * the row's *movement* between `maxblur` values is asserted separately in whole
 * units of the signal (0.30, more than a thousand times this term).
 */
export const MIP_FILTER_LEVEL_DEVIATION = 2 ** -12;

/**
 * A `DOFMipMapShader` row's per-channel tolerance: the half-float write unit of
 * the value plus the filter's own measured latitude at the level the sample
 * leans furthest towards.
 */
export function dofTolerance(value) {
  return tolerance(value) + MIP_FILTER_LEVEL_DEVIATION;
}

/** The RGBA8 write unit, for a row read back out of an eight-bit target. */
export const COLOR_UNIT = 1 / 255;

/** The clear colour every destination is cleared to before a row draws. */
export const ROW_CLEAR = CLEAR;
