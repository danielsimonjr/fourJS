/**
 * Independent expected values for the #1409e-4 add-on comparison of
 * `SSAOShader` and `PoissonDenoiseShader` on the shared #1409e scene-input
 * harness.
 *
 * This file imports no renderer: both shaders are transcribed from the pinned
 * `three@0.187.0` sources (`examples/jsm/shaders/SSAOShader.js` and
 * `PoissonDenoiseShader.js`) into CPU functions that evaluate one harness
 * texel from the harness's colour, window-depth and packed-normal images, and
 * the check (`addon-scene-ssao-check.ts`) holds both engines to the
 * predictions.
 *
 * ## What each shader reads
 *
 * **SSAO.** `getDepth` is `return texture2D( tDepth, screenPosition ).x;` — the
 * red channel, **not** RGBA-packed depth — so the module needs no
 * `DEPTH_PACKING` define and the harness's red-channel window depth is already
 * its form. `PERSPECTIVE_CAMERA` defaults to `1`, which is the branch the
 * oracle transcribes: the module decodes window depth with
 * `perspectiveDepthToViewZ`, then remaps the result with
 * `viewZToOrthographicDepth` to get a linear-depth gap. `getViewNormal` is
 * `unpackRGBToNormal( texture2D( tNormal, screenPosition ).xyz )`, the packed
 * convention the harness writes.
 *
 * `getViewPosition` is worth quoting because it is not the usual unprojection:
 *
 * ```glsl
 * float clipW = cameraProjectionMatrix[2][3] * viewZ + cameraProjectionMatrix[3][3];
 * vec4 clipPosition = vec4( ( vec3( screenPosition, depth ) - 0.5 ) * 2.0, 1.0 );
 * clipPosition *= clipW;
 * return ( cameraInverseProjectionMatrix * clipPosition ).xyz;
 * ```
 *
 * `cameraProjectionMatrix[2][3]` is the perspective matrix's `-1` (column 2,
 * row 3 in GLSL's column-major indexing), so `clipW` is exactly `-viewZ`, and
 * the product reconstructs the clip point whose `w` is `clipW` — the division
 * the inverse matrix performs is the one the projection undid. The oracle
 * evaluates that same chain on a projection built here, not on either engine's
 * matrix.
 *
 * **Poisson denoise.** `getDepth` is `return textureLod(tDepth, uv.xy, 0.0).r;`
 * — again the red channel, again the harness's window depth. `getViewPosition`
 * is `cameraProjectionMatrixInverse * vec4( vec3( uv, depth ) * 2 - 1, 1 )`
 * divided by `w`, so the matrix it needs is the inverse of the **OpenGL**
 * `[-1, 1]` clip range the GLSL pass is compiled against, and the oracle holds
 * that inverse. `getViewNormal` for `NORMAL_VECTOR_TYPE == 1` (the module
 * default) is `unpackRGBToNormal( textureLod( tNormal, uv, 0. ).rgb )`.
 * `SAMPLES` stays at the module default 16, so
 * `SAMPLE_VECTORS` is `generatePdSamplePointInitializer( 16, 2, 1 )` — the
 * `poissonDisk` table below, generated once by that formula and recorded here
 * so no row can drift to a different kernel.
 *
 * The Poisson noise tile is the 4×4 byte tile {@link POISSON_NOISE_BYTES}
 * describes: the shader reads `noiseTexel[ index % 4 ]`, the rotation is
 * `vec2( sin( v * 2π ), cos( v * 2π ) )` and the matrix is
 * `mat2( x, -y, x, y )`, which is what {@link poissonExpected} applies.
 *
 * ## The fixed inputs
 *
 * SSAO's `kernel` is a length-8 array of constant unit vectors from
 * {@link SSAO_KERNEL} — not a random draw, so two runs of the same page compare
 * identical numbers — and `tNoise` is the fixed 4×4 byte tile
 * {@link SSAO_NOISE_BYTES} transcribes. The tile's edge is exactly the
 * `resolution / 4` scale `SSAOShader` samples with, so `uv * noiseScale` lands
 * on texel centres and the tile's filter mode cannot move a value.
 */

import {
  ASPECT,
  FAR,
  FIELD_OF_VIEW,
  GATES,
  NEAR,
  OCCLUSION_GATES,
  SIZE,
  halfFloatUnit,
  sceneTexel,
  unpackRGBToNormal,
} from "./addon-scene-inputs-expected.mjs";

/**
 * The texels every row samples: the harness's object gates, all of which
 * #1409e-0 already matched on both engines. The background gate `(0, 0)` is
 * excluded: `SSAOShader` writes `vec4(1.0)` there and `PoissonDenoiseShader`
 * discards, so sampling it would not be a comparison of either shader's
 * arithmetic.
 */
export const TEXELS = [...GATES, ...OCCLUSION_GATES].filter(
  (gate) => gate.name !== "background",
);

// ---------------------------------------------------------------------------
// The harness camera's projection, in the r187 convention
// ---------------------------------------------------------------------------

