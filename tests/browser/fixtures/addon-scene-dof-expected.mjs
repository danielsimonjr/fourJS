/**
 * Independent expected values for the #1409e-1 depth-of-field add-on packet:
 * r187 `BokehShader` and `DepthLimitedBlurShader` drawn over the shared
 * #1409e scene-input harness.
 *
 * This file imports no renderer and no fourJS package. Every number is plain
 * arithmetic over the harness scene the #1409e-0 oracle already publishes —
 * the unit box at the origin and the radius-0.4 sphere at `(0.8, 0.4, 0.2)`
 * under the shared perspective camera — so the DOF rows have a third opinion
 * that is neither engine.
 *
 * ## What the shaders read
 *
 * Both modules consume the harness's `tColor` (the RGBA8 scene colour) and
 * `tDepth` (window depth in the red channel of a half-float target — *not*
 * RGBA-packed depth). The comparison feeds both engines the *same* harness
 * textures — the fourJS renders whose gate texels the #1409e-0 check proved
 * equal to r187's renders and to this oracle — so the only difference under
 * test is the shader itself.
 *
 * ## The depth the oracle defocuses from
 *
 * A GPU cannot defocus from an analytic depth: both engines store the
 * harness depth as a **half-float** value, and the defocus radius
 * `dofblur = clamp((focus + viewZ) * aperture, -maxblur, maxblur)`
 * amplifies a depth difference by roughly 137 view-space units per depth
 * unit at these depths — one half-float step is already half a texel of tap
 * movement. The oracle therefore defocuses from `halfRound(depth)`, the
 * round-to-nearest-even half-float value both engines store. The package
 * test asserts every harness texel's analytic depth sits at least `1e-6`
 * from a half-float midpoint, so `halfRound(analytic)` *is* the value both
 * engines hold and the tap positions are bit-identical across the engines
 * rather than merely close.
 *
 * ## The two oracles
 *
 * - `bokehExpected` replays r187 `BokehShader.js`: 41 bilinear taps of the
 *   scene colour at the ring offsets the shader lists (16 at `dofblur`, 8
 *   each at `0.9`, `0.7` and `0.4` of it), summed and divided by 41, with
 *   alpha forced to 1. The taps sample the *analytic per-texel colour field*
 *   (`sceneTexel` through each texel centre) with the texel-centre bilinear
 *   rule both renderers use; the package test asserts every tap's support
 *   stays inside the target so no engine-specific edge clamp is exercised.
 * - `depthLimitedBlurExpected` replays r187 `DepthLimitedBlurShader.js`:
 *   gaussian weights, texel-aligned taps (the offsets are whole texels, so
 *   every tap lands exactly on a texel centre and no blending is involved),
 *   the per-side latching break `abs(viewZ − centerViewZ) > depthCutoff`,
 *   and the far-plane discard. The break margins against the chosen cutoffs
 *   are asserted by the package test.
 */

import {
  CLEAR,
  FAR,
  GATES,
  NEAR,
  OCCLUSION_GATES,
  SIZE,
  sceneTexel,
} from "./addon-scene-inputs-expected.mjs";

// ---------------------------------------------------------------------------
// r187 arithmetic, transcribed
// ---------------------------------------------------------------------------

/**
 * r187 `ShaderChunk/packing.glsl.js` `perspectiveDepthToViewZ`, as CPU
 * arithmetic: `return ( near * far ) / ( ( far - near ) * depth - far );`.
 * Negative inside the frustum, exactly as the shader's `getViewZ` uses it.
 */
export function perspectiveDepthToViewZ(depth, near, far) {
  return (near * far) / ((far - near) * depth - far);
}

/**
 * r187 `DepthLimitedBlurShader.js` `gaussian`, as CPU arithmetic:
 * `Math.exp( - ( x * x ) / ( 2.0 * ( stdDev * stdDev ) ) ) /
 * ( Math.sqrt( 2.0 * Math.PI ) * stdDev )`.
 */
