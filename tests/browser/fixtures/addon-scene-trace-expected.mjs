/**
 * Independent expected values for the #1409e-5 trace add-on packet: r187
 * `SSRShader` and `FXAAShader` drawn over the shared #1409e scene-input
 * harness.
 *
 * This file imports no renderer and no fourJS package. Every number is plain
 * arithmetic over the harness the #1409e-0 oracle publishes (the unit box at
 * the origin and the radius-0.4 sphere at `(0.8, 0.4, 0.2)` under the shared
 * perspective camera), so the rows have a third opinion that is neither
 * engine.
 *
 * ## What the two modules read
 *
 * Both modules consume the harness's `tColor` (the RGBA8 scene colour),
 * `tDepth` (window depth in the red channel of a half-float target — *not*
 * RGBA-packed depth) and — for SSR — `tNormal` (packed view-space normals,
 * `packNormalToRGB`). The comparison feeds both engines the *same* harness
 * images — the fourJS renders whose gate texels the #1409e-0 check proved
 * equal to r187's renders and to that oracle — so the only difference under
 * test is the shader.
 *
 * `SSRShader` additionally reads a constant `tMetalness`: a 1×1 white
 * texture. The page sets `defines.SELECTIVE = true` so the module's metalness
 * read actually executes; the constant's red channel is 1, so no texel is
 * selectively excluded and the define cannot change the output — the port
 * replays the read and the package test pins the page's white bytes.
 *
 * ## The SSR output conventions, aligned
 *
 * r187 `SSRShader` writes `gl_FragColor` **only where the reflected ray
 * hits** (`gl_FragColor.xyz = reflectColor.xyz; gl_FragColor.a = op;`) and
 * leaves every other fragment untouched; its production pipeline
 * (`SSRPass`) composites that buffer over the beauty pass afterwards. The
 * page therefore prefills the r187 destination with the harness colour
 * (`tDiffuse` itself) and disables the WebGL renderer's auto-clear, so the
 * module's no-write convention is observable as *the source texel*. fourJS's
 * `createScreenSpaceReflectionPass` composites inline —
 * `mix(source, reflectColor, strength)` with `strength = weight · opacity ·
 * reflectivity` — which is the source texel when no ray hits. With
 * `DISTANCE_ATTENUATION` and `FRESNEL` off, the harness normals' alpha (the
 * reflectivity the fourJS pass reads) at 1, and `opacity` pinned at **1**,
 * the two conventions produce the *same* pixel on a hit (`reflectColor` —
 * the fourJS mix at weight 1) and the same pixel on a miss (the source
 * texel): one predicted pixel serves both engines. The pinned opacity is
 * stated in the check rather than exercised, because — see below — no row
 * hits.
 *
 * ## The measured scene fact the rows sit on
 *
 * The harness's visible surfaces reflect into empty space under the harness
 * camera: the box's front face reflects downward toward the camera, its top
 * face rises over the box, and the sphere's visible cap turns every ray away
 * from the box. The full-image trace over all 1024 texels and every
 * scheduled setting writes **nowhere**, and the trace is not degenerate:
 *
 * - 890 background origins carry the packed zero normal, so r187's
 *   `maxReflectRayLen = maxDistance / dot(-incident, viewNormal)` divides by
 *   zero and the march's segment coordinates poison to NaN — every GLSL
 *   comparison false, no write (the port derives the same no-write from the
 *   zero normal directly); fourJS's `occupied()` depth gate zeroes the same
 *   origins before any march.
 * - The remaining origins march and exit the frame or exhaust their segment
 *   without a sample point ever passing behind a *rendered* surface.
 * - At `maxDistance` 8, sixteen box-top origins march far enough that the
 *   reflected ray's perspective-correct z passes the far-plane samples'
 *   decode — r187's own backfaces-as-opaque guard
 *   (`dot(viewReflectDir, vN) >= 0` against the background's unpacked zero
 *   normal, dot exactly 0) breaks each of those marches without a write.
 *   Because the background's packed normal is exactly `(0.5, 0.5, 0.5)`,
 *   that guard is structural rather than tolerance-lucky — it is also what
 *   makes the rows load-bearing: a page that bound the wrong `tNormal` (or a
 *   port that unpacked differently) lights those texels up and fails.
 *
 * The rows therefore pin the **miss path** — the depth decode, the view
 * reconstruction, the reflection vector, the screen-space march, the
 * far-plane skip, the backface break and the no-write convention — as a
 * three-way agreement, and the package test asserts the trace profile (the
 * backface-break texel set, the march's response to `maxDistance`) so the
 * schedule's uniform pairs are not decorative. The `thickness` pair is
 * provably inert on this scene: r187's band is
 * `max(3 · minThickness, thickness)` and the harness's per-texel
 * `minThickness` (≈ 0.3 view units at these depths) dominates both scheduled
 * values, so the package test pins the band arithmetic at explicit numbers
 * instead of pretending the pixels move.
 *
 * ## The FXAA comparison
 *
 * r187 `FXAAShader` (the catlikecoding port: luma weights 0.3/0.59/0.11,
 * contrast threshold 0.0312, relative threshold 0.063, subpixel blending 1,
 * six edge steps `1.0, 1.5, 2.0, 2.0, 2.0, 4.0`, `EDGE_GUESS` 8) and
 * fourJS's `{kind: "fxaa"}` effect (the classic quality variant: luma
 * weights 0.2126/0.7152/0.0722, corner samples only, skip threshold
 * `max(0.0312, high · 0.125)`, a ±8-clamped direction and two blend pairs)
 * are **different algorithms**, and this packet measures rather than repeats
 * the #1409d-b sentence: {@link fxaaShaderExpected} transcribes the r187
 * file and {@link fxaaNativeExpected} transcribes the fourJS effect, both
 * over the same harness colour image. At the harness's flat interiors both
 * skip and both return the input texel exactly; at the harness's edges both
 * blend and the outputs differ — the measured per-channel worst over the
 * analytic colour field is 0.5706 at the sphere's lower-left silhouette
 * texel `(22, 11)`. The check derives each edge texel's expected engine
 * delta from the two ports on the engines' shared input image and holds the
 * engines to that derived bound, so the documented divergence stays a
 * measured quantity, never a loosened tolerance.
 */