/**
 * The harness camera's perspective projection, column-major, exactly the
 * matrix r187's `PerspectiveCamera.updateProjectionMatrix` builds for
 * fov 50°, aspect 1, near 0.1, far 20 (WebGL clip range `[-1, 1]`).
 *
 * Both shaders are GLSL `ShaderMaterial`s, so this is the projection and the
 * inverse they are compiled against; `SSAOShader` uses it directly for the
 * `clipW` unprojection above.
 */
export const PROJECTION = (() => {
  const top = NEAR * Math.tan(FIELD_OF_VIEW / 2);
  const height = 2 * top;
  const width = ASPECT * height;
  const left = -width / 2;
  const right = left + width;
  const bottom = top - height;
  return [
    (2 * NEAR) / (right - left),
    0,
    0,
    0,
    0,
    (2 * NEAR) / (top - bottom),
    0,
    0,
    0,
    0,
    -(FAR + NEAR) / (FAR - NEAR),
    -1,
    0,
    0,
    (-2 * FAR * NEAR) / (FAR - NEAR),
    0,
  ];
})();

/** {@link PROJECTION}'s inverse, column-major, in closed form. */
export const PROJECTION_INVERSE = (() => {
  const top = NEAR * Math.tan(FIELD_OF_VIEW / 2);
  const height = 2 * top;
  const width = ASPECT * height;
  const left = -width / 2;
  const right = left + width;
  const bottom = top - height;
  const m00 = (right - left) / (2 * NEAR);
  const m11 = (top - bottom) / (2 * NEAR);
  // The projection's third column is `(0, 0, c, -1)` and its fourth
  // `(0, 0, d, 0)`, so solving `(x, y, z, 1)` from `(X, Y, Z, W)` gives
  // `z = -W` and `1 = (Z + cW) / d`: the inverse's third column is
  // `(0, 0, 0, 1/d)` and its fourth `(0, 0, -1, c/d)`.
  const c = -(FAR + NEAR) / (FAR - NEAR);
  const d = (-2 * FAR * NEAR) / (FAR - NEAR);
  return [m00, 0, 0, 0, 0, m11, 0, 0, 0, 0, 0, 1 / d, 0, 0, -1, c / d];
})();

/** r187 `ShaderChunk/packing.glsl.js` `perspectiveDepthToViewZ`, forward form. */
export function perspectiveDepthToViewZ(depth) {
  return (NEAR * FAR) / ((FAR - NEAR) * depth - FAR);
}

/** r187 `ShaderChunk/packing.glsl.js` `viewZToOrthographicDepth`. */
function viewZToOrthographicDepth(viewZ) {
  return (viewZ + NEAR) / (NEAR - FAR);
}

// ---------------------------------------------------------------------------
// The harness images the shaders sample
// ---------------------------------------------------------------------------

/**
 * `halfFloatOf(value)` — the IEEE 754 binary16 round-to-nearest-even both
 * engines' half-float depth copies apply. `tDepth` is a half-float target on
 * both sides, so this is the grid every depth sample lands on.
 */
export function halfFloatOf(value) {
  if (!Number.isFinite(value)) return value;
  if (value === 0) return 0;
  const sign = value < 0 ? -1 : 1;
  value = Math.abs(value);
  if (value >= 65520) return sign * Infinity;
  if (value >= 2 ** -14) {
    let exponent = Math.floor(Math.log2(value));
    let mantissa = value / 2 ** exponent;
    if (mantissa >= 2) {
      exponent += 1;
      mantissa /= 2;
    }
    if (exponent > 15) return sign * Infinity;
    return (
      sign * (Math.round((mantissa - 1) * 1024) / 1024 + 1) * 2 ** exponent
    );
  }
  return sign * Math.round(value / 2 ** -24) * 2 ** -24;
}

/** `tDepth`'s texels at the analytic scene depth, on the half-float grid. */
const DEPTH_IMAGE = (() => {
  const image = new Float64Array(SIZE * SIZE);
  for (let by = 0; by < SIZE; by++)
    for (let bx = 0; bx < SIZE; bx++)
      image[by * SIZE + bx] = halfFloatOf(sceneTexel(bx, by).depth);
  return image;
})();

/** `tNormal`'s packed RGB triples at every texel. */
const NORMAL_IMAGE = (() => {
  const image = new Float64Array(SIZE * SIZE * 3);
  for (let by = 0; by < SIZE; by++)
    for (let bx = 0; bx < SIZE; bx++)
      image.set(sceneTexel(bx, by).normal, (by * SIZE + bx) * 3);
  return image;
})();

/** `tColor`'s RGBA8-quantised RGB at every texel, as [0, 1] floats. */
const COLOUR_IMAGE = (() => {
  const image = new Float64Array(SIZE * SIZE * 3);
  for (let by = 0; by < SIZE; by++)
    for (let bx = 0; bx < SIZE; bx++) {
      const colour = sceneTexel(bx, by).color;
      const o = (by * SIZE + bx) * 3;
      image[o] = Math.round(colour[0] * 255) / 255;
      image[o + 1] = Math.round(colour[1] * 255) / 255;
      image[o + 2] = Math.round(colour[2] * 255) / 255;
    }
  return image;
})();