export function gaussian(x, stdDev) {
  return (
    Math.exp(-(x * x) / (2.0 * (stdDev * stdDev))) /
    (Math.sqrt(2.0 * Math.PI) * stdDev)
  );
}

/**
 * `BlurShaderUtils.createSampleWeights(kernelRadius, stdDev)` — the gaussian
 * weight list `sampleWeights[i] = gaussian(i, stdDev)` for `i` in
 * `[0, kernelRadius]`.
 */
export function sampleWeights(kernelRadius, stdDev) {
  return Array.from({ length: kernelRadius + 1 }, (_, i) =>
    gaussian(i, stdDev),
  );
}

const floatBits = (value) => {
  const view = new Float32Array(1);
  view[0] = value;
  return new Uint32Array(view.buffer)[0];
};

/**
 * Rounds a float to the nearest half-float value, ties to even — the value a
 * half-float render target or `DataUtils.toHalfFloat` stores. The package
 * test pins this against the engines' own stored harness depth.
 */
export function halfRound(value) {
  const bits = floatBits(value);
  const sign = bits >>> 31;
  const exponent = ((bits >>> 23) & 0xff) - 127;
  const mantissa = bits & 0x7fffff;
  if (exponent > 15) return value;
  if (exponent < -14) {
    // Subnormal half: multiples of 2^-24, rounded ties-to-even.
    const scaled = Math.abs(value) / 2 ** -24;
    const floor = Math.floor(scaled);
    const fraction = scaled - floor;
    const units =
      fraction > 0.5 || (fraction === 0.5 && floor % 2 === 1)
        ? floor + 1
        : floor;
    return sign ? -units * 2 ** -24 : units * 2 ** -24;
  }
  let mantissa10 = Math.floor(mantissa / 8192);
  const remainder = mantissa & 0x1fff;
  if (remainder > 0x1000 || (remainder === 0x1000 && mantissa10 % 2 === 1))
    mantissa10 += 1;
  let exponentAdjusted = exponent;
  if (mantissa10 >= 0x800) {
    mantissa10 = 0;
    exponentAdjusted += 1;
  }
  const magnitude = (1 + mantissa10 / 1024) * 2 ** exponentAdjusted;
  return sign ? -magnitude : magnitude;
}

// ---------------------------------------------------------------------------
// The analytic colour field
// ---------------------------------------------------------------------------

let colourField;
/**
 * The harness colour texture as the oracle sees it: the quantized RGBA8
 * colour of whichever surface covers each texel centre — the same value both
 * engines rasterize there (pixel-centre coverage), which the #1409e-0 gates
 * proved at the interior texels and the package test's silhouette-margin
 * assertion extends to every texel the taps touch.
 */
function colourTexture() {
  if (colourField) return colourField;
  colourField = [];
  for (let by = 0; by < SIZE; by++) {
    const row = [];
    for (let bx = 0; bx < SIZE; bx++)
      row.push(
        sceneTexel(bx, by).color.map((value) => Math.round(value * 255) / 255),
      );
    colourField.push(row);
  }
  return colourField;
}

/**
 * Bilinear sample of the colour field at a UV point, the texel-centre rule
 * both renderers' linear filters use (`t = uv * size - 0.5`, weights on the
 * floor/ceil texel pair).
 */
function bilinear(field, u, v) {
  const x = u * SIZE - 0.5;
  const y = v * SIZE - 0.5;
  const i0 = Math.floor(x);
  const j0 = Math.floor(y);
  const fx = x - i0;
  const fy = y - j0;
  const at = (i, j) =>
    field[Math.min(SIZE - 1, Math.max(0, j))][
      Math.min(SIZE - 1, Math.max(0, i))
    ];
  const out = [0, 0, 0, 0];
  for (const [i, j, weight] of [
    [i0, j0, (1 - fx) * (1 - fy)],
    [i0 + 1, j0, fx * (1 - fy)],
    [i0, j0 + 1, (1 - fx) * fy],
    [i0 + 1, j0 + 1, fx * fy],
  ])
    for (let c = 0; c < 4; c++) out[c] += weight * at(i, j)[c];
  return out;
}