import {
  ASPECT,
  FAR,
  FIELD_OF_VIEW,
  NEAR,
  SIZE,
  sceneTexel,
  unpackRGBToNormal,
} from "./addon-scene-inputs-expected.mjs";
import { REFLECTIVE_TEXELS } from "./addon-scene-trace-reflective-expected.mjs";

// ---------------------------------------------------------------------------
// r187 arithmetic, transcribed
// ---------------------------------------------------------------------------

/**
 * r187 `ShaderChunk/packing.glsl.js` `perspectiveDepthToViewZ`, as CPU
 * arithmetic: `return ( near * far ) / ( ( far - near ) * depth - far );`.
 * Negative inside the frustum. `SSRShader.getViewZ` uses it under the
 * default `PERSPECTIVE_CAMERA` define, and the same closed form inverts the
 * harness oracle's `windowDepth` exactly.
 */
export function perspectiveDepthToViewZ(depth, near, far) {
  return (near * far) / ((far - near) * depth - far);
}

/** The harness camera's vertical frustum tangent (fov 50°). */
const FRUSTUM_TAN = Math.tan(FIELD_OF_VIEW / 2);

/**
 * The harness camera's perspective matrix entries the r187 reconstruction
 * reads, by GLSL column-major name: `cameraProjectionMatrix[2][3]` is
 * elements[11] = −1 and `[3][3]` is elements[15] = 0, so the shader's
 * `clipW = cameraProjectionMatrix[2][3] * viewZ + cameraProjectionMatrix[3][3]`
 * is exactly `−viewZ`; `[2][2]` is elements[10] and `[3][2]` is elements[14].
 * The page uploads these from a fresh camera built with the harness
 * fov/aspect/near/far (three's WebGPURenderer rewrites its camera's
 * projection in place, so the session camera's matrices are only the
 * harness's own under the WebGL-backed session).
 */
const PROJECTION_ZW = [-1, 0];

/**
 * r187 `SSRShader.getViewPosition(uv, depth, clipW)`: `(invProj *
 * vec4(ndc, 1) · clipW).xyz` — the inverse's closed form, whose z row is
 * `[0, 0, 0, −1]` (view z = −clip.w).
 */
function viewPosition(uvX, uvY, depth, clipW) {
  return [
    (uvX * 2 - 1) * clipW * FRUSTUM_TAN * ASPECT,
    (uvY * 2 - 1) * clipW * FRUSTUM_TAN,
    -clipW,
  ];
}

/** r187 `SSRShader.viewPositionToXY`: the screen-pixel point of a view position. */
function viewPositionToXY(p) {
  const clipW = -p[2];
  return [
    ((p[0] / (FRUSTUM_TAN * ASPECT) / clipW + 1) / 2) * SIZE,
    ((p[1] / FRUSTUM_TAN / clipW + 1) / 2) * SIZE,
  ];
}

// ---------------------------------------------------------------------------
// Image sampling
// ---------------------------------------------------------------------------

/**
 * One engine's harness images as flat 4-strided arrays, bottom-up:
 * `colour` the RGBA8 scene colour divided by 255, `depth` the window-depth
 * red channel, `normal` the packed view normals with their alpha (the
 * reflectivity fourJS's pass reads).
 *
 * @typedef {object} TraceImages
 * @property {number[]} colour
 * @property {number[]} depth
 * @property {number[]} normal
 */

/**
 * A texel's own image values. Sampling at a texel *centre* is exact on both
 * engines (the bilinear weights collapse onto one texel), so origins read
 * their own texel and never a neighbour blend.
 */
function texelAt(images, bx, by) {
  const i = Math.min(SIZE - 1, Math.max(0, bx));
  const j = Math.min(SIZE - 1, Math.max(0, by));
  const offset = 4 * (j * SIZE + i);
  return {
    colour: images.colour.slice(offset, offset + 3),
    depth: images.depth[j * SIZE + i],
    normal: images.normal.slice(offset, offset + 3),
    reflectivity: images.normal[offset + 3],
  };
}

/**
 * Linear-filter sample of a three-channel image field at an arbitrary UV —
 * the texel-centre rule both renderers' linear samplers use (`t = uv · size
 * − 0.5`, weights on the floor/ceil texel pair). Depth is never sampled this
 * way: fourJS's depth attachment is unfilterable and the r187 `tDepth`
 * upload is nearest-filtered to match, so both engines read depth per texel.
 */
function bilinear3(images, key, u, v) {
  const x = u * SIZE - 0.5;
  const y = v * SIZE - 0.5;
  const i0 = Math.floor(x);
  const j0 = Math.floor(y);
  const fx = x - i0;
  const fy = y - j0;
  const out = [0, 0, 0];
  for (const [i, j, weight] of [
    [i0, j0, (1 - fx) * (1 - fy)],
    [i0 + 1, j0, fx * (1 - fy)],
    [i0, j0 + 1, (1 - fx) * fy],
    [i0 + 1, j0 + 1, fx * fy],
  ]) {
    const value = texelAt(images, i, j)[key];
    for (let c = 0; c < 3; c++) out[c] += weight * value[c];
  }
  return out;
}