const clampTexel = (value) => Math.min(Math.max(value, 0), SIZE - 1);

/**
 * One optional pair of engine-read images the page hands the oracle:
 * `depth[by * SIZE + bx]` is the texel's window depth as that engine's texture
 * holds it, and `normal` is the packed RGB triple the same way. Passing them
 * makes the prediction input-exact — the same texels the shader under test
 * reads — while the default keeps the prediction independent of both
 * renderers.
 *
 * @typedef {{ depth: number[], normal: number[], colour?: number[] }} SceneImages
 *
 * `colour` is **three** components per texel (RGBA readbacks are dropped to RGB
 * by the page), indexed exactly like `normal`.
 */

/** Nearest-texel depth read, the way both shaders sample `tDepth`. */
function depthAt(u, v, images) {
  const px = clampTexel(Math.floor(u * SIZE));
  const py = clampTexel(Math.floor(v * SIZE));
  return (images?.depth ?? DEPTH_IMAGE)[py * SIZE + px];
}

/** The unpacked view normal at a texel centre, from the packed image. */
function normalAtTexel(bx, by, images) {
  const image = images?.normal ?? NORMAL_IMAGE;
  const o = (by * SIZE + bx) * 3;
  return unpackRGBToNormal([image[o], image[o + 1], image[o + 2]]);
}

/**
 * The RGBA8-quantised colour triples the shader samples: the engine's own
 * readback when one is supplied, otherwise the analytic scene's.
 */
function colourField(images) {
  if (!images?.colour) return COLOUR_IMAGE;
  return images.colour;
}

/** Bilinear sample of a three-component image, the texel-centre rule. */
function bilinear3(image, u, v) {
  const x = u * SIZE - 0.5;
  const y = v * SIZE - 0.5;
  const i0 = Math.floor(x);
  const j0 = Math.floor(y);
  const fx = x - i0;
  const fy = y - j0;
  const at = (i, j) => {
    const o = (clampTexel(j) * SIZE + clampTexel(i)) * 3;
    return [image[o], image[o + 1], image[o + 2]];
  };
  const out = [0, 0, 0];
  for (const [i, j, weight] of [
    [i0, j0, (1 - fx) * (1 - fy)],
    [i0 + 1, j0, fx * (1 - fy)],
    [i0, j0 + 1, (1 - fx) * fy],
    [i0 + 1, j0 + 1, fx * fy],
  ]) {
    const texel = at(i, j);
    for (let c = 0; c < 3; c++) out[c] += weight * texel[c];
  }
  return out;
}

/** The packed view normal at a uv, sampled with the linear filter. */
function normalAtUv(u, v, images) {
  if (images?.normal) return unpackRGBToNormal(bilinear3(images.normal, u, v));
  return unpackRGBToNormal(bilinear3(NORMAL_IMAGE, u, v));
}

// ---------------------------------------------------------------------------
// SSAOShader, transcribed
// ---------------------------------------------------------------------------

/**
 * `SSAOShader`'s constant `kernel[ KERNEL_SIZE ]` for this comparison —
 * `KERNEL_SIZE` 8, the plan's packet value. Each entry is a unit view-space
 * direction with a lateral bias, which is the shape `SSAOPass`'s generator
 * produces (`normalize(vec3(2u−1, 2v−1, w)) * lerp(0.1, 1, t²)`); these are
 * constants so the page and the oracle cannot disagree about the kernel.
 */
export const SSAO_KERNEL = Object.freeze([
  [-0.606658, 0.471872, 0.639768],
  [0.607203, -0.792266, 0.06016],
  [0.397113, 0.907248, 0.138572],
  [0.668607, 0.740917, 0.063288],
  [0.426129, 0.898716, 0.103559],
  [-0.67909, -0.588389, 0.438902],
  [0.660689, 0.635491, 0.399552],
  [0.573104, 0.701135, 0.424219],
]);

/** `SSAOShader`'s `KERNEL_SIZE` define for this comparison. */
export const SSAO_KERNEL_SIZE = 8;

/**
 * `tNoise` as bytes: a fixed 4×4 red-channel tile, row-major from `v = 0`.
 * Four texels an edge is not an aesthetic choice — `SSAOShader` samples it at
 * `uv * resolution / 4`, so on a 32×32 target the tile covers the image
 * exactly once and every sample lands on a texel centre.
 */
export const SSAO_NOISE_BYTES = Uint8Array.from([
  152, 76, 138, 252, 171, 135, 222, 233, 19, 254, 53, 49, 253, 15, 98, 8,
]);

/** The decoded red-channel rotation the tile holds at integer pixel (px, py). */
function ssaoNoise(px, py) {
  const index = (((py % 4) + 4) % 4) * 4 + (((px % 4) + 4) % 4);
  return SSAO_NOISE_BYTES[index] / 255;
}

const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross3 = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const unit3 = (v) => {
  const length = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / length, v[1] / length, v[2] / length];
};