/**
 * r187 `BokehShader.js`'s 41 tap offsets as `[scale, x, y]` triples — the
 * centre plus the shader's own ring constants: 16 taps at `dofblur`, 8 each
 * at `0.9`, `0.7` and `0.4` of it. The x/y constants are the shader's
 * literals, read off the source.
 */
export const BOKEH_TAPS = [
  [1, 0, 0],
  [1, 0, 0.4],
  [1, 0.15, 0.37],
  [1, 0.29, 0.29],
  [1, -0.37, 0.15],
  [1, 0.4, 0],
  [1, 0.37, -0.15],
  [1, 0.29, -0.29],
  [1, -0.15, -0.37],
  [1, 0, -0.4],
  [1, -0.15, 0.37],
  [1, -0.29, 0.29],
  [1, 0.37, 0.15],
  [1, -0.4, 0],
  [1, -0.37, -0.15],
  [1, -0.29, -0.29],
  [1, 0.15, -0.37],
  [0.9, 0.15, 0.37],
  [0.9, -0.37, 0.15],
  [0.9, 0.37, -0.15],
  [0.9, -0.15, -0.37],
  [0.9, -0.15, 0.37],
  [0.9, 0.37, 0.15],
  [0.9, -0.37, -0.15],
  [0.9, 0.15, -0.37],
  [0.7, 0.29, 0.29],
  [0.7, 0.4, 0],
  [0.7, 0.29, -0.29],
  [0.7, 0, -0.4],
  [0.7, -0.29, 0.29],
  [0.7, -0.4, 0],
  [0.7, -0.29, -0.29],
  [0.7, 0, 0.4],
  [0.4, 0.29, 0.29],
  [0.4, 0.4, 0],
  [0.4, 0.29, -0.29],
  [0.4, 0, -0.4],
  [0.4, -0.29, 0.29],
  [0.4, -0.4, 0],
  [0.4, -0.29, -0.29],
  [0.4, 0, 0.4],
];

/**
 * The defocus radius r187 `BokehShader.js` computes at one texel:
 * `clamp((focus + viewZ) * aperture, -maxblur, maxblur)` from the
 * half-rounded stored depth, with `viewZ` from the transcribed
 * `perspectiveDepthToViewZ`.
 */
export function bokehDefocus(bx, by, settings) {
  const depth = halfRound(sceneTexel(bx, by).depth);
  const viewZ = perspectiveDepthToViewZ(
    depth,
    settings.nearClip,
    settings.farClip,
  );
  const factor = settings.focus + viewZ;
  return Math.min(
    settings.maxblur,
    Math.max(-settings.maxblur, factor * settings.aperture),
  );
}

/**
 * The CPU `BokehShader` pixel at one texel: the 41-tap average of bilinear
 * samples of the analytic colour field. Alpha is the shader's own forced 1.
 */
export function bokehExpected(bx, by, settings) {
  const dofblur = bokehDefocus(bx, by, settings);
  const u = (bx + 0.5) / SIZE;
  const v = (by + 0.5) / SIZE;
  const field = colourTexture();
  const sum = [0, 0, 0, 0];
  for (const [scale, ox, oy] of BOKEH_TAPS) {
    const sample = bilinear(
      field,
      u + ox * scale * dofblur,
      v + oy * settings.aspect * scale * dofblur,
    );
    for (let c = 0; c < 4; c++) sum[c] += sample[c];
  }
  return [sum[0] / 41, sum[1] / 41, sum[2] / 41, 1];
}

/**
 * The CPU `DepthLimitedBlurShader` pixel at one texel: the gaussian-weighted
 * average of the texel-aligned taps whose view-space depth stays within
 * `depthCutoff` of the centre's, each side latching its own break, over the
 * half-rounded stored depths. The far-plane discard leaves the destination's
 * clear colour.
 */
