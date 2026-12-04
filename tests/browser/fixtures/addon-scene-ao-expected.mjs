/**
 * Independent expected values for the #1409e-3 add-on comparison of
 * `GTAOShader` and `SAOShader` on the shared #1409e scene-input harness.
 *
 * This file imports no renderer: the two shaders are transcribed from the
 * pinned `three@0.187.0` sources (`examples/jsm/shaders/GTAOShader.js` and
 * `SAOShader.js`) into CPU functions that evaluate one harness texel from the
 * harness's depth and normal images, and the check
 * (`addon-scene-ao-check.ts`) holds both engines to the predictions.
 *
 * ## What each shader reads
 *
 * Both modules read the harness's window depth — `GTAOShader`'s `getDepth` is
 * `return textureLod(tDepth, uv.xy, 0.0).r;` and `SAOShader`'s `getDepth` is
 * `return texture2D( tDepth, screenPosition ).x;` — the red channel, **not**
 * RGBA-packed depth, so neither module needs a `DEPTH_PACKING` define. Both
 * default `PERSPECTIVE_CAMERA: 1`, matching the harness camera. `GTAOShader`
 * unprojects `(uv, depth) * 2 - 1` with `cameraProjectionMatrixInverse`;
 * `SAOShader` unprojects with the `clipW = P[2][3] * viewZ + P[3][3]` trick
 * and no final divide. The oracle reproduces both from one closed-form
 * perspective inverse.
 *
 * Both modules read the depth **per texel**: fourJS's `DEPTH_COMPONENT24`
 * attachment and the page's nearest-filtered r187 upload are unfilterable, so
 * a depth tap is one texel's value, and that value is the half-float
 * quantisation of the rendered window depth ({@link halfFloatOf}). Bilinear
 * depth blending would read depths neither engine ever sees. The normals are
 * read only at the shaded texel's own centre, where filtering is exact.
 *
 * ## The rotation noise
 *
 * `GTAOShader` rotates its horizon slices by `tNoise`: `randomVec` is
 * `noiseTexel.xyz * 2 - 1` and the tangent is `normalize(vec3(randomVec.xy, 0))`.
 * fourJS's GTAO does not sample a noise texture — `noiseAngle` in
 * `packages/render/src/poisson-sampling.ts` recomputes the same rotation
 * procedurally, quantised through the byte grid the way an unsigned-byte
 * texture decodes (`floor(cos * 127.5 + 127.5) / 127.5 - 1`). The one texture
 * whose texels fourJS's procedural field reproduces exactly is r187's own
 * `generateMagicSquareNoise()` — the 5×5 magic-square rotation whose byte
 * layout {@link noiseBytes} transcribes. That is why the fixed noise here is
 * the magic square and not an arbitrary 4×4 tile: a 4×4 tile cannot express
 * the 5-periodic field fourJS computes, so the engines could not agree at any
 * texel. `noiseTexel.w` is 255, so the shader's
 * `sampleDir.w = 0.5 + 0.5 * noiseTexel.w` is 1 and fourJS's factor-free
 * offset matches.
 *
 * `SAOShader` has no noise texture: its spiral starts at
 * `rand(vUv + randomSeed) * PI2` with `rand` from `ShaderChunk/common.glsl.js`
 * — `fract(sin(mod(dot(uv, vec2(12.9898, 78.233)), PI)) * 43758.5453)`. The
 * oracle ports that hash in float32 ({@link saoHash32}); the GPU sine is not
 * bit-reproducible on the CPU, so the SAO rows carry the measured
 * {@link SAO_HASH_DELTA} term the check documents.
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
 * The texels every AO row samples: the harness's object gates. The background
 * gate `(0, 0)` is excluded — GTAO discards when `depth >= 1.0` (clear depth)
 * and SAO discards when `centerDepth >= 1.0 - EPSILON`, so sampling the
 * harness background would not run the fragment on r187 and would not satisfy
 * the packet's "off the clear colour on both engines" bar.
 */
export const AO_TEXELS = [...GATES, ...OCCLUSION_GATES].filter(
  (gate) => gate.name !== "background",
);

// ---------------------------------------------------------------------------
// The harness camera's projection, in the r187 convention
// ---------------------------------------------------------------------------