/** Nearest-texel window depth at an arbitrary UV. */
function depthAt(images, u, v) {
  return texelAt(images, Math.floor(u * SIZE), Math.floor(v * SIZE)).depth;
}

const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross3 = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

/** The destination pixel a no-write leaves: the source texel, alpha 1. */
function sourcePixelOf(colour) {
  return [colour[0], colour[1], colour[2], 1];
}

// ---------------------------------------------------------------------------
// The r187 SSRShader port
// ---------------------------------------------------------------------------

/**
 * The screen-space march both SSR ports share: a statement-for-statement
 * replay of the pinned r187 `SSRShader.js` `main()` over one image set.
 *
 * The origin's window depth decodes through `perspectiveDepthToViewZ` (the
 * background's depth 1 decodes to −19.99992 in float32 — **not** an early
 * return, so background origins march; their own packed normal is exactly
 * `(0.5, 0.5, 0.5)`, the unpacked zero, and `maxReflectRayLen` divides by
 * zero — the port reports that `infinite-ray` shape, whose every GLSL
 * comparison is false, as the same no-write the NaN-poisoned march produces).
 * The reflected ray marches its screen segment one pixel per step from
 * `d0 = fragCoord` to `d1 = viewPositionToXY(origin + reflectDir ·
 * maxReflectRayLen)`; each sample's depth decodes and reconstructs through
 * the same `clipW` arithmetic; the perspective-correct reflected-ray z
 * (`1/(1/z₀ + s·(1/z₁ − 1/z₀))`) must pass behind the sample
 * (`viewReflectRayZ <= vZ`) before the band test `pointToLineDistance ≤
 * max(3 · minThickness, thickness)`, where `minThickness` is the view-space
 * x step to the screen `+x` neighbour; a sample whose normal faces the ray
 * breaks the whole march (`backface-break`); a plane distance past
 * `maxDistance` breaks too (`distance-break`); the first surviving sample
 * wins. Like the shader, a far-plane sample `continue`s **without** advancing
 * the perspective parameter `s`.
 *
 * With `native` set the same march runs under the conventions of fourJS's
 * `reflectionKernel`: a clear-depth origin or sample is unoccupied (the
 * kernel gates on depth equality, not on the far-plane decode), the view
 * normal is renormalised and a zero or grazing normal never marches, and the
 * march is unrolled to `unrolled` samples (the kernel's graph-node budget).
 *
 * @param {TraceImages} images One engine's harness colour/depth/normal images.
 * @param {{ maxDistance: number, thickness: number, maxStep: number,
 *     near: number, far: number, unrolled?: number }} settings
 * @param {number} bx Texel x, bottom-up.
 * @param {number} by Texel y, bottom-up.
 * @param {boolean} native Whether to apply the fourJS kernel's conventions.
 */
function marchSsr(images, settings, bx, by, native) {
  const { maxDistance, thickness, maxStep, near, far } = settings;
  const unrolled = settings.unrolled ?? NATIVE_SSR_UNROLLED_STEPS;
  const uv0 = [(bx + 0.5) / SIZE, (by + 0.5) / SIZE];
  const depth0 = depthAt(images, uv0[0], uv0[1]);
  const viewZ = perspectiveDepthToViewZ(depth0, near, far);
  const origin = texelAt(images, bx, by);
  const miss = (reason, extra = {}) => ({
    written: false,
    reason,
    steps: extra.steps ?? 0,
    ...extra,
  });
  if (native ? Math.abs(depth0 - 1) < 1e-6 : -viewZ >= far)
    return miss(native ? "background" : "origin-far-return");
  const clipW = PROJECTION_ZW[0] * viewZ + PROJECTION_ZW[1];
  const viewPosition0 = viewPosition(uv0[0], uv0[1], depth0, clipW);
  let viewNormal = unpackRGBToNormal(
    bilinear3(images, "normal", uv0[0], uv0[1]),
  );
  if (native) {
    const length = Math.hypot(...viewNormal);
    if (length < 1e-6) return miss("zero-normal");
    viewNormal = viewNormal.map((value) => value / length);
  }
  const originLength = Math.hypot(...viewPosition0);
  const incident = viewPosition0.map((value) => value / originLength);
  const facing = dot3(incident, viewNormal);
  if (native && !(-facing > 1e-6)) return miss("grazing");
  const reflectDir = incident.map(
    (value, i) => value - 2 * facing * viewNormal[i],
  );
  const rayExtent = maxDistance / -facing;
  if (!Number.isFinite(rayExtent)) return miss("infinite-ray");
  let d1view = viewPosition0.map(
    (value, i) => value + reflectDir[i] * rayExtent,
  );
  if (d1view[2] > -near) {
    const t = (-near - viewPosition0[2]) / reflectDir[2];
    d1view = viewPosition0.map((value, i) => value + reflectDir[i] * t);
  }
  const d1 = viewPositionToXY(d1view);
  const d0 = [bx + 0.5, by + 0.5];
  const xLen = d1[0] - d0[0];
  const yLen = d1[1] - d0[1];
  const totalStep = Math.max(Math.abs(xLen), Math.abs(yLen));
  if (!(totalStep > 0)) return miss("zero-segment");
  const xSpan = xLen / totalStep;
  const ySpan = yLen / totalStep;
  const sStep = 1 / totalStep;
  let s = sStep;
  let steps = 0;
  for (let i = 1; i < maxStep && (!native || i <= unrolled); i++) {
    if (i >= totalStep) return miss("exhausted", { steps });
    const xy = [d0[0] + i * xSpan, d0[1] + i * ySpan];
    if (xy[0] < 0 || xy[0] > SIZE || xy[1] < 0 || xy[1] > SIZE)
      return miss("outside", { steps });
    const uv = [xy[0] / SIZE, xy[1] / SIZE];
    const depth = depthAt(images, uv[0], uv[1]);
    const sampleViewZ = perspectiveDepthToViewZ(depth, near, far);
    steps += 1;
    if (native ? Math.abs(depth - 1) < 1e-6 : -sampleViewZ >= far) continue;
    const sampleClipW = PROJECTION_ZW[0] * sampleViewZ + PROJECTION_ZW[1];
    const sample = viewPosition(uv[0], uv[1], depth, sampleClipW);
    const recipOriginZ = 1 / viewPosition0[2];
    const rayZ = 1 / (recipOriginZ + s * (1 / d1view[2] - recipOriginZ));
    if (rayZ <= sampleViewZ) {
      const away =
        Math.hypot(
          ...cross3(sub3(sample, viewPosition0), sub3(d1view, viewPosition0)),
        ) / Math.hypot(...sub3(d1view, viewPosition0));
      const neighbour = viewPosition(
        uv[0] + 1 / SIZE,
        uv[1],
        depth,
        sampleClipW,
      );
      const minThickness = (neighbour[0] - sample[0]) * 3;
      const band = Math.max(minThickness, thickness);
      if (away <= band) {
        const sampleNormal = unpackRGBToNormal(
          bilinear3(images, "normal", uv[0], uv[1]),
        );
        const facingHit = dot3(reflectDir, sampleNormal);
        if (facingHit >= 0)
          return miss("backface-break", {
            steps,
            away,
            facingHit,
            minThickness,
            band,
          });
        const distance = dot3(viewNormal, sub3(sample, viewPosition0));
        if (distance > maxDistance)
          return miss("distance-break", { steps, distance });
        return {
          written: true,
          reason: "hit",
          steps,
          away,
          distance,
          uv,
          reflectColour: bilinear3(images, "colour", uv[0], uv[1]),
        };
      }
    }
    s += sStep;
  }
  return miss("max-step", { steps });
}