export function depthLimitedBlurExpected(bx, by, settings) {
  const depth = halfRound(sceneTexel(bx, by).depth);
  if (depth >= 1 - 1e-6) return [...CLEAR];
  const centreViewZ = -perspectiveDepthToViewZ(
    depth,
    settings.cameraNear,
    settings.cameraFar,
  );
  const u = (bx + 0.5) / SIZE;
  const v = (by + 0.5) / SIZE;
  const field = colourTexture();
  const centre = bilinear(field, u, v);
  const sum = centre.map((value) => value * settings.weights[0]);
  let weight = settings.weights[0];
  let rightBroken = false;
  let leftBroken = false;
  for (let i = 1; i <= settings.kernelRadius; i++) {
    const sampleWeight = settings.weights[i];
    const offset = settings.offsets[i - 1];
    for (const sign of [1, -1]) {
      const sampleU = u + sign * (offset[0] / SIZE);
      const sampleV = v + sign * (offset[1] / SIZE);
      const texelX = Math.round(sampleU * SIZE - 0.5);
      const texelY = Math.round(sampleV * SIZE - 0.5);
      const tapDepth = halfRound(sceneTexel(texelX, texelY).depth);
      const viewZ = -perspectiveDepthToViewZ(
        tapDepth,
        settings.cameraNear,
        settings.cameraFar,
      );
      const broken = Math.abs(viewZ - centreViewZ) > settings.cutoff;
      if (sign > 0) {
        if (broken) rightBroken = true;
      } else if (broken) leftBroken = true;
      if (!(sign > 0 ? rightBroken : leftBroken)) {
        const sample = bilinear(field, sampleU, sampleV);
        for (let c = 0; c < 4; c++) sum[c] += sample[c] * sampleWeight;
        weight += sampleWeight;
      }
    }
  }
  return sum.map((value) => value / weight);
}

// ---------------------------------------------------------------------------
// The row schedule
// ---------------------------------------------------------------------------

/** The gates every DOF row samples: the four interior object gates. */
export const DOF_TEXELS = [...GATES, ...OCCLUSION_GATES].filter(
  (gate) => gate.name !== "background",
);

/** The background gate, sampled only for the depth-limited discard row. */
export const DOF_BACKGROUND_TEXEL = GATES[0];

/**
 * Every `BokehShader` row this packet draws, two values per varied uniform.
 * `aspect` stays at the harness's 1 and `nearClip`/`farClip` stay at the
 * harness camera's 0.1/20 — the harness fixes them, and the package test
 * pins that. `KERNEL_RADIUS` does not exist in this module.
 *
 * The values are chosen inside the *clean defocus windows* the package test
 * re-derives: a defocus radius whose 41 taps all sample texels sitting at
 * least 0.05 texels from a silhouette. The harness's rasterized colour field
 * is the analytic centre-ray field except at silhouette ties — measured once
 * at the box's top corner texels, where both engines cover a texel the
 * analytic ray misses by 0.005 texels — so taps that stay clear of every
 * silhouette see exactly the field the oracle models. The box-interior gates
 * stay clean up to |dofblur| ≈ 0.32, the occlusion gate to ≈ 0.34, and the
 * small sphere only shows variation past its edge, which its clean windows
 * reach at |dofblur| ≈ 0.38-0.42 — the focus pair below uses the sphere's
 * far window and the other pairs vary inside the box gates' windows.
 */