/**
 * The harness camera's perspective projection, column-major, exactly the
 * matrix r187's `PerspectiveCamera.updateProjectionMatrix` builds for
 * fov 50°, aspect 1, near 0.1, far 20 (WebGL clip range `[-1, 1]`).
 */
function projectionMatrix() {
  const top = NEAR * Math.tan(FIELD_OF_VIEW / 2);
  const height = 2 * top;
  const width = ASPECT * height;
  const left = -width / 2;
  const right = left + width;
  const bottom = top - height;
  const x = (2 * NEAR) / (right - left);
  const y = (2 * NEAR) / (top - bottom);
  const c = -(FAR + NEAR) / (FAR - NEAR);
  const d = (-2 * FAR * NEAR) / (FAR - NEAR);
  return [x, 0, 0, 0, 0, y, 0, 0, 0, 0, c, -1, 0, 0, d, 0];
}
const PROJECTION = projectionMatrix();

/** r187 `ShaderChunk/packing.glsl.js` `perspectiveDepthToViewZ`, forward form. */
function perspectiveDepthToViewZ(depth) {
  return (NEAR * FAR) / ((FAR - NEAR) * depth - FAR);
}

/**
 * View position of a window depth at `(u, v)`, the reconstruction both
 * shaders perform. `GTAOShader` multiplies `(uv, depth) * 2 - 1` with the
 * inverse projection and divides by w; `SAOShader` pre-multiplies by
 * `clipW = P[2][3] * viewZ + P[3][3]` and skips the divide. Both reduce to
 * the closed form below (the perspective inverse's only non-zero entries are
 * the x/y scales and the `[-1, 0]` z/w column), which agrees with the matrix
 * paths to float rounding.
 */
function viewPosition(u, v, depth) {
  const viewZ = perspectiveDepthToViewZ(depth);
  return [
    ((u * 2 - 1) * -viewZ) / PROJECTION[0],
    ((v * 2 - 1) * -viewZ) / PROJECTION[5],
    viewZ,
  ];
}

/** Clip-space w of a view z under {@link PROJECTION}: `P[2][3] * z + P[3][3]`. */
function clipW(viewZ) {
  return PROJECTION[11] * viewZ + PROJECTION[15];
}

// ---------------------------------------------------------------------------
// The depth and normal sources
// ---------------------------------------------------------------------------

/** The harness scene's analytic window depth at every texel, from the ray. */
const DEPTH_IMAGE = (() => {
  const image = new Float64Array(SIZE * SIZE);
  for (let by = 0; by < SIZE; by++)
    for (let bx = 0; bx < SIZE; bx++)
      image[by * SIZE + bx] = sceneTexel(bx, by).depth;
  return image;
})();

/**
 * `halfFloatOf(value)` — the IEEE 754 binary16 round-to-nearest-even the
 * engines' half-float depth copies apply to every rendered window depth. The
 * r187 side samples that copy; fourJS samples the render's own
 * `DEPTH_COMPONENT24` attachment, whose ulp at these depths is far finer, so
 * the analytic oracle pins itself to the coarser grid and the check measures
 * the residual separately.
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

/** The depth image as the engines' half-float copies hold it. */
const DEPTH_TEXTURE_IMAGE = (() => {
  const image = new Float64Array(SIZE * SIZE);
  for (let i = 0; i < image.length; i++) image[i] = halfFloatOf(DEPTH_IMAGE[i]);
  return image;
})();

/** The harness scene's packed view normal at every texel, from the oracle ray. */
const NORMAL_IMAGE = (() => {
  const image = new Float64Array(SIZE * SIZE * 3);
  for (let by = 0; by < SIZE; by++)
    for (let bx = 0; bx < SIZE; bx++)
      image.set(sceneTexel(bx, by).normal.slice(0, 3), (by * SIZE + bx) * 3);
  return image;
})();

/**
 * One optional pair of engine-read images the page hands the oracle:
 * `depth[by * SIZE + bx]` is the texel's window depth as that engine's
 * texture holds it, and `normal` is the packed RGB triple the same way.
 * Passing them makes the prediction input-exact — the same texels the shader
 * under test reads — while the default (no argument) keeps the prediction
 * fully independent of both renderers.
 *
 * @typedef {{ depth: number[], normal: number[] }} AoImages
 */