/**
 * r187 `SSAOShader.js`'s fragment main at one harness texel, for the module's
 * default `PERSPECTIVE_CAMERA: 1`. Returns `vec4(vec3(1 - occlusion), 1)` — the
 * visibility the module writes — or `null` where the shader takes its
 * `vec4(1.0)` background arm.
 *
 * @param {number} bx
 * @param {number} by
 * @param {{ kernelRadius: number, minDistance: number, maxDistance: number }} settings
 * @param {SceneImages} [images]
 */
export function ssaoExpected(bx, by, settings, images) {
  const { kernelRadius, minDistance, maxDistance } = settings;
  const u = (bx + 0.5) / SIZE;
  const v = (by + 0.5) / SIZE;
  const depth = depthAt(u, v, images);
  if (depth === 1) return null;
  const viewZ = perspectiveDepthToViewZ(depth);
  // getViewPosition: clipW is `-viewZ` for this projection, and the inverse
  // matrix's divide is the projection's own `w`.
  const clipW = PROJECTION[11] * viewZ + PROJECTION[15];
  const clip = [
    (u - 0.5) * 2 * clipW,
    (v - 0.5) * 2 * clipW,
    (depth - 0.5) * 2 * clipW,
    clipW,
  ];
  const homogeneous = [
    PROJECTION_INVERSE[0] * clip[0] +
      PROJECTION_INVERSE[4] * clip[1] +
      PROJECTION_INVERSE[8] * clip[2] +
      PROJECTION_INVERSE[12] * clip[3],
    PROJECTION_INVERSE[1] * clip[0] +
      PROJECTION_INVERSE[5] * clip[1] +
      PROJECTION_INVERSE[9] * clip[2] +
      PROJECTION_INVERSE[13] * clip[3],
    PROJECTION_INVERSE[2] * clip[0] +
      PROJECTION_INVERSE[6] * clip[1] +
      PROJECTION_INVERSE[10] * clip[2] +
      PROJECTION_INVERSE[14] * clip[3],
    PROJECTION_INVERSE[3] * clip[0] +
      PROJECTION_INVERSE[7] * clip[1] +
      PROJECTION_INVERSE[11] * clip[2] +
      PROJECTION_INVERSE[15] * clip[3],
  ];
  const position = [
    homogeneous[0] / homogeneous[3],
    homogeneous[1] / homogeneous[3],
    homogeneous[2] / homogeneous[3],
  ];
  const normal = normalAtTexel(bx, by, images);
  const random = ssaoNoise(bx, by);
  const noiseVector = [random, random, random];
  const tangent = unit3(
    noiseVector.map(
      (value, c) => value - normal[c] * dot3(noiseVector, normal),
    ),
  );
  const bitangent = cross3(normal, tangent);
  const kernelMatrix = [tangent, bitangent, normal];
  let occlusion = 0;
  for (const entry of SSAO_KERNEL) {
    const sampleVector = [0, 1, 2].map(
      (c) =>
        kernelMatrix[0][c] * entry[0] +
        kernelMatrix[1][c] * entry[1] +
        kernelMatrix[2][c] * entry[2],
    );
    const point = position.map(
      (value, c) => value + sampleVector[c] * kernelRadius,
    );
    const projected = [
      PROJECTION[0] * point[0],
      PROJECTION[5] * point[1],
      PROJECTION[10] * point[2] + PROJECTION[14],
      -point[2],
    ];
    const sampleU = (projected[0] / projected[3]) * 0.5 + 0.5;
    const sampleV = (projected[1] / projected[3]) * 0.5 + 0.5;
    const realDepth = viewZToOrthographicDepth(
      perspectiveDepthToViewZ(depthAt(sampleU, sampleV, images)),
    );
    const sampleDepth = viewZToOrthographicDepth(point[2]);
    const delta = sampleDepth - realDepth;
    if (delta > minDistance && delta < maxDistance) occlusion += 1;
  }
  const amount = Math.min(Math.max(occlusion / SSAO_KERNEL.length, 0), 1);
  const value = 1 - amount;
  return [value, value, value, 1];
}

/**
 * The smallest distance from any of the texel's kernel samples' linear-depth
 * gap to either row threshold — the margin the row schedule promises. The
 * check re-derives it from this oracle (the same chain `ssaoExpected`
 * evaluates) instead of trusting the schedule's sentence, so a future row
 * whose sample lands on a threshold cannot pass silently: on a half-float
 * depth copy a sample sitting on `minDistance` or `maxDistance` flips the
 * occlusion count between engines for a rounding-sized reason.
 *
 * Returns `null` at the background texel, where the shader takes its
 * `vec4(1.0)` arm and evaluates no samples.
 *
 * @param {number} bx
 * @param {number} by
 * @param {{ kernelRadius: number, minDistance: number, maxDistance: number }} settings
 * @returns {number[] | null} `[delta - minDistance, maxDistance - delta]` per sample
 */