export const BOKEH_ROWS = [
  {
    id: "bokeh-focus-near",
    module: "BokehShader",
    uniform: "focus",
    values: [3.2, 3.9],
    settings: { focus: 3.2, aperture: 0.4, maxblur: 0.5, aspect: 1 },
  },
  {
    id: "bokeh-focus-far",
    module: "BokehShader",
    uniform: "focus",
    values: [3.2, 3.9],
    settings: { focus: 3.9, aperture: 0.4, maxblur: 0.5, aspect: 1 },
  },
  {
    id: "bokeh-aperture-small",
    module: "BokehShader",
    uniform: "aperture",
    values: [0.2, 0.45],
    settings: { focus: 3.2, aperture: 0.2, maxblur: 0.5, aspect: 1 },
  },
  {
    id: "bokeh-aperture-large",
    module: "BokehShader",
    uniform: "aperture",
    values: [0.2, 0.45],
    settings: { focus: 3.2, aperture: 0.45, maxblur: 0.5, aspect: 1 },
  },
  {
    id: "bokeh-maxblur-small",
    module: "BokehShader",
    uniform: "maxblur",
    values: [0.1, 0.2],
    settings: { focus: 3.2, aperture: 0.5, maxblur: 0.1, aspect: 1 },
  },
  {
    id: "bokeh-maxblur-large",
    module: "BokehShader",
    uniform: "maxblur",
    values: [0.1, 0.2],
    settings: { focus: 3.2, aperture: 0.5, maxblur: 0.2, aspect: 1 },
  },
];

/**
 * The two gaussian weight sets (`sampleWeights` at standard deviations 1 and
 * 2, `KERNEL_RADIUS` at the shader's own default 4) and the two depth
 * cutoffs. Half-float storage quantizes the harness depths to steps of about
 * 0.067 view-space units here, so the measurable tap deltas at the gate
 * texels are `{0, 0.0616, 0.0638, 0.1255, 0.1397, 0.2602}` (plus the
 * background's 16.47): the cutoffs sit between them with margins above 0.03
 * view-space units — far above the engines' float32 noise, so a break
 * decision is deterministic, not a tolerance artefact. The package test
 * re-derives the delta set and asserts both margins.
 */
export const DLB_STD_DEVS = [1, 2];
export const DLB_CUTOFFS = [0.095, 0.5];
export const DLB_KERNEL_RADIUS = 4;
/** Horizontal texel offsets `(i, 0)` for `i` in `[1, kernelRadius]`. */
export const DLB_OFFSETS = Array.from({ length: DLB_KERNEL_RADIUS }, (_, i) => [
  i + 1,
  0,
]);

/**
 * Every `DepthLimitedBlurShader` row this packet draws. The weights pair
 * shares the loose cutoff and the cutoff pair shares the wide gaussian, so
 * each pair differs in exactly the uniform it names.
 */
export const DLB_ROWS = [
  {
    id: "dlb-weights-narrow",
    module: "DepthLimitedBlurShader",
    uniform: "sampleWeights",
    values: DLB_STD_DEVS,
    settings: {
      stdDev: 1,
      cutoff: DLB_CUTOFFS[1],
      kernelRadius: DLB_KERNEL_RADIUS,
      weights: sampleWeights(DLB_KERNEL_RADIUS, 1),
      offsets: DLB_OFFSETS,
    },
  },
  {
    id: "dlb-weights-wide",
    module: "DepthLimitedBlurShader",
    uniform: "sampleWeights",
    values: DLB_STD_DEVS,
    settings: {
      stdDev: 2,
      cutoff: DLB_CUTOFFS[1],
      kernelRadius: DLB_KERNEL_RADIUS,
      weights: sampleWeights(DLB_KERNEL_RADIUS, 2),
      offsets: DLB_OFFSETS,
    },
  },
  {
    id: "dlb-cutoff-tight",
    module: "DepthLimitedBlurShader",
    uniform: "depthCutoff",
    values: DLB_CUTOFFS,
    settings: {
      stdDev: 2,
      cutoff: DLB_CUTOFFS[0],
      kernelRadius: DLB_KERNEL_RADIUS,
      weights: sampleWeights(DLB_KERNEL_RADIUS, 2),
      offsets: DLB_OFFSETS,
    },
  },
  {
    id: "dlb-cutoff-loose",
    module: "DepthLimitedBlurShader",
    uniform: "depthCutoff",
    values: DLB_CUTOFFS,
    settings: {
      stdDev: 2,
      cutoff: DLB_CUTOFFS[1],
      kernelRadius: DLB_KERNEL_RADIUS,
      weights: sampleWeights(DLB_KERNEL_RADIUS, 2),
      offsets: DLB_OFFSETS,
    },
  },
];