/**
 * Nearest-texel depth read, the way both engines sample depth. With engine
 * images the texel value is the engine's own; without, it is the analytic
 * ray's depth on the half-float grid.
 */
function depthAt(u, v, images) {
  const px = Math.min(Math.max(Math.floor(u * SIZE), 0), SIZE - 1);
  const py = Math.min(Math.max(Math.floor(v * SIZE), 0), SIZE - 1);
  const image = images?.depth ?? DEPTH_TEXTURE_IMAGE;
  return image[py * SIZE + px];
}

/** The packed view normal at a texel centre, unpacked. */
function normalAt(bx, by, images) {
  const image = images?.normal ?? NORMAL_IMAGE;
  const o = (by * SIZE + bx) * 3;
  return unpackRGBToNormal([image[o], image[o + 1], image[o + 2]]);
}

// ---------------------------------------------------------------------------
// The magic-square rotation noise, transcribed
// ---------------------------------------------------------------------------

/**
 * r187 `GTAOShader.js` `generateMagicSquare(size)` — the Siamese method the
 * module uses to lay its rotation angles out.
 */
function generateMagicSquare(size) {
  const n =
    Math.floor(size) % 2 === 0 ? Math.floor(size) + 1 : Math.floor(size);
  const square = Array(n * n).fill(0);
  let i = Math.floor(n / 2);
  let j = n - 1;
  for (let num = 1; num <= n * n;) {
    if (i === -1 && j === n) {
      j = n - 2;
      i = 0;
    } else {
      if (j === n) j = 0;
      if (i < 0) i = n - 1;
    }
    if (square[i * n + j] !== 0) {
      j -= 2;
      i++;
      continue;
    } else square[i * n + j] = num++;
    j++;
    i--;
  }
  return { square, size: n };
}

let noiseCache = null;

/**
 * r187 `GTAOShader.js` `generateMagicSquareNoise()` as bytes: the 5×5
 * magic-square rotation encoded `round-free` — `data[i * 4]` is
 * `(cos * 0.5 + 0.5) * 255` truncated into a `Uint8Array`, `data[i * 4 + 2]`
 * is 127 and `data[i * 4 + 3]` is 255. The page uploads these bytes as r187's
 * `tNoise`; fourJS's procedural `noiseAngle` produces the same rotation
 * without a texture.
 */
export function noiseBytes() {
  if (noiseCache) return noiseCache;
  const { square, size } = generateMagicSquare(5);
  const data = new Uint8Array(size * size * 4);
  for (let inx = 0; inx < square.length; inx++) {
    const angle = (2 * Math.PI * square[inx]) / square.length;
    data[inx * 4] = (Math.cos(angle) * 0.5 + 0.5) * 255;
    data[inx * 4 + 1] = (Math.sin(angle) * 0.5 + 0.5) * 255;
    data[inx * 4 + 2] = 127;
    data[inx * 4 + 3] = 255;
  }
  noiseCache = { data, size };
  return noiseCache;
}

/** The noise tile's edge length in texels. */
export const NOISE_SIZE = noiseBytes().size;

/**
 * The decoded noise texel the shader reads at integer pixel `(px, py)`:
 * nearest sampling of the repeat-wrapped tile, decoded `byte / 255 * 2 - 1`.
 */
function noiseTexel(px, py) {
  const { data, size } = noiseBytes();
  const wrap = (x) => ((x % size) + size) % size;
  const index = (wrap(py) * size + wrap(px)) * 4;
  return [
    (data[index] / 255) * 2 - 1,
    (data[index + 1] / 255) * 2 - 1,
    (data[index + 2] / 255) * 2 - 1,
    (data[index + 3] / 255) * 2 - 1,
  ];
}

// ---------------------------------------------------------------------------
// Shared shader arithmetic
// ---------------------------------------------------------------------------

const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross3 = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const unit3 = (v) => {
  const length = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / length, v[1] / length, v[2] / length];
};

// ---------------------------------------------------------------------------
// GTAOShader, transcribed
// ---------------------------------------------------------------------------