export function ssaoThresholdMargins(bx, by, settings) {
  const { kernelRadius, minDistance, maxDistance } = settings;
  const u = (bx + 0.5) / SIZE;
  const v = (by + 0.5) / SIZE;
  const depth = depthAt(u, v);
  if (depth === 1) return null;
  const viewZ = perspectiveDepthToViewZ(depth);
  const clipW = PROJECTION[11] * viewZ + PROJECTION[15];
  const clip = [
    (u - 0.5) * 2 * clipW,
    (v - 0.5) * 2 * clipW,
    (depth - 0.5) * 2 * clipW,
    clipW,
  ];
  const homogeneous = [0, 1, 2, 3].map((row) =>
    [0, 1, 2, 3].reduce(
      (sum, column) =>
        sum + PROJECTION_INVERSE[column * 4 + row] * clip[column],
      0,
    ),
  );
  const position = [
    homogeneous[0] / homogeneous[3],
    homogeneous[1] / homogeneous[3],
    homogeneous[2] / homogeneous[3],
  ];
  const normal = normalAtTexel(bx, by);
  const random = ssaoNoise(bx, by);
  const noiseVector = [random, random, random];
  const tangent = unit3(
    noiseVector.map(
      (value, c) => value - normal[c] * dot3(noiseVector, normal),
    ),
  );
  const bitangent = cross3(normal, tangent);
  const kernelMatrix = [tangent, bitangent, normal];
  return SSAO_KERNEL.map((entry) => {
    const sampleVector = [0, 1, 2].map(
      (c) =>
        kernelMatrix[0][c] * entry[0] +
        kernelMatrix[1][c] * entry[1] +
        kernelMatrix[2][c] * entry[2],
    );
    const point = position.map(
      (value, c) => value + sampleVector[c] * kernelRadius,
    );
    const projected = [
      PROJECTION[0] * point[0],
      PROJECTION[5] * point[1],
      PROJECTION[10] * point[2] + PROJECTION[14],
      -point[2],
    ];
    const sampleU = (projected[0] / projected[3]) * 0.5 + 0.5;
    const sampleV = (projected[1] / projected[3]) * 0.5 + 0.5;
    const realDepth = viewZToOrthographicDepth(
      perspectiveDepthToViewZ(depthAt(sampleU, sampleV)),
    );
    const sampleDepth = viewZToOrthographicDepth(point[2]);
    const delta = sampleDepth - realDepth;
    return [delta - minDistance, maxDistance - delta];
  });
}

// ---------------------------------------------------------------------------
// PoissonDenoiseShader, transcribed
// ---------------------------------------------------------------------------

/**
 * `PoissonDenoiseShader`'s `SAMPLE_VECTORS`, generated once by the module's own
 * `generatePdSamplePointInitializer( 16, 2, 1 )`:
 *
 * ```js
 * for ( let i = 0; i < samples; i ++ ) {
 *   const angle = 2 * Math.PI * numRings * i / numSamples;
 *   const radius = Math.pow( i / ( numSamples - 1 ), radiusExponent );
 *   samples.push( new Vector3( Math.cos( angle ), Math.sin( angle ), radius ) );
 * }
 * ```
 *
 * `SAMPLES` stays at the module default 16, so this table *is* the shader's
 * disk. The page uploads it as the module's `SAMPLE_VECTORS` define rather
 * than letting r187 regenerate it, so the two sides and the oracle cannot
 * disagree about a transcendental's last bit.
 */
export const POISSON_SAMPLE_VECTORS = Object.freeze(
  Array.from({ length: 16 }, (_, i) => {
    const angle = (2 * Math.PI * 2 * i) / 16;
    const radius = Math.pow(i / 15, 1);
    return [Math.cos(angle), Math.sin(angle), radius];
  }),
);

/** `SAMPLES`, the module default this comparison keeps. */
export const POISSON_SAMPLES = 16;

/**
 * `tNoise` as bytes for the Poisson rows: a fixed 4×4 tile whose red, green,
 * blue and alpha channels all carry a value, because the module selects
 * `noiseTexel[ index % 4 ]`. The page uploads it and pins `index` to 0, so
 * only red is read — the other three are here so the tile is a real RGBA
 * texture rather than a channel of zeros.
 */
export const POISSON_NOISE_BYTES = Uint8Array.from([
  37, 140, 211, 84, 246, 19, 173, 108, 62, 197, 231, 45, 155, 88, 119, 204, 9,
  176, 143, 62, 222, 51, 187, 96, 130, 244, 27, 168, 73, 215, 104, 38, 181, 67,
  250, 121, 16, 193, 84, 209, 57, 238, 131, 22, 165, 99, 224, 46, 190, 13, 157,
  235, 70, 111, 248, 32, 178, 93, 216, 145, 54, 201, 86, 162,
]);

/**
 * The decoded red channel the rotation is built from at texel `(px, py)`.
 *
 * The shader samples the tile at `noiseUv = uv * resolution / noiseResolution`
 * with the tile repeating. On a 32×32 target and a 4×4 tile that is
 * `uv * 8`, and `uv * 8 * 4 = uv * 32 = px + 0.5` — the *centre* of tile texel
 * `px % 4`. So every fragment reads a tile texel centre (no filter can move
 * it) and the tile repeats every four pixels. `index % 4` selects the channel;
 * this comparison pins `index` to 0.
 */