/** Every row this packet draws, in page order. */
export const DOF_ROWS = [...BOKEH_ROWS, ...DLB_ROWS];

// ---------------------------------------------------------------------------
// Silhouette margins
// ---------------------------------------------------------------------------

let marginField;
/**
 * The distance from a texel centre to the nearest colour-field boundary, in
 * texel units, scanned along the eight axis and diagonal directions in
 * 0.002-texel steps (capped at 1). Texels with a tiny margin are silhouette
 * ties: both engines rasterize them by their own tie-break — measured once,
 * at the box's top corner texels, covering a texel the analytic centre ray
 * misses by 0.005 texels — so the oracle's taps must not sample one. The
 * package test asserts every tap support clears 0.05 texels.
 */
export function boundaryMargin(bx, by) {
  if (!marginField) {
    marginField = [];
    for (let j = 0; j < SIZE; j++) {
      const row = [];
      for (let i = 0; i < SIZE; i++) {
        const kind = sceneTexel(i, j).kind;
        let distance = 1;
        for (const [sx, sy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
          [1, 1],
          [1, -1],
          [-1, 1],
          [-1, -1],
        ])
          for (let t = 0.002; t <= 1; t += 0.002)
            if (sceneTexel(i + sx * t, j + sy * t).kind !== kind) {
              distance = Math.min(distance, t);
              break;
            }
        row.push(distance);
      }
      marginField.push(row);
    }
  }
  return marginField[by][bx];
}

/**
 * The smallest silhouette margin across every `BokehShader` tap support the
 * row's settings produce at the sampled gates — the declared bound the
 * package test holds above 0.05 texels. `settings` carries `nearClip` and
 * `farClip` alongside the shader's own uniforms.
 */
export function bokehTapMargin(settings) {
  let worst = Infinity;
  for (const gate of DOF_TEXELS) {
    const dofblur = bokehDefocus(gate.bx, gate.by, settings);
    for (const [scale, ox, oy] of BOKEH_TAPS) {
      if (ox === 0 && oy === 0) continue;
      const tx = ((gate.bx + 0.5) / SIZE + ox * scale * dofblur) * SIZE - 0.5;
      const ty =
        ((gate.by + 0.5) / SIZE + oy * settings.aspect * scale * dofblur) *
          SIZE -
        0.5;
      for (const i of new Set([Math.floor(tx), Math.ceil(tx)]))
        for (const j of new Set([Math.floor(ty), Math.ceil(ty)]))
          worst = Math.min(
            worst,
            boundaryMargin(
              Math.min(SIZE - 1, Math.max(0, i)),
              Math.min(SIZE - 1, Math.max(0, j)),
            ),
          );
    }
  }
  return worst;
}

/**
 * The smallest silhouette margin across every `DepthLimitedBlurShader` tap
 * texel the row's settings sample at the gates — the same declared bound.
 */
export function depthLimitedBlurTapMargin(settings) {
  let worst = Infinity;
  for (const gate of DOF_TEXELS)
    for (const offset of settings.offsets)
      for (const sign of [1, -1])
        worst = Math.min(
          worst,
          boundaryMargin(
            gate.bx + sign * offset[0],
            gate.by + sign * offset[1],
          ),
        );
  return worst;
}

/**
 * The row's CPU oracle. Dispatches on the module; the settings carry
 * whichever spelling each module's own uniforms use.
 */
export function dofExpected(bx, by, row) {
  const s = row.settings;
  if (row.module === "BokehShader")
    return bokehExpected(bx, by, {
      focus: s.focus,
      aperture: s.aperture,
      maxblur: s.maxblur,
      aspect: s.aspect,
      nearClip: NEAR,
      farClip: FAR,
    });
  return depthLimitedBlurExpected(bx, by, {
    kernelRadius: s.kernelRadius,
    weights: s.weights,
    offsets: s.offsets,
    cutoff: s.cutoff,
    cameraNear: NEAR,
    cameraFar: FAR,
  });
}