/**
 * r187 `GTAOShader.js`'s fragment main for the module's default defines
 * (`SAMPLES: 16`, `NORMAL_VECTOR_TYPE: 1`, `SCREEN_SPACE_RADIUS: 0`,
 * `SCENE_CLIP_BOX: 0`, `PERSPECTIVE_CAMERA: 1`) at one harness texel, with
 * `radius` and `scale` from the row. Returns the shader's `ao` — the ambient
 * *visibility* the module outputs as `vec4(vec3(ao), 1.)` — as an RGBA
 * quadruple, or `null` where the shader discards (`depth >= 1.0` at the
 * harness centre; background is not sampled).
 *
 * @param {number} bx
 * @param {number} by
 * @param {{ radius: number, scale: number }} settings
 * @param {AoImages} [images]
 */
export function gtaoExpected(bx, by, settings, images) {
  const { radius, scale } = settings;
  const u = (bx + 0.5) / SIZE;
  const v = (by + 0.5) / SIZE;
  const depth = depthAt(u, v, images);
  if (depth >= 1) return null;
  const viewPos = viewPosition(u, v, depth);
  const viewNormal = normalAt(bx, by, images);
  const randomVec = noiseTexel(bx, by);
  const tangent = unit3([randomVec[0], randomVec[1], 0]);
  const bitangent = [-tangent[1], tangent[0], 0];
  const DIRECTIONS = 3;
  const STEPS = 6;
  const viewDir = unit3([-viewPos[0], -viewPos[1], -viewPos[2]]);
  let ao = 0;
  for (let i = 0; i < DIRECTIONS; i++) {
    const angle = (i / DIRECTIONS) * Math.PI;
    const rotated = [
      tangent[0] * Math.cos(angle) + bitangent[0] * Math.sin(angle),
      tangent[1] * Math.cos(angle) + bitangent[1] * Math.sin(angle),
      0,
    ];
    const sampleDir = unit3(rotated);
    const sliceBitangent = unit3(cross3(sampleDir, viewDir));
    const sliceTangent = cross3(sliceBitangent, viewDir);
    const alongBitangent = dot3(viewNormal, sliceBitangent);
    const normalInSlice = unit3([
      viewNormal[0] - sliceBitangent[0] * alongBitangent,
      viewNormal[1] - sliceBitangent[1] * alongBitangent,
      viewNormal[2] - sliceBitangent[2] * alongBitangent,
    ]);
    const tangentToNormalInSlice = cross3(normalInSlice, sliceBitangent);
    let cosX = dot3(viewDir, tangentToNormalInSlice);
    let cosY = dot3(viewDir, [
      -tangentToNormalInSlice[0],
      -tangentToNormalInSlice[1],
      -tangentToNormalInSlice[2],
    ]);
    for (let j = 0; j < STEPS; j++) {
      const fraction = (j + 1) / STEPS;
      for (const sign of [1, -1]) {
        const sample = [
          viewPos[0] + sign * sampleDir[0] * radius * fraction,
          viewPos[1] + sign * sampleDir[1] * radius * fraction,
          viewPos[2] + sign * sampleDir[2] * radius * fraction,
        ];
        const clip = [
          PROJECTION[0] * sample[0],
          PROJECTION[5] * sample[1],
          PROJECTION[10] * sample[2] + PROJECTION[14],
          -sample[2],
        ];
        const sampleU = (clip[0] / clip[3]) * 0.5 + 0.5;
        const sampleV = (clip[1] / clip[3]) * 0.5 + 0.5;
        const sampleDepthValue = depthAt(sampleU, sampleV, images);
        const sampleView = viewPosition(sampleU, sampleV, sampleDepthValue);
        const viewDelta = sub3(sampleView, viewPos);
        if (Math.abs(viewDelta[2]) < 1) {
          const sampleCosHorizon = dot3(viewDir, unit3(viewDelta));
          const rise = Math.max(0, (sampleCosHorizon - cosX) * (2 / (j + 2)));
          if (sign > 0) cosX += rise;
          else cosY += Math.max(0, (sampleCosHorizon - cosY) * (2 / (j + 2)));
        }
      }
    }
    const sinX = Math.sqrt(1 - cosX * cosX);
    const sinY = Math.sqrt(1 - cosY * cosY);
    const nx = dot3(normalInSlice, sliceTangent);
    const ny = dot3(normalInSlice, viewDir);
    const nxb =
      0.5 * (Math.acos(cosY) - Math.acos(cosX) + sinX * cosX - sinY * cosY);
    const nyb = 0.5 * (2 - cosX * cosX - cosY * cosY);
    ao += nx * nxb + ny * nyb;
  }
  ao = Math.min(Math.max(ao / DIRECTIONS, 0), 1);
  const value = Math.pow(ao, scale);
  return [value, value, value, 1];
}