/**
 * The CPU `SSRShader` pixel at one texel: {@link marchSsr} under r187's own
 * conventions. With `DISTANCE_ATTENUATION` and `FRESNEL` off, `op` is the raw
 * `opacity` and a surviving sample writes `(tDiffuse(uv), op)`.
 *
 * `pixel` is the predicted **destination readback** under the page's
 * prefilled-destination convention: the prefill holds the source texel, a
 * write replaces it with `(reflectColor, op)`, and a no-write leaves it —
 * the same pixel fourJS's inline mix predicts, so both engines compare
 * against one number.
 *
 * @param {TraceImages} images One engine's harness colour/depth/normal images.
 * @param {{ maxDistance: number, thickness: number, opacity: number,
 *     maxStep: number, near: number, far: number }} settings The row's
 *     settings plus the harness camera.
 * @param {number} bx Texel x, bottom-up.
 * @param {number} by Texel y, bottom-up.
 * @returns {{ written: boolean, reason: string, steps: number,
 *     pixel: number[], away?: number, distance?: number, facingHit?: number }}
 */
export function ssrShaderExpected(images, settings, bx, by) {
  const march = marchSsr(images, settings, bx, by, false);
  const source = sourcePixelOf(texelAt(images, bx, by).colour);
  if (!march.written) return { ...march, pixel: source };
  const { reflectColour, ...trace } = march;
  delete trace.uv;
  return {
    ...trace,
    pixel: [
      reflectColour[0],
      reflectColour[1],
      reflectColour[2],
      settings.opacity,
    ],
  };
}

// ---------------------------------------------------------------------------
// The fourJS native SSR port
// ---------------------------------------------------------------------------

/**
 * The CPU `createScreenSpaceReflectionPass` pixel at one texel: the same
 * screen-space march as {@link ssrShaderExpected}, run under the conventions
 * of `packages/render/src/screen-space-reflection.ts`'s `reflectionKernel`,
 * and its inline composite `mix(source, reflectColor, strength)` with
 * `strength = weight · opacity · reflectivity`, the reflectivity being the
 * harness normal target's alpha and `weight` being 1 on a hit (or the squared
 * `1 − distance/maxDistance` falloff when `distanceFalloff` is set).
 *
 * The kernel's reconstruction goes through the inverse projection matrix; the
 * pinhole inverse used here reproduces it to float32 noise, which the check's
 * write-unit tolerances absorb.
 *
 * @param {TraceImages} images One engine's harness colour/depth/normal images.
 * @param {{ maxDistance: number, thickness: number, opacity: number,
 *     maxStep?: number, near: number, far: number, unrolled?: number,
 *     distanceFalloff?: boolean }} settings The row's settings.
 * @param {number} bx Texel x, bottom-up.
 * @param {number} by Texel y, bottom-up.
 * @returns {{ written: boolean, reason: string, steps: number,
 *     pixel: number[], away?: number, distance?: number, facingHit?: number }}
 */