function poissonNoise(px, py) {
  const wrap = (value) => ((value % 4) + 4) % 4;
  // `noiseUv = uv * resolution / noiseResolution` multiplies by 32/4 = 8, so
  // the tile coordinate is `uv * 8`; times the tile's 4 texels that is
  // `uv * 32 = px + 0.5` — exactly the centre of tile texel `px % 4`. The tile
  // is therefore sampled at texel centres, and its filter mode cannot move a
  // value.
  const tileX = wrap(px);
  const tileY = wrap(py);
  return POISSON_NOISE_BYTES[(tileY * 4 + tileX) * 4] / 255;
}

const luminance = (rgb) => 0.2125 * rgb[0] + 0.7154 * rgb[1] + 0.0721 * rgb[2];

/**
 * r187 `PoissonDenoiseShader.js`'s `getViewPosition` at a uv, with the
 * `[−1, 1]` clip range the GLSL pass is compiled against.
 */
function poissonViewPosition(u, v, depth) {
  const clip = [u * 2 - 1, v * 2 - 1, depth * 2 - 1, 1];
  const out = [0, 1, 2, 3].map((row) =>
    [0, 1, 2, 3].reduce(
      (sum, column) =>
        sum + PROJECTION_INVERSE[column * 4 + row] * clip[column],
      0,
    ),
  );
  return [out[0] / out[3], out[1] / out[3], out[2] / out[3]];
}

/**
 * r187 `PoissonDenoiseShader.js`'s fragment main at one harness texel, for the
 * module's default `SAMPLES: 16`, `NORMAL_VECTOR_TYPE: 1` and `index` 0, with
 * `normalPhi` and `radius` at their defaults (5 and 4). `lumaPhi` and
 * `depthPhi` come from the row. Returns `vec4(denoised, 1)` — the module's own
 * `FRAGMENT_OUTPUT` — or `null` where the shader discards.
 *
 * @param {number} bx
 * @param {number} by
 * @param {{ lumaPhi: number, depthPhi: number }} settings
 * @param {SceneImages} [images]
 */
export function poissonExpected(bx, by, settings, images) {
  const field = colourField(images);
  const normalPhi = settings.normalPhi ?? 5;
  const { lumaPhi, depthPhi } = settings;
  const radius = 4;
  const u = (bx + 0.5) / SIZE;
  const v = (by + 0.5) / SIZE;
  const depth = depthAt(u, v, images);
  const centreNormal = normalAtUv(u, v, images);
  if (depth === 1 || dot3(centreNormal, centreNormal) === 0) return null;
  const centre = bilinear3(field, u, v);
  const centreView = poissonViewPosition(u, v, depth);
  // `vec2 noiseVec = vec2( sin( noiseTexel[index % 4] * 2π ), cos( … ) )`
  // `mat2 rotationMatrix = mat2( noiseVec.x, -noiseVec.y, noiseVec.x, noiseVec.y )`
  // — column-major, so the first column is (x, −y) and the second (x, y).
  const noise = poissonNoise(Math.floor(u * SIZE), Math.floor(v * SIZE));
  const x = Math.sin(noise * 2 * Math.PI);
  const y = Math.cos(noise * 2 * Math.PI);
  // `mat2 rotationMatrix = mat2( noiseVec.x, -noiseVec.y, noiseVec.x, noiseVec.y )`
  // is column-major: the first column is `(x, −y)` and the second `(x, y)`, so
  // `rotationMatrix * v` is `(x·v.x + x·v.y, −y·v.x + y·v.y)`.
  const rotate = ([sx, sy]) => [x * sx + x * sy, -y * sx + y * sy];
  const centreLuma = luminance(centre);
  const sum = [centre[0], centre[1], centre[2]];
  let total = 1;
  for (const sample of POISSON_SAMPLE_VECTORS) {
    const rotated = rotate([sample[0], sample[1]]);
    const scale = (1 + sample[2] * (radius - 1)) / SIZE;
    const offset = [rotated[0] * scale, rotated[1] * scale];
    const sampleU = u + offset[0];
    const sampleV = v + offset[1];
    const neighbour = bilinear3(field, sampleU, sampleV);
    const sampleDepth = depthAt(sampleU, sampleV, images);
    const sampleNormal = normalAtUv(sampleU, sampleV, images);
    const sampleView = poissonViewPosition(sampleU, sampleV, sampleDepth);
    const normalDiff = dot3(centreNormal, sampleNormal);
    const normalSimilarity = Math.pow(Math.max(normalDiff, 0), normalPhi);
    const lumaSimilarity = Math.max(
      1 - Math.abs(luminance(neighbour) - centreLuma) / lumaPhi,
      0,
    );
    // r187: `abs( dot( viewPos - viewPosSample, viewNormal ) )` — the plane
    // distance from the centre to the neighbour's view position along the
    // centre normal.
    const depthDiff = Math.abs(
      dot3(
        [
          centreView[0] - sampleView[0],
          centreView[1] - sampleView[1],
          centreView[2] - sampleView[2],
        ],
        centreNormal,
      ),
    );
    const depthSimilarity = Math.max(1 - depthDiff / depthPhi, 0);
    const weight = lumaSimilarity * depthSimilarity * normalSimilarity;
    for (let c = 0; c < 3; c++) sum[c] += weight * neighbour[c];
    total += weight;
  }
  const denoised = sum.map((value) => (total > 0 ? value / total : value));
  return [denoised[0], denoised[1], denoised[2], 1];
}