// ---------------------------------------------------------------------------
// SAOShader, transcribed
// ---------------------------------------------------------------------------

/**
 * r187 `ShaderChunk/common.glsl.js`'s `rand` as a float32 port — the hash
 * `SAOShader.js` seeds its spiral with, `fract(sin(mod(dt, PI)) * 43758.5453)`
 * over `dt = dot(uv + seed, vec2(12.9898, 78.233))`. Every step rounds through
 * `Math.fround` because the GPU evaluates the chain in float32.
 */
export function saoHash32(u, v, seed) {
  const f32 = Math.fround;
  const dt = f32(
    f32(u * f32(12.9898)) +
      f32(v * f32(78.233)) +
      f32(seed * f32(12.9898)) +
      f32(seed * f32(78.233)),
  );
  const pi = f32(Math.PI);
  const sn = dt - Math.floor(dt / pi) * pi;
  return f32(f32(Math.sin(sn) * f32(43758.5453)) % 1);
}

/**
 * r187 `SAOShader.js`'s fragment main for the module's default defines
 * (`NUM_SAMPLES: 7`, `NUM_RINGS: 4`, `DIFFUSE_TEXTURE: 0`,
 * `PERSPECTIVE_CAMERA: 1`) at one harness texel. The uniform sweep varies
 * `kernelRadius`, `scale` and `randomSeed`; `intensity`, `bias` and
 * `minResolution` stay at the module defaults. Returns
 * `getDefaultColor(vUv) * (1 - occlusion)` — the module multiplies
 * `vec4(1.0)`'s RGB — or `null` where the shader discards.
 *
 * @param {number} bx
 * @param {number} by
 * @param {{ kernelRadius: number, scale: number, randomSeed: number }} settings
 * @param {AoImages} [images]
 */
export function saoExpected(bx, by, settings, images) {
  const { kernelRadius, scale, randomSeed } = settings;
  const angle0 =
    saoHash32((bx + 0.5) / SIZE, (by + 0.5) / SIZE, randomSeed) * Math.PI * 2;
  return saoAtAngle(bx, by, settings, angle0, images);
}

/**
 * r187 `SAOShader.js`'s fragment main with the spiral start `angle0` supplied
 * **instead of** `rand( vUv + randomSeed ) * PI2`. {@link saoExpected} is this
 * function with the hash's own angle; the check uses the free parameter to
 * fit the one quantity neither engine can reproduce and then require that the
 * fitted angle explain a row group's other rows (see
 * {@link SAO_SEED_GROUPS}).
 *
 * @param {number} bx
 * @param {number} by
 * @param {{ kernelRadius: number, scale: number }} settings
 * @param {number} angle0 spiral start, radians
 * @param {AoImages} [images]
 */