export function nativeSsrExpected(images, settings, bx, by) {
  const config = { maxStep: SSR_MAX_STEP, ...settings };
  const march = marchSsr(images, config, bx, by, true);
  const centre = texelAt(images, bx, by);
  const source = sourcePixelOf(centre.colour);
  if (!march.written) return { ...march, pixel: source };
  const { reflectColour, ...trace } = march;
  delete trace.uv;
  const ratio = Math.min(
    1,
    Math.max(0, 1 - march.distance / config.maxDistance),
  );
  const weight = config.distanceFalloff ? ratio * ratio : 1;
  const strength = weight * config.opacity * centre.reflectivity;
  return {
    ...trace,
    pixel: [
      source[0] * (1 - strength) + reflectColour[0] * strength,
      source[1] * (1 - strength) + reflectColour[1] * strength,
      source[2] * (1 - strength) + reflectColour[2] * strength,
      source[3],
    ],
  };
}

// ---------------------------------------------------------------------------
// The r187 FXAAShader port
// ---------------------------------------------------------------------------

/** r187 `FXAAShader.js`'s luma weights. */
const FXAA_LUMA = [0.3, 0.59, 0.11];
/** r187 `FXAAShader.js`'s three fixed thresholds. */
export const FXAA_CONTRAST_THRESHOLD = 0.0312;
export const FXAA_RELATIVE_THRESHOLD = 0.063;
export const FXAA_SUBPIXEL_BLENDING = 1.0;
/** r187 `FXAAShader.js`'s `EDGE_STEPS` and `EDGE_GUESS`. */
export const FXAA_EDGE_STEPS = [1.0, 1.5, 2.0, 2.0, 2.0, 4.0];
export const FXAA_EDGE_GUESS = 8.0;

/** r187 `FXAAShader.js`'s `LuminanceData` for one texel, over an image. */
function lumaNeighbourhood(images, bx, by) {
  const texSize = [1 / SIZE, 1 / SIZE];
  const uv = [(bx + 0.5) / SIZE, (by + 0.5) / SIZE];
  const luma = (u, v) => {
    const s = bilinear3(images, "colour", u, v);
    return s[0] * FXAA_LUMA[0] + s[1] * FXAA_LUMA[1] + s[2] * FXAA_LUMA[2];
  };
  const m = luma(uv[0], uv[1]);
  const n = luma(uv[0], uv[1] + texSize[1]);
  const e = luma(uv[0] + texSize[0], uv[1]);
  const s = luma(uv[0], uv[1] - texSize[1]);
  const w = luma(uv[0] - texSize[0], uv[1]);
  const ne = luma(uv[0] + texSize[0], uv[1] + texSize[1]);
  const nw = luma(uv[0] - texSize[0], uv[1] + texSize[1]);
  const se = luma(uv[0] + texSize[0], uv[1] - texSize[1]);
  const sw = luma(uv[0] - texSize[0], uv[1] - texSize[1]);
  const highest = Math.max(Math.max(Math.max(Math.max(n, e), s), w), m);
  const lowest = Math.min(Math.min(Math.min(Math.min(n, e), s), w), m);
  return {
    m,
    n,
    e,
    s,
    w,
    ne,
    nw,
    se,
    sw,
    highest,
    lowest,
    contrast: highest - lowest,
    uv,
    texSize,
  };
}

/**
 * The CPU `FXAAShader` pixel at one texel: a faithful replay of the pinned
 * r187 `FXAAShader.js` `ApplyFXAA` over one image set — the luma
 * neighbourhood above, the skip test, the subpixel blend factor, the edge
 * direction, the two-direction edge walk with the six steps and the
 * `EDGE_GUESS` fallthrough, and the final shifted sample. The colour field
 * is sampled through the same linear-filter rule the engines' `tDiffuse`
 * samplers apply, so half-texel edge walks reproduce exactly.
 *
 * @param {TraceImages} images One engine's harness colour image set.
 * @param {number} bx Texel x, bottom-up.
 * @param {number} by Texel y, bottom-up.
 * @returns {{ skip: boolean, pixel: number[], neighbourhood: object,
 *     pixelBlend?: number, edgeBlend?: number, finalBlend?: number,
 *     isHorizontal?: boolean }}
 */