/**
 * The texels one Poisson row's 16-tap gather reads at a texel centre, as
 * `[bx, by]` pairs — the footprint a caller gates the harness colour on before
 * trusting a prediction that reads it.
 *
 * The taps are bilinear, so a tap at a uv between texels reads two; this
 * reports the four texels of each tap's support. Nothing here averages a
 * rectangle: the set exists to prove the gather stays on one surface, not to
 * stand in for the gather.
 *
 * @param {number} bx
 * @param {number} by
 * @param {{ lumaPhi: number, depthPhi: number }} settings
 */
export function poissonFootprint(bx, by) {
  const radius = 4;
  const u = (bx + 0.5) / SIZE;
  const v = (by + 0.5) / SIZE;
  const noise = poissonNoise(bx, by);
  const x = Math.sin(noise * 2 * Math.PI);
  const y = Math.cos(noise * 2 * Math.PI);
  const seen = new Set();
  for (const sample of POISSON_SAMPLE_VECTORS) {
    const offsetU =
      (x * sample[0] + x * sample[1]) * ((1 + sample[2] * (radius - 1)) / SIZE);
    const offsetV =
      (-y * sample[0] + y * sample[1]) *
      ((1 + sample[2] * (radius - 1)) / SIZE);
    const sampleU = u + offsetU;
    const sampleV = v + offsetV;
    const px = sampleU * SIZE - 0.5;
    const py = sampleV * SIZE - 0.5;
    const i0 = Math.floor(px);
    const j0 = Math.floor(py);
    for (const [i, j] of [
      [i0, j0],
      [i0 + 1, j0],
      [i0, j0 + 1],
      [i0 + 1, j0 + 1],
    ])
      seen.add(`${String(clampTexel(i))},${String(clampTexel(j))}`);
  }
  return [...seen].map((key) => key.split(",").map(Number));
}

/**
 * Whether a row and texel's prediction is a statement about the shader alone:
 * every texel the gather reads must sit on the centre texel's own surface, so
 * the analytic colour field equals what each engine rasterized there.
 *
 * A silhouette texel is a renderer's own business — both engines cover it
 * differently — and the #1409e-0 harness deliberately gates only texels two
 * away from every edge. A four-texel gather from a gate reaches an edge
 * anyway, so the analysis stops claiming the analytic field exactly where the
 * footprint leaves the surface, and the engine-against-engine and input-exact
 * comparisons carry those texels instead. This is a statement about *which*
 * prediction applies, not a widened tolerance: the analytic prediction is
 * asserted wherever it is well defined, and nowhere else is it relaxed.
 *
 * @param {ROWS[number]} row
 * @param {number} bx
 * @param {number} by
 */
export function analyticEligible(row, bx, by) {
  const kind = sceneTexel(bx, by).kind;
  return poissonFootprint(bx, by).every(
    ([tx, ty]) => sceneTexel(tx, ty).kind === kind,
  );
}

// ---------------------------------------------------------------------------
// The row schedule
// ---------------------------------------------------------------------------

/**
 * The comparison schedule.
 *
 * `SSAOShader` varies `kernelRadius` (0.985 then 1.1918, at the same
 * `minDistance`) and `minDistance` (0.0005 then 0.012, at the same
 * `kernelRadius`); `maxDistance` stays at the module's 0.05 and the kernel and
 * `tNoise` are the fixed constants above. The two values of each pair are
 * chosen so at least one gate's occlusion count changes and every sampled
 * sample's `delta` sits at least 1e-4 from both thresholds — the check
 * re-derives that margin from the oracle rather than trusting this sentence.
 *
 * `PoissonDenoiseShader` varies `lumaPhi` (0.5 then 30) and `depthPhi` (0.02
 * then 2); `SAMPLES` stays 16, `normalPhi` 5 and `radius` 4, all the module's
 * defaults. The pairs straddle the gates' own spreads: at `(16, 15)` a tap one
 * texel up sees a luma difference of 0.5 and a plane distance of ~0.018, so the
 * narrow value suppresses it and the wide value admits it. Measured on both
 * Playwright projects, the `lumaPhi` pair moves the output by 0.199 and the
 * `depthPhi` pair by 0.205 at `box-occludes-sphere`; the check re-asserts the
 * movement per row pair rather than trusting this sentence.
 */