export function saoAtAngle(bx, by, settings, angle0, images) {
  const { kernelRadius, scale } = settings;
  const intensity = 0.1;
  const bias = 0.5;
  const minResolution = 0;
  const u = (bx + 0.5) / SIZE;
  const v = (by + 0.5) / SIZE;
  const centerDepth = depthAt(u, v, images);
  if (centerDepth >= 1 - 1e-6) return null;
  const centerViewZ = perspectiveDepthToViewZ(centerDepth);
  const w = clipW(centerViewZ);
  const centerViewPosition = [
    ((u - 0.5) * 2 * w) / PROJECTION[0],
    ((v - 0.5) * 2 * w) / PROJECTION[5],
    centerViewZ,
  ];
  const centerViewNormal = normalAt(bx, by, images);
  const scaleDividedByCameraFar = scale / FAR;
  const minResolutionMultipliedByCameraFar = minResolution * FAR;
  const angleStep = (Math.PI * 2 * 4) / 7;
  let angle = angle0;
  const stepU = kernelRadius / 7 / SIZE;
  let radiusU = stepU;
  let radiusV = stepU;
  let occlusionSum = 0;
  let weightSum = 0;
  for (let i = 0; i < 7; i++) {
    const sampleU = u + Math.cos(angle) * radiusU;
    const sampleV = v + Math.sin(angle) * radiusV;
    radiusU += stepU;
    radiusV += stepU;
    angle += angleStep;
    const sampleDepthValue = depthAt(sampleU, sampleV, images);
    if (sampleDepthValue >= 1 - 1e-6) continue;
    const sampleViewZ = perspectiveDepthToViewZ(sampleDepthValue);
    const sampleW = clipW(sampleViewZ);
    const sampleViewPosition = [
      ((sampleU - 0.5) * 2 * sampleW) / PROJECTION[0],
      ((sampleV - 0.5) * 2 * sampleW) / PROJECTION[5],
      sampleViewZ,
    ];
    const viewDelta = sub3(sampleViewPosition, centerViewPosition);
    const viewDistance = Math.hypot(viewDelta[0], viewDelta[1], viewDelta[2]);
    const scaledScreenDistance = scaleDividedByCameraFar * viewDistance;
    const occlusion =
      Math.max(
        0,
        (dot3(centerViewNormal, viewDelta) -
          minResolutionMultipliedByCameraFar) /
          scaledScreenDistance -
          bias,
      ) /
      (1 + scaledScreenDistance * scaledScreenDistance);
    occlusionSum += occlusion;
    weightSum += 1;
  }
  if (weightSum === 0) return null;
  const ambientOcclusion = occlusionSum * (intensity / weightSum);
  const visible = 1 - ambientOcclusion;
  return [visible, visible, visible, 1];
}

// ---------------------------------------------------------------------------
// The row schedule
// ---------------------------------------------------------------------------

/**
 * The comparison schedule. `GTAOShader` varies `radius` and `scale` over a
 * 2×2 grid around the module defaults; `SAOShader` varies `randomSeed` (the
 * plan's seed 0 / seed 1 pair), `kernelRadius` (SAO's radius uniform) and
 * `scale`. `intensity`, `bias` and `minResolution` stay at the module
 * defaults on every SAO row; every GTAO define stays at the module default.
 */
export const AO_ROWS = [
  {
    id: "gtao-radius-half",
    module: "GTAOShader",
    uniform: "radius",
    values: [0.125, 0.25],
    settings: { radius: 0.125, scale: 1 },
  },
  {
    id: "gtao-radius-default",
    module: "GTAOShader",
    uniform: "radius",
    values: [0.125, 0.25],
    settings: { radius: 0.25, scale: 1 },
  },
  {
    id: "gtao-radius-half-scale-double",
    module: "GTAOShader",
    uniform: "radius",
    values: [0.125, 0.25],
    settings: { radius: 0.125, scale: 2 },
  },
  {
    id: "gtao-scale-default",
    module: "GTAOShader",
    uniform: "scale",
    values: [1, 2],
    settings: { radius: 0.25, scale: 1 },
  },
  {
    id: "gtao-scale-double",
    module: "GTAOShader",
    uniform: "scale",
    values: [1, 2],
    settings: { radius: 0.25, scale: 2 },
  },
  {
    id: "sao-seed-zero",
    module: "SAOShader",
    uniform: "randomSeed",
    values: [0, 1],
    settings: { kernelRadius: 8, scale: 1, randomSeed: 0 },
  },
  {
    id: "sao-seed-one",
    module: "SAOShader",
    uniform: "randomSeed",
    values: [0, 1],
    settings: { kernelRadius: 8, scale: 1, randomSeed: 1 },
  },
  {
    id: "sao-radius-small",
    module: "SAOShader",
    uniform: "kernelRadius",
    values: [3, 16],
    settings: { kernelRadius: 3, scale: 1, randomSeed: 0 },
  },
  {
    id: "sao-radius-large",
    module: "SAOShader",
    uniform: "kernelRadius",
    values: [3, 16],
    settings: { kernelRadius: 16, scale: 1, randomSeed: 0 },
  },
  {
    id: "sao-scale-half",
    module: "SAOShader",
    uniform: "scale",
    values: [0.5, 1.5],
    settings: { kernelRadius: 8, scale: 0.5, randomSeed: 0 },
  },
  {
    id: "sao-scale-one-and-half",
    module: "SAOShader",
    uniform: "scale",
    values: [0.5, 1.5],
    settings: { kernelRadius: 8, scale: 1.5, randomSeed: 0 },
  },
];