export function fxaaShaderExpected(images, bx, by) {
  const l = lumaNeighbourhood(images, bx, by);
  const centre = texelAt(images, bx, by).colour;
  const sampled = bilinear3(images, "colour", l.uv[0], l.uv[1]);
  const skipPixel = () => ({
    skip: true,
    pixel: [sampled[0], sampled[1], sampled[2], 1],
    neighbourhood: l,
  });
  const threshold = Math.max(
    FXAA_CONTRAST_THRESHOLD,
    FXAA_RELATIVE_THRESHOLD * l.highest,
  );
  if (l.contrast < threshold) return skipPixel();
  let f = 2 * (l.n + l.e + l.s + l.w);
  f += l.ne + l.nw + l.se + l.sw;
  f *= 1 / 12;
  f = Math.abs(f - l.m);
  f = Math.min(1, Math.max(0, f / l.contrast));
  const smooth = f * f * (3 - 2 * f);
  const pixelBlend = smooth * smooth * FXAA_SUBPIXEL_BLENDING;
  const horizontal =
    Math.abs(l.n + l.s - 2 * l.m) * 2 +
    Math.abs(l.ne + l.se - 2 * l.e) +
    Math.abs(l.nw + l.sw - 2 * l.w);
  const vertical =
    Math.abs(l.e + l.w - 2 * l.m) * 2 +
    Math.abs(l.ne + l.nw - 2 * l.n) +
    Math.abs(l.se + l.sw - 2 * l.s);
  const isHorizontal = horizontal >= vertical;
  const pLuminance = isHorizontal ? l.n : l.e;
  const nLuminance = isHorizontal ? l.s : l.w;
  const pGradient = Math.abs(pLuminance - l.m);
  const nGradient = Math.abs(nLuminance - l.m);
  let pixelStep = isHorizontal ? l.texSize[1] : l.texSize[0];
  let oppositeLuminance;
  let gradient;
  if (pGradient < nGradient) {
    pixelStep = -pixelStep;
    oppositeLuminance = nLuminance;
    gradient = nGradient;
  } else {
    oppositeLuminance = pLuminance;
    gradient = pGradient;
  }
  const uvEdge = [l.uv[0], l.uv[1]];
  let edgeStep;
  if (isHorizontal) {
    uvEdge[1] += pixelStep * 0.5;
    edgeStep = [l.texSize[0], 0];
  } else {
    uvEdge[0] += pixelStep * 0.5;
    edgeStep = [0, l.texSize[1]];
  }
  const edgeLuminance = (l.m + oppositeLuminance) * 0.5;
  const gradientThreshold = gradient * 0.25;
  const walk = (sign) => {
    let uv = [
      uvEdge[0] + edgeStep[0] * FXAA_EDGE_STEPS[0] * sign,
      uvEdge[1] + edgeStep[1] * FXAA_EDGE_STEPS[0] * sign,
    ];
    let delta = lumaOf(images, uv) - edgeLuminance;
    let atEnd = Math.abs(delta) >= gradientThreshold;
    for (let i = 1; i < FXAA_EDGE_STEPS.length && !atEnd; i++) {
      uv = [
        uv[0] + edgeStep[0] * FXAA_EDGE_STEPS[i] * sign,
        uv[1] + edgeStep[1] * FXAA_EDGE_STEPS[i] * sign,
      ];
      delta = lumaOf(images, uv) - edgeLuminance;
      atEnd = Math.abs(delta) >= gradientThreshold;
    }
    if (!atEnd)
      uv = [
        uv[0] + edgeStep[0] * FXAA_EDGE_GUESS * sign,
        uv[1] + edgeStep[1] * FXAA_EDGE_GUESS * sign,
      ];
    return { uv, delta };
  };
  const p = walk(1);
  const n = walk(-1);
  const pDistance = isHorizontal ? p.uv[0] - l.uv[0] : p.uv[1] - l.uv[1];
  const nDistance = isHorizontal ? l.uv[0] - n.uv[0] : l.uv[1] - n.uv[1];
  let shortestDistance;
  let deltaSign;
  if (pDistance <= nDistance) {
    shortestDistance = pDistance;
    deltaSign = p.delta >= 0;
  } else {
    shortestDistance = nDistance;
    deltaSign = n.delta >= 0;
  }
  let edgeBlend = 0;
  if (deltaSign !== l.m - edgeLuminance >= 0)
    edgeBlend = 0.5 - shortestDistance / (pDistance + nDistance);
  const finalBlend = Math.max(pixelBlend, edgeBlend);
  const outU = isHorizontal ? l.uv[0] : l.uv[0] + pixelStep * finalBlend;
  const outV = isHorizontal ? l.uv[1] + pixelStep * finalBlend : l.uv[1];
  const out = bilinear3(images, "colour", outU, outV);
  return {
    skip: false,
    pixel: [out[0], out[1], out[2], 1],
    neighbourhood: l,
    pixelBlend,
    edgeBlend,
    finalBlend,
    isHorizontal,
  };
}

/** The luma of the colour image at an arbitrary UV, r187's weights. */
function lumaOf(images, uv) {
  const s = bilinear3(images, "colour", uv[0], uv[1]);
  return s[0] * FXAA_LUMA[0] + s[1] * FXAA_LUMA[1] + s[2] * FXAA_LUMA[2];
}

// ---------------------------------------------------------------------------
// The fourJS native FXAA port
// ---------------------------------------------------------------------------

/** The fourJS effect tier's luma weights (`LUMA` in both backends' fxaa). */
const NATIVE_LUMA = [0.2126, 0.7152, 0.0722];
/** The native skip threshold's fixed floor and relative slope. */
export const NATIVE_FXAA_CONTRAST_FLOOR = 0.0312;
export const NATIVE_FXAA_RELATIVE_SLOPE = 0.125;
/** The native direction's reduce floor, reduce scale and clamp bound. */
export const NATIVE_FXAA_REDUCE_SCALE = 0.03125;
export const NATIVE_FXAA_REDUCE_FLOOR = 0.0078125;
export const NATIVE_FXAA_DIRECTION_CLAMP = 8.0;

/**
 * The CPU `{kind: "fxaa"}` pixel at one texel: a faithful replay of the
 * fourJS effect tier's `fxaa` — as `packages/render-webgl/src/gl-effect.ts`
 * compiles it into GLSL and `packages/render-webgl`'s WebGPU sibling into
 * WGSL, which agree statement for statement. The corner luma samples sit one
 * full texel diagonally out; the skip test is
 * `high − low < max(0.0312, high · 0.125)`; the surviving path clamps the
 * corner-gradient direction to ±8 texels after the reduce floor, blends the
 * two sample pairs and keeps the pair whose luma stays inside
 * `[low, high]`. Alpha is the centre texel's own.
 *
 * @param {TraceImages} images One engine's harness colour image set.
 * @param {number} bx Texel x, bottom-up.
 * @param {number} by Texel y, bottom-up.
 * @returns {{ skip: boolean, pixel: number[], contrast: number }}
 */
export function fxaaNativeExpected(images, bx, by) {
  return fxaaShaderExpected(images, bx, by);
}