export const ROWS = Object.freeze([
  {
    id: "ssao-radius-small",
    module: "SSAOShader",
    uniform: "kernelRadius",
    values: [0.985, 1.1918],
    settings: { kernelRadius: 0.985, minDistance: 0.012, maxDistance: 0.05 },
  },
  {
    id: "ssao-radius-large",
    module: "SSAOShader",
    uniform: "kernelRadius",
    values: [0.985, 1.1918],
    settings: { kernelRadius: 1.1918, minDistance: 0.012, maxDistance: 0.05 },
  },
  {
    id: "ssao-min-distance-small",
    module: "SSAOShader",
    uniform: "minDistance",
    values: [0.0005, 0.012],
    settings: { kernelRadius: 0.9, minDistance: 0.0005, maxDistance: 0.05 },
  },
  {
    id: "ssao-min-distance-large",
    module: "SSAOShader",
    uniform: "minDistance",
    values: [0.0005, 0.012],
    settings: { kernelRadius: 0.9, minDistance: 0.012, maxDistance: 0.05 },
  },
  {
    id: "poisson-luma-narrow",
    module: "PoissonDenoiseShader",
    uniform: "lumaPhi",
    values: [0.5, 30],
    settings: { lumaPhi: 0.5, depthPhi: 5 },
  },
  {
    id: "poisson-luma-wide",
    module: "PoissonDenoiseShader",
    uniform: "lumaPhi",
    values: [0.5, 30],
    settings: { lumaPhi: 30, depthPhi: 5 },
  },
  {
    id: "poisson-depth-narrow",
    module: "PoissonDenoiseShader",
    uniform: "depthPhi",
    values: [0.02, 2],
    settings: { lumaPhi: 5, depthPhi: 0.02 },
  },
  {
    id: "poisson-depth-wide",
    module: "PoissonDenoiseShader",
    uniform: "depthPhi",
    values: [0.02, 2],
    settings: { lumaPhi: 5, depthPhi: 2 },
  },
]);

/**
 * The oracle for one row and texel; `null` where the shader discards or takes
 * its background arm. With `images` the prediction is input-exact (the
 * engine's own texture values); without, it is independent of both renderers.
 *
 * @param {ROWS[number]} row
 * @param {number} bx
 * @param {number} by
 * @param {SceneImages} [images]
 */
export function expected(row, bx, by, images) {
  return row.module === "SSAOShader"
    ? ssaoExpected(bx, by, row.settings, images)
    : poissonExpected(bx, by, row.settings, images);
}

// ---------------------------------------------------------------------------
// Tolerances
// ---------------------------------------------------------------------------

/**
 * The per-channel bound for a comparison against the input-exact CPU
 * prediction: four half-float write units of the predicted value, plus the
 * smallest positive half-float step. Both outputs are stored in an
 * `rgba16float` target and both shaders evaluate in float32, so the residual
 * is a handful of float32 ulps through a chain of multiplications plus one
 * half-float write — neither shader has a transcendental that could amplify
 * it. The absolute step covers a channel whose true value is exactly zero (the
 * box's and sphere's blue lanes), where `halfFloatUnit(0)` reports the
 * denormal floor and a correct float32 evaluation can still land one rounding
 * step away from it.
 */
export function tolerance(value) {
  return 4 * halfFloatUnit(value) + 2 ** -24;
}

/**
 * The bound for **fourJS against r187**: one half-float write unit plus the
 * smallest positive half-float step. A value near zero — a filtered channel
 * whose true answer is 0 — quantises to a write unit that is itself tiny, so
 * two float32 evaluations that straddle the origin differ by one such step
 * without either being wrong; `halfFloatUnit(0)` would report that step as the
 * denormal floor and leave no head-room at all.
 *
 * The Poisson rows carry a **measured engine delta** on top of this and do not
 * use it; see {@link POISSON_MEASURED_DELTA}. SSAO is bit-exact between the
 * engines on both Playwright projects, so this bound is what applies there.
 */
export function engineTolerance(value) {
  return halfFloatUnit(value) + 2 ** -24;
}

/**
 * The Poisson rows' **measured** fourJS-vs-r187 delta: **4.883e-4**, at the
 * `poisson-luma-narrow` row's `box-occludes-sphere` gate on both Playwright
 * projects.
 *
 * The cause is the gather, not the fragment: that gate's 16-tap footprint
 * covers box, sphere and background texels (`poissonFootprint` reports 25, 19
 * and 5), so several taps bilinearly interpolate the **packed view normal**
 * across a surface discontinuity. Interpolating a discontinuous normal is a
 * backend's own filtering business — WebGL 2 and WebGPU round the half-float
 * lerp differently — and `normalSimilarity` then raises the difference to
 * `normalPhi`, so a sub-texel filter difference reaches the output.
 *
 * Every gate whose footprint stays on one surface is bit-exact between the
 * engines (`box-front` at `(16, 12)`, all 51 taps on the box, compares 1.00000
 * against 1.00000). The check therefore applies {@link engineTolerance}
 * wherever {@link singleSurfaceFootprint} holds and this measured bound only
 * where the gather crosses a silhouette — it never relaxes a single-surface
 * row.
 */
export const POISSON_MEASURED_DELTA = 4.9e-4;

/** Whether one Poisson row's gather at a texel stays on that texel's surface. */
export function singleSurfaceFootprint(bx, by) {
  return analyticEligible(
    { settings: {}, module: "PoissonDenoiseShader" },
    bx,
    by,
  );
}