/**
 * The oracle for one row and texel; `null` where the shader discards. With
 * `images` the prediction is input-exact (the engine's own texture values);
 * without, it is fully independent of both renderers.
 *
 * @param {AO_ROWS[number]} row
 * @param {number} bx
 * @param {number} by
 * @param {AoImages} [images]
 */
export function aoExpected(row, bx, by, images) {
  if (row.module === "GTAOShader")
    return gtaoExpected(bx, by, row.settings, images);
  return saoExpected(bx, by, row.settings, images);
}

// ---------------------------------------------------------------------------
// Tolerances
// ---------------------------------------------------------------------------

/**
 * The per-channel bound for a value compared against the **input-exact** CPU
 * prediction of the r187 side: eight half-float write units of the predicted
 * value. This covers the engines' float32 evaluation of arithmetic the oracle
 * runs in float64 — transcendental ulps through `acos` near the clamped
 * horizons dominate. Measured on both Playwright projects the **r187** GTAO
 * rows' worst **r187-vs-input-exact** error is 2.3e-4, far inside the bound.
 * fourJS GTAO rows use {@link GTAO_MEASURED_DELTA} against input-exact
 * predictions (0.0149 worst — the 24-bit depth staircase). Feeding fourJS
 * the harness half-float copy does not tighten that on both backends. SAO
 * rows cannot use this bound (the spiral hash below).
 */
export function aoTolerance(value) {
  return 8 * halfFloatUnit(value);
}

/**
 * The bound for the **hash-free** SAO reconstruction below: ten half-float
 * write units of the predicted value (1.2e-2 at the darkest gate). The
 * reconstruction evaluates the transcribed `SAOShader.js` body in float64 and
 * the engines evaluate it in float32, so the residual is a handful of ulps of
 * arithmetic — measured 2.2e-4 worst on both Playwright projects, fifty times
 * inside this bound. It is *not* a delta: an engine that does not run this
 * arithmetic at all misses it by 3.7e-3 to 1.3e-2 (see
 * {@link SAO_MEASURED_DELTA}'s note), so the bound is the smallest one that
 * separates float32 rounding from a wrong formula.
 */
export function saoReconstructionTolerance(value) {
  return 10 * halfFloatUnit(value);
}

/**
 * The measured worst fourJS-vs-r187 **engine-against-engine** SAO delta —
 * 0.3052 at the `sao-radius-small` row's box-top gate — is a property of two
 * quantities this comparison cannot reproduce numerically:
 *
 * 1. the spiral start `float angle = rand( vUv + randomSeed ) * PI2;`, whose
 *    `rand` is `fract( sin( mod( dot( uv, vec2( 12.9898, 78.233 ) ), PI ) ) *
 *    43758.5453 )` — a GPU sine inside a `fract` of a 4e4-magnitude product,
 *    which no CPU and no two GPU vendors evaluate to the same float32; and
 * 2. `getOcclusion`'s division by `scaledScreenDistance`, which turns a
 *    sub-half-ulp depth difference into an O(1) occlusion difference.
 *
 * Sweeping the unknown angle over `[0, 2π)` shows the per-texel output spans
 * up to 0.54 of the output range, so **no bound below ~0.31 can hold two
 * independent angle draws**, and a bound above it holds any angle draw at all
 * — including one a broken implementation happens to produce. That makes a
 * per-texel SAO comparison vacuous, which is why {@link saoAngleAt} exists:
 * the check instead fits the one unknown (the spiral start) per texel on one
 * row of a seed group and requires the *same* angle to reproduce the group's
 * other rows on that engine's own depth image. The fit is insensitive to the
 * absolute hash value and fails when a uniform, depth source or occlusion
 * formula moves.
 */