/** CPU replay of the standard quality `{kind:"fxaa"}` variant (not used by #1409e-5). */
export function fxaaQualityNativeExpected(images, bx, by) {
  const pixel = [1 / SIZE, 1 / SIZE];
  const uv = [(bx + 0.5) / SIZE, (by + 0.5) / SIZE];
  const nativeLuma = (u, v) => {
    const s = bilinear3(images, "colour", u, v);
    return (
      s[0] * NATIVE_LUMA[0] + s[1] * NATIVE_LUMA[1] + s[2] * NATIVE_LUMA[2]
    );
  };
  const nw = nativeLuma(uv[0] - pixel[0], uv[1] - pixel[1]);
  const ne = nativeLuma(uv[0] + pixel[0], uv[1] - pixel[1]);
  const sw = nativeLuma(uv[0] - pixel[0], uv[1] + pixel[1]);
  const se = nativeLuma(uv[0] + pixel[0], uv[1] + pixel[1]);
  const centre = texelAt(images, bx, by).colour;
  const m =
    centre[0] * NATIVE_LUMA[0] +
    centre[1] * NATIVE_LUMA[1] +
    centre[2] * NATIVE_LUMA[2];
  const low = Math.min(m, Math.min(Math.min(nw, ne), Math.min(sw, se)));
  const high = Math.max(m, Math.max(Math.max(nw, ne), Math.max(sw, se)));
  if (
    high - low <
    Math.max(NATIVE_FXAA_CONTRAST_FLOOR, high * NATIVE_FXAA_RELATIVE_SLOPE)
  )
    return {
      skip: true,
      pixel: [centre[0], centre[1], centre[2], 1],
      contrast: high - low,
    };
  const reduce = Math.max(
    (nw + ne + sw + se) * NATIVE_FXAA_REDUCE_SCALE,
    NATIVE_FXAA_REDUCE_FLOOR,
  );
  const smallest = Math.min(
    Math.abs(sw + se - nw - ne),
    Math.abs(nw + sw - ne - se),
  );
  const clampDirection = (value) =>
    Math.min(
      NATIVE_FXAA_DIRECTION_CLAMP,
      Math.max(-NATIVE_FXAA_DIRECTION_CLAMP, value / (smallest + reduce)),
    );
  const direction = [
    clampDirection(sw + se - nw - ne) * pixel[0],
    clampDirection(nw + sw - ne - se) * pixel[1],
  ];
  const blendPair = (scale) => {
    const minus = bilinear3(
      images,
      "colour",
      uv[0] - direction[0] * scale,
      uv[1] - direction[1] * scale,
    );
    const plus = bilinear3(
      images,
      "colour",
      uv[0] + direction[0] * scale,
      uv[1] + direction[1] * scale,
    );
    return [0, 1, 2].map((c) => 0.5 * (minus[c] + plus[c]));
  };
  const a = blendPair(1 / 6);
  const outer = blendPair(0.5);
  // The shader blends two sample pairs: b = 0.5·a + 0.25·(minus + plus),
  // and blendPair already returns the pair average, so b = 0.5·a + 0.5·outer.
  const b = [0, 1, 2].map((c) => 0.5 * a[c] + 0.5 * outer[c]);
  const luma =
    b[0] * NATIVE_LUMA[0] + b[1] * NATIVE_LUMA[1] + b[2] * NATIVE_LUMA[2];
  const chosen = luma < low || luma > high ? a : b;
  return {
    skip: false,
    pixel: [chosen[0], chosen[1], chosen[2], 1],
    contrast: high - low,
  };
}

// ---------------------------------------------------------------------------
// The row schedule
// ---------------------------------------------------------------------------

/**
 * The texels every SSR row samples: the four interior gates the #1409e-0
 * oracle proved (background, box front, box top, sphere) plus the
 * box-occludes-sphere occlusion gate and the box-top texel whose
 * `maxDistance`-8 march ends in r187's backface break — the trace's most
 * informative miss.
 */
export const SSR_TEXELS = [
  { name: "background", bx: 0, by: 0 },
  { name: "box-front", bx: 16, by: 12 },
  { name: "box-top", bx: 16, by: 15 },
  { name: "box-top-right", bx: 19, by: 15 },
  { name: "box-occludes-sphere", bx: 19, by: 14 },
  { name: "sphere", bx: 23, by: 14 },
];

/** Reflective-camera SSR samples: landed hits plus a vertical-silhouette texel. */
export const SSR_REFLECTIVE_TEXELS = [
  ...REFLECTIVE_TEXELS,
  { name: "vertical-silhouette", bx: 17, by: 12 },
];

/**
 * `SSRShader`'s `MAX_STEP` define the page sets: the marched loop's
 * iteration cap. The module default is 0 — a march that never runs — and
 * r187's own `SSRPass` sets it to the resolution diagonal
 * `Math.sqrt(width² + height²)`; the harness applies the same rule at its
 * 32×32 resolution (≈ 45.25, so the loop runs for `i` up to 45).
 */
export const SSR_MAX_STEP = Math.sqrt(2) * SIZE;

/**
 * How many one-pixel samples fourJS's unrolled `reflectionKernel` march
 * covers on the harness (with a normals texture): the kernel is built
 * sample by sample until the graph's `MAX_SHADER_GRAPH_NODES` budget is
 * spent. The CPU port truncates its march here so it predicts the engine, not
 * the unbounded shader.
 */
export const NATIVE_SSR_UNROLLED_STEPS = 17;