export function saoAngleAt(bx, by, seed) {
  const u = (bx + 0.5) / SIZE;
  const v = (by + 0.5) / SIZE;
  return saoHash32(u, v, seed) * Math.PI * 2;
}

/** Worst r187 GTAO row vs its input-exact CPU prediction (both projects). */
export const GTAO_R187_INPUT_EXACT_WORST = 2.3e-4;

/**
 * Worst fourJS GTAO row vs its input-exact CPU prediction (both projects):
 * **0.0149** at `gtao-scale-double` box-front — the oracle fed fourJS's own
 * 24-bit sampled depths. Wiring the harness half-float copy into fourJS
 * instead does not reduce the engine-against-engine worst on Chromium and
 * collapses the radius row pair there.
 */
export const GTAO_FOURJS_INPUT_EXACT_WORST = 0.0149;

/**
 * The measured worst GTAO delta — engine against engine, fourJS against either
 * CPU prediction, or r187 against the analytic CPU — across both Playwright
 * projects and every GTAO row: **0.0149** worst fourJS-vs-input-exact at
 * `gtao-scale-double` box-front; **0.0151** engine-against-engine at the same
 * texel. The cause is how each engine's pass reads depth, not a harness
 * texture the comparison forgot to share: fourJS GTAO samples the render's
 * `DEPTH_COMPONENT24` attachment; r187 `getDepth` samples the harness
 * half-float window-depth copy. Binding that copy as fourJS `depthTexture`
 * is supported (same optional input as Bokeh/DLB) but on Chromium SwiftShader
 * the engine-against-engine worst stays 0.0151 and the radius pair stops
 * moving, so the comparison keeps the production attachment path.
 */
export const GTAO_MEASURED_DELTA = 0.016;

/**
 * The measured worst SAO delta, any comparison class (engine against engine,
 * either engine against either CPU prediction), across both Playwright
 * projects and every SAO row: **0.3052**, at the `sao-radius-small` row's
 * box-top gate. Two causes, both quoted from the pinned sources:
 *
 * 1. the spiral start `float angle = rand( vUv + randomSeed ) * PI2;` where
 *    `rand` (ShaderChunk/common.glsl.js) is
 *    `fract(sin(mod(dot(uv, vec2(12.9898, 78.233)), PI)) * 43758.5453)` — the
 *    GPU sine is not bit-reproducible on the CPU, so the float32 port
 *    {@link saoHash32} starts a different spiral than the engine's;
 * 2. `getOcclusion` divides `(dot(centerViewNormal, viewDelta) − …)` by
 *    `scaledScreenDistance = scale / cameraFar * viewDistance`, and on
 *    near-flat geometry a same-surface sample's `dot` hinges on whether the
 *    sample's texel read kept the centre's depth or stepped one quantisation
 *    rung — a sub-half-ulp difference that the division amplifies to O(1) per
 *    sample. fourJS's 24-bit attachment and r187's half-float copy place
 *    those rungs differently, so the two engines' own spirals already
 *    disagree (worst 0.19, `sao-seed-one` box-front).
 *
 * The rows stay in the schedule (the plan keeps the seed-1 row as a measured,
 * documented delta), the uniforms provably move the picture, and the values
 * stay inside this envelope on every project.
 */
export const SAO_MEASURED_DELTA = 0.31;

/**
 * The SAO rows grouped by the one value their spiral start depends on:
 * `randomSeed`. Every row sharing a seed shares **one** unknown angle per
 * texel — `rand( vUv + randomSeed )` does not vary with `kernelRadius` or
 * `scale` — so one fit must reproduce the whole group. The check uses that to
 * turn an unfalsifiable 0.31 envelope into two tight, independent tests; see
 * {@link saoReconstructionTolerance} and {@link saoAngleAt}.
 */
export const SAO_SEED_GROUPS = Array.from(
  new Set(
    AO_ROWS.filter((row) => row.module === "SAOShader").map(
      (row) => row.settings.randomSeed,
    ),
  ),
).map((seed) => ({
  seed,
  rows: AO_ROWS.filter(
    (row) => row.module === "SAOShader" && row.settings.randomSeed === seed,
  ),
}));