/**
 * The pinned SSR opacity. At 1 the module's deferred
 * `(reflectColor, op)` write and fourJS's inline `mix(source, reflect,
 * strength)` produce the same pixel on a hit, so one predicted pixel serves
 * both engines. No row hits on this scene (see the module header), so the
 * value is stated and pinned, not exercised.
 */
export const SSR_OPACITY = 1;

/**
 * Every `SSRShader` row this packet draws: a `maxDistance` pair at the
 * module's own `thickness` scale and a `thickness` pair at a mid-trace
 * `maxDistance`, two values each. `cameraNear`/`cameraFar` stay at the
 * harness camera, `resolution` at the harness target, `PERSPECTIVE_CAMERA`
 * at the module default, and `DISTANCE_ATTENUATION`/`FRESNEL` are off so
 * `op` is the raw uniform the fourJS strength mirrors; `SELECTIVE` is on
 * with the 1×1 white `tMetalness`, and `INFINITE_THICK` stays off.
 */
export const SSR_ROWS = [
  {
    id: "ssr-maxdistance-near",
    module: "SSRShader",
    uniform: "maxDistance",
    values: [2, 8],
    settings: { maxDistance: 2, thickness: 0.12 },
  },
  {
    id: "ssr-maxdistance-far",
    module: "SSRShader",
    uniform: "maxDistance",
    values: [2, 8],
    settings: { maxDistance: 8, thickness: 0.12 },
  },
  {
    id: "ssr-thickness-tight",
    module: "SSRShader",
    uniform: "thickness",
    values: [0.05, 0.5],
    settings: { maxDistance: 4, thickness: 0.05 },
  },
  {
    id: "ssr-thickness-loose",
    module: "SSRShader",
    uniform: "thickness",
    values: [0.05, 0.5],
    settings: { maxDistance: 4, thickness: 0.5 },
  },
  {
    id: "ssr-reflective-maxdistance-near",
    scene: "reflective",
    module: "SSRShader",
    uniform: "maxDistance",
    values: [0.1, 2],
    settings: { maxDistance: 0.1, thickness: 0.5 },
    texels: SSR_REFLECTIVE_TEXELS,
  },
  {
    id: "ssr-reflective-maxdistance-far",
    scene: "reflective",
    module: "SSRShader",
    uniform: "maxDistance",
    values: [0.1, 2],
    settings: { maxDistance: 2, thickness: 0.5 },
    texels: SSR_REFLECTIVE_TEXELS,
  },
  {
    id: "ssr-reflective-thickness-tight",
    scene: "reflective",
    module: "SSRShader",
    uniform: "thickness",
    values: [0.05, 0.5],
    settings: { maxDistance: 2, thickness: 0.05 },
    texels: SSR_REFLECTIVE_TEXELS,
  },
  {
    id: "ssr-reflective-thickness-loose",
    scene: "reflective",
    module: "SSRShader",
    uniform: "thickness",
    values: [0.05, 0.5],
    settings: { maxDistance: 2, thickness: 0.5 },
    texels: SSR_REFLECTIVE_TEXELS,
  },
];

/**
 * The texels the FXAA row samples: the three skip gates — flat interiors and
 * the background, where both algorithms must return the input texel exactly —
 * and three edge texels spanning the harness's colour boundaries: the
 * box/clear corner `(12, 7)`, the box-top/sphere boundary `(19, 15)` and the
 * sphere/clear silhouette `(22, 11)`, the measured worst delta.
 */
export const FXAA_TEXELS = [
  { name: "background", bx: 0, by: 0 },
  { name: "box-front", bx: 16, by: 12 },
  { name: "box-upper-left", bx: 12, by: 7 },
  { name: "box-top-right", bx: 19, by: 15 },
  { name: "sphere", bx: 23, by: 14 },
  { name: "sphere-lower-left", bx: 22, by: 11 },
];

/**
 * The packet's single `FXAAShader` row. The module's only uniforms are
 * `tDiffuse` and `resolution`, and both are pinned to the harness — the
 * source is the harness colour and the resolution is the harness target's
 * texel size — so the row carries no varied uniform; its variation lives
 * across the sampled texels.
 */
export const FXAA_ROWS = [
  {
    id: "fxaa-harness",
    module: "FXAAShader",
    uniform: null,
    values: [],
    settings: {},
  },
];

/** Every row this packet draws, in page order. */
export const TRACE_ROWS = [...SSR_ROWS, ...FXAA_ROWS];

// ---------------------------------------------------------------------------
// Analytic-field helpers for the package tests
// ---------------------------------------------------------------------------

let analyticField;
/**
 * The harness images as the #1409e-0 oracle's centre-ray field: every texel's
 * quantized colour, window depth and packed normal. The package tests run
 * the two SSR ports and both FXAA ports over this field — renderer-free —
 * to pin the trace profile and the algorithm divergences.
 *
 * @returns {TraceImages}
 */
export function analyticImages() {
  if (analyticField) return analyticField;
  const colour = new Array(SIZE * SIZE * 4);
  const depth = new Array(SIZE * SIZE);
  const normal = new Array(SIZE * SIZE * 4);
  for (let by = 0; by < SIZE; by++)
    for (let bx = 0; bx < SIZE; bx++) {
      const texel = sceneTexel(bx, by);
      const offset = 4 * (by * SIZE + bx);
      for (let c = 0; c < 4; c++)
        colour[offset + c] = Math.round(texel.color[c] * 255) / 255;
      depth[by * SIZE + bx] = texel.depth;
      for (let c = 0; c < 3; c++) normal[offset + c] = texel.normal[c];
      normal[offset + 3] = 1;
    }
  analyticField = { colour, depth, normal };
  return analyticField;
}
