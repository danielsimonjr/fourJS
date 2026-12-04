/**
 * Independent expected values for `HalftoneShader` and `VelocityShader`
 * (#1409e-6), the screen-effect and motion pair of the scene-input add-on
 * packets.
 *
 * This file imports no renderer and no fourJS package. Its only import is the
 * shared #1409e-0 scene contract (`addon-scene-inputs-expected.mjs`): the
 * 32×32 box-and-sphere harness, its camera pose, its texel oracle and its
 * half-float write unit. Neither the scene nor the camera is rebuilt here.
 *
 * ## `HalftoneShader` (`three/addons/shaders/HalftoneShader.js`)
 *
 * A screen effect over the harness colour image: three rotated grids (one per
 * RGB channel) are rebuilt around each fragment, every cell corner is sampled
 * with a nine-tap disc, and each corner contributes a fraction of its ink
 * radius. The port below is the pinned module's `main()`, `getReferenceCell()`,
 * `getDotColour()`, `getSample()` and `distanceToDotRadius()` for the `DOT`
 * shape, in the module's own order.
 *
 * Three facts decide the schedule:
 *
 * - The module's `rand()` is `fract(sin(dot(seed, vec2(12.9898, 78.233))) *
 *   43758.5453)` in **float32**, and every `sin`/`cos` of a uniform is
 *   SwiftShader's order-5 polynomial ({@link swiftShaderSin}), not host libm.
 *   It is called when `scatter != 0` (to displace a cell corner) and inside
 *   `getSample()` (to start the nine-tap disc). Each row samples texels where
 *   **every** texel its twenty-seven taps can reach lies on one uniform
 *   colour: a disc over nine identical texels is that texel whatever angle
 *   the hash picks, so the hash cancels and the row is the screen arithmetic
 *   alone. {@link halftoneUniformFootprint} states that condition and the
 *   check asserts it on each engine's own image.
 * - Linear rows keep `blending` at 1 so `blendColour()` reduces to the
 *   screened value (`blend(a, b, 1.0 - 1.0) = a`). The `blending` pair also
 *   draws 0.5, and the `blendingMode` rows use multiply/add at blending 1 and
 *   lighter/darker at 0.5, matching r187's `BLENDING_*` ints 2–5.
 * - Each row samples its own four texels rather than a shared set: a cell grid
 *   that shows a fractional screen on the background does not also show one on
 *   the box at the same spacing, and a shared set would force a row to a flat
 *   fill to make the others work.
 *
 * ## `VelocityShader` is not a screen filter
 *
 * Its three uniforms are `modelMatrixPrev`, `currentProjectionViewMatrix` and
 * `previousProjectionViewMatrix`, and its *vertex* stage builds
 * `clipPositionCurrent = currentProjectionViewMatrix * modelMatrix * position`
 * and `clipPositionPrevious = previousProjectionViewMatrix * modelMatrixPrev *
 * position`. The fragment divides each by its own `w`, takes
 * `vel = (ndcCurrent - ndcPrevious) * 0.5 * 0.5 + 0.5`, and stores it with two
 * calls to `packDepthToRG` — `vec4(v1.x, v1.y, v2.x, v2.y)` where
 * `v1 = packDepthToRG(vel.x)`.
 *
 * Interpolating a clip position is exact: `clip` is linear in the object-space
 * position and the rasteriser's perspective-correct interpolation recovers the
 * clip position of the surface point under the fragment, so the decoded
 * fragment value is the **NDC delta of the box surface point the pixel's ray
 * hits** — the one moving vertex per texel. {@link velocityDelta} computes it
 * from the harness ray, the harness camera pose and the two published matrices.
 *
 * ## Readback order
 *
 * `bx`/`by` address a texel in the harness oracle's order: row 0 is the
 * **bottom** row, as in `addon-scene-inputs-expected.mjs` and every merged
 * film/blur/add-on oracle.
 */

import {
  ASPECT,
  CLEAR,
  EYE,
  FAR,
  FIELD_OF_VIEW,
  NEAR,
  SIZE,
  cameraPose,
  halfFloatUnit,
  sceneTexel,
} from "./addon-scene-inputs-expected.mjs";

export { CLEAR, EYE, FAR, FIELD_OF_VIEW, NEAR, SIZE, halfFloatUnit };

/** Half extents of the harness's axis-aligned unit box. */
const BOX_HALF = 0.5;

// ---------------------------------------------------------------------------
// The camera, from the harness pose
// ---------------------------------------------------------------------------

/** The harness camera's quaternion, `[x, y, z, w]`, written once. */
const QUATERNION = Object.freeze(cameraPose().quaternion);

/**
 * Rotates a vector by a unit quaternion, `v' = v + 2w(q × v) + 2q × (q × v)`.
 * Used only to move between the harness camera's view space and world space;
 * the harness exports its pose, not its basis, so this is the arithmetic that
 * turns one into the other.
 */
function rotate([x, y, z, w], v) {
  const cx = y * v[2] - z * v[1];
  const cy = z * v[0] - x * v[2];
  const cz = x * v[1] - y * v[0];
  const ccx = y * cz - z * cy;
  const ccy = z * cx - x * cz;
  const ccz = x * cy - y * cx;
  return [
    v[0] + 2 * (w * cx + ccx),
    v[1] + 2 * (w * cy + ccy),
    v[2] + 2 * (w * cz + ccz),
  ];
}

/**
 * A world point in the view space of a camera at `eye` with the harness
 * rotation — `[dot(p − eye, X), dot(p − eye, Y), dot(p − eye, Z)]`, the same
 * triple the harness's exported `toView` returns at `EYE` (asserted by the
 * package test).
 */
export function worldToView(point, eye = EYE) {
  return rotate(
    [-QUATERNION[0], -QUATERNION[1], -QUATERNION[2], QUATERNION[3]],
    [point[0] - eye[0], point[1] - eye[1], point[2] - eye[2]],
  );
}

/** The harness camera's `tan(fov / 2)`, vertical. */
export const TAN_HALF_FOV = Math.tan(FIELD_OF_VIEW / 2);

/**
 * The NDC of a world point seen by a camera at `eye` with the harness
 * rotation and projection, `[x, y]`.
 */
function projectNdc(point, eye = EYE) {
  const [x, y, z] = worldToView(point, eye);
  const w = -z;
  return [x / (w * TAN_HALF_FOV * ASPECT), y / (w * TAN_HALF_FOV)];
}

/** The world-space direction of a texel-centre ray from a camera at `eye`. */
function texelRay(bx, by, eye = EYE) {
  const ndcX = (2 * (bx + 0.5)) / SIZE - 1;
  const ndcY = (2 * (by + 0.5)) / SIZE - 1;
  const length = Math.hypot(
    ndcX * TAN_HALF_FOV * ASPECT,
    ndcY * TAN_HALF_FOV,
    1,
  );
  return rotate(QUATERNION, [
    (ndcX * TAN_HALF_FOV * ASPECT) / length,
    (ndcY * TAN_HALF_FOV) / length,
    -1 / length,
  ]);
}

// ---------------------------------------------------------------------------
// The harness box, hit by a texel ray
// ---------------------------------------------------------------------------

/**
 * The harness box's surface point under one texel's centre ray: the slab test
 * against the axis-aligned unit box at the origin, the same surface the harness
 * oracle's `sceneTexel` names. Returns `null` when the ray misses.
 */
function boxSurface(bx, by) {
  const direction = texelRay(bx, by);
  let entry = -Infinity;
  let exit = Infinity;
  let axis = -1;
  for (let a = 0; a < 3; a++) {
    if (Math.abs(direction[a]) < 1e-12) {
      if (EYE[a] < -BOX_HALF || EYE[a] > BOX_HALF) return null;
      continue;
    }
    const near = (-BOX_HALF - EYE[a]) / direction[a];
    const far = (BOX_HALF - EYE[a]) / direction[a];
    const low = Math.min(near, far);
    if (low > entry) {
      entry = low;
      axis = a;
    }
    exit = Math.min(exit, Math.max(near, far));
  }
  if (axis < 0 || entry < 0 || entry > exit) return null;
  return {
    point: EYE.map((value, index) => value + direction[index] * entry),
    distance: entry,
    axis,
  };
}

/** The harness box's material colour, as both engines draw it. */
const BOX_COLOUR = [1, 0, 0];

// ---------------------------------------------------------------------------
// HalftoneShader
// ---------------------------------------------------------------------------

const PI2 = 6.28318531;

/** GLSL `fract`. */
const fract = (value) => value - Math.floor(value);

/** GLSL `mod(x, y)` — floor-based, not a remainder. */
const glslMod = (value, period) => value - period * Math.floor(value / period);

/**
 * SwiftShader's runtime `sin`/`cos` (`src/Pipeline/ShaderCore.cpp`).
 *
 * Playwright pins ANGLE and Dawn to SwiftShader. A GLSL `cos(literal)` is
 * constant-folded with host libm, but `cos`/`sin` of a **uniform** — the
 * grid angle, the scatter angle, the disc angle, and `rand`'s `sin(dot)` —
 * run this order-5 polynomial of `sin(2πx)` on `[-1/4, 1/4]`, in float32,
 * after the same range reduction. At `rotateB = π/4` it returns
 * `0.707151353` where libm returns `0.707106769`. That `4.46e-5` normal
 * error moves the line-shape grid phase by `0.00287` texels, and the two
 * corners that sit in `|rad − dist| / aa` turn it into `0.00459` of
 * coverage — the whole of the old `4.612e-3` gap. Isolated highp of the
 * line branch matched libm only because that probe folded the angle.
 */
const SWIFT_SQRT3 = Math.fround(Math.sqrt(3));
const SWIFT_SIN_A = Math.fround((36288 - 20736 * SWIFT_SQRT3) / 5);
const SWIFT_SIN_B = Math.fround(288 * SWIFT_SQRT3 - 540);
const SWIFT_SIN_C = Math.fround((47 - 9 * SWIFT_SQRT3) / 5);
const SWIFT_QUARTER = Math.fround(0.25);
const SWIFT_INV_TAU = Math.fround(
  1 / Math.fround(2 * Math.fround(3.1415926535)),
);

function swiftRound(value) {
  const rounded = Math.fround(value);
  const floor = Math.floor(rounded);
  const fraction = rounded - floor;
  if (fraction > 0.5) return floor + 1;
  if (fraction < 0.5) return floor;
  return floor % 2 === 0 ? floor : floor + 1;
}

function swiftSin5(x) {
  const f = Math.fround;
  const reduced = f(x);
  const square = f(reduced * reduced);
  return f(
    f(f(f(SWIFT_SIN_A * square) + SWIFT_SIN_B) * square + SWIFT_SIN_C) *
      reduced,
  );
}

/** SwiftShader `Sin`: range-reduce then {@link swiftSin5}. */
export function swiftShaderSin(angle) {
  const f = Math.fround;
  const scaled = f(f(f(angle) * f(-SWIFT_INV_TAU)) + SWIFT_QUARTER);
  const z = f(SWIFT_QUARTER - Math.abs(f(scaled - f(swiftRound(scaled)))));
  return swiftSin5(z);
}

/** SwiftShader `Cos`: the same polynomial, phase-shifted by a quarter turn. */
export function swiftShaderCos(angle) {
  const f = Math.fround;
  const scaled = f(f(angle) * SWIFT_INV_TAU);
  const z = f(SWIFT_QUARTER - Math.abs(f(scaled - f(swiftRound(scaled)))));
  return swiftSin5(z);
}

/**
 * r187 `HalftoneShader.js`'s `rand()`, ported in float32 with SwiftShader's
 * `sin`: `fract(sin(dot(seed.xy, vec2(12.9898, 78.233))) * 43758.5453)`.
 */
export function halftoneRand(seed) {
  const f = Math.fround;
  const dot = f(f(f(seed[0]) * f(12.9898)) + f(f(seed[1]) * f(78.233)));
  return fract(f(f(swiftShaderSin(dot)) * f(43758.5453)));
}

/** The clear colour quantised as the harness RGBA8 colour target stores it. */
const CLEAR_BYTES = CLEAR.map((value) => Math.round(value * 255));

/**
 * The harness colour image's RGBA bytes at one texel, as the analytic scene
 * draws it: the object colour where the texel centre ray hits the box or the
 * sphere, the clear colour where it hits nothing. The page supplies the
 * engines' own bytes; this is the analytic reference the check gates them to at
 * the harness's own gate texels.
 */
export function analyticColourBytes(bx, by) {
  const texel = sceneTexel(bx, by);
  const colour =
    texel.kind === "box"
      ? BOX_COLOUR
      : texel.kind === "sphere"
        ? [0, 1, 0]
        : CLEAR.slice(0, 3);
  return [
    ...colour.map((value) => Math.round(value * 255)),
    Math.round(CLEAR[3] * 255),
  ];
}

/**
 * A bilinear sample of an RGBA byte image at a continuous **texel** coordinate
 * (`(0.5, 0.5)` is the centre of texel `(0, 0)`), clamp-to-edge — exactly what
 * the module's `texture2D(tDiffuse, point / vec2(width, height))` performs on a
 * non-repeating linear-filtered texture, because `point` is already in texel
 * units and one uv unit is `SIZE` texels.
 */
function sampleImage(bytes, x, y) {
  const fx = x - 0.5;
  const fy = y - 0.5;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;
  const at = (bx, by) => {
    const cx = Math.min(SIZE - 1, Math.max(0, bx));
    const cy = Math.min(SIZE - 1, Math.max(0, by));
    const offset = 4 * (cy * SIZE + cx);
    return [
      bytes[offset] / 255,
      bytes[offset + 1] / 255,
      bytes[offset + 2] / 255,
      bytes[offset + 3] / 255,
    ];
  };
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

/** The four bilinear texels a sample at `(x, y)` mixes, clamped into the image. */
function bilinearFootprint(x, y) {
  const x0 = Math.floor(x - 0.5);
  const y0 = Math.floor(y - 0.5);
  return [
    [x0, y0],
    [x0 + 1, y0],
    [x0, y0 + 1],
    [x0 + 1, y0 + 1],
  ].map(([bx, by]) => [
    Math.min(SIZE - 1, Math.max(0, bx)),
    Math.min(SIZE - 1, Math.max(0, by)),
  ]);
}

/**
 * `HalftoneShader.js`'s `getReferenceCell()`: the containing grid cell for a
 * fragment at `p`, with the four corner positions `p1..p4` the cell contributes
 * and the grid normal `n = vec2(cos(grid_angle), sin(grid_angle))`.
 */
function referenceCell(p, gridAngle, step, scatter) {
  const normal = [swiftShaderCos(gridAngle), swiftShaderSin(gridAngle)];
  const threshold = step * 0.5;
  const dotNormal = normal[0] * p[0] + normal[1] * p[1];
  const dotLine = -normal[1] * p[0] + normal[0] * p[1];
  const offset = [normal[0] * dotNormal, normal[1] * dotNormal];
  const offsetNormal = glslMod(Math.hypot(offset[0], offset[1]), step);
  const normalDir = dotNormal < 0 ? 1 : -1;
  const normalScale =
    (offsetNormal < threshold ? -offsetNormal : step - offsetNormal) *
    normalDir;
  const offsetLine = glslMod(
    Math.hypot(p[0] - offset[0], p[1] - offset[1]),
    step,
  );
  const lineDir = dotLine < 0 ? 1 : -1;
  const lineScale =
    (offsetLine < threshold ? -offsetLine : step - offsetLine) * lineDir;

  let p1x = p[0] - normal[0] * normalScale + normal[1] * lineScale;
  let p1y = p[1] - normal[1] * normalScale - normal[0] * lineScale;
  if (scatter !== 0) {
    const magnitude = scatter * threshold * 0.5;
    const angle = halftoneRand([Math.floor(p1x), Math.floor(p1y)]) * PI2;
    p1x += swiftShaderCos(angle) * magnitude;
    p1y += swiftShaderSin(angle) * magnitude;
  }
  const normalStep = normalDir * (offsetNormal < threshold ? step : -step);
  const lineStep = lineDir * (offsetLine < threshold ? step : -step);
  return {
    normal,
    corners: [
      [p1x, p1y],
      [p1x - normal[0] * normalStep, p1y - normal[1] * normalStep],
      [p1x + normal[1] * lineStep, p1y - normal[0] * lineStep],
      [
        p1x - normal[0] * normalStep + normal[1] * lineStep,
        p1y - normal[1] * normalStep - normal[0] * lineStep,
      ],
    ],
  };
}

/**
 * `HalftoneShader.js`'s `getSample()`: the nine-tap disc around one cell
 * corner, `radius * 0.66` out at eight evenly spaced angles starting from the
 * corner's own `rand()` angle, averaged with the centre tap.
 */
function cellSample(bytes, point, radius) {
  const sum = sampleImage(bytes, point[0], point[1]);
  const base = halftoneRand([Math.floor(point[0]), Math.floor(point[1])]) * PI2;
  const stepAngle = PI2 / 8;
  const distance = radius * 0.66;
  for (let index = 0; index < 8; index++) {
    const angle = base + stepAngle * index;
    const tap = sampleImage(
      bytes,
      point[0] + swiftShaderCos(angle) * distance,
      point[1] + swiftShaderSin(angle) * distance,
    );
    for (let channel = 0; channel < 4; channel++) sum[channel] += tap[channel];
  }
  return sum.map((value) => value / 9);
}

/**
 * Every point `HalftoneShader.js` samples for one fragment: the four cell
 * corners and each corner's nine-tap disc. The check enumerates the bilinear
 * texels of these points to prove the harness colour it gates is the colour the
 * row actually reads.
 */
function halftoneFootprintPoints(bx, by, settings) {
  const p = [bx + 0.5, by + 0.5];
  const points = [];
  for (let channel = 0; channel < 3; channel++) {
    const { corners } = referenceCell(
      p,
      settings.rotations[channel],
      settings.radius,
      settings.scatter ?? 0,
    );
    for (const corner of corners) {
      points.push(corner);
      const base =
        halftoneRand([Math.floor(corner[0]), Math.floor(corner[1])]) * PI2;
      const distance = settings.radius * 0.66;
      for (let index = 0; index < 8; index++) {
        const angle = base + (PI2 / 8) * index;
        points.push([
          corner[0] + swiftShaderCos(angle) * distance,
          corner[1] + swiftShaderSin(angle) * distance,
        ]);
      }
    }
  }
  return points;
}

/**
 * `HalftoneShader.js`'s `distanceToDotRadius()`, per shape, as CPU arithmetic:
 * `rad` is the sampled channel ink and `rad_max` the row's `radius`; the dot
 * scales it by `pow(|rad|, 1.125)`, the ellipse also warps the distance, the
 * line measures along the grid normal, and the square and diamond widen `rad`
 * by the fragment's angular position. Returns `rad - dist`.
 */
function distanceToDotRadius(channel, coord, normal, p, angle, radMax, shape) {
  let dist = Math.hypot(coord[0] - p[0], coord[1] - p[1]);
  let rad = channel;
  if (shape === "ellipse") {
    rad = Math.pow(Math.abs(rad), 1.125) * radMax;
    if (dist !== 0) {
      const dotP = Math.abs(
        ((p[0] - coord[0]) / dist) * normal[0] +
          ((p[1] - coord[1]) / dist) * normal[1],
      );
      dist = dist * (1 - 0.20710678) + dotP * dist * 0.41421356;
    }
  } else if (shape === "line") {
    rad = Math.pow(Math.abs(rad), 1.5) * radMax;
    const dotP = (p[0] - coord[0]) * normal[0] + (p[1] - coord[1]) * normal[1];
    dist = Math.hypot(normal[0] * dotP, normal[1] * dotP);
  } else if (shape === "square" || shape === "diamond") {
    let theta = Math.atan2(p[1] - coord[1], p[0] - coord[0]) - angle;
    if (shape === "diamond") theta -= Math.PI / 4;
    const sinT = Math.abs(swiftShaderSin(theta));
    const cosT = Math.abs(swiftShaderCos(theta));
    rad = Math.pow(Math.abs(rad), 1.4);
    rad = radMax * (rad + (sinT > cosT ? rad - sinT * rad : rad - cosT * rad));
  } else {
    rad = Math.pow(Math.abs(rad), 1.125) * radMax;
  }
  return rad - dist;
}

/**
 * `HalftoneShader.js`'s `blendColour()` per `blendingMode`, as CPU arithmetic:
 * `blend(a, b, t) = a * (1 - t) + b * t`, with the module passing
 * `1.0 - blending` as `t` in the `LINEAR` mode and `blending` itself in the
 * other four.
 */
function blendColour(a, b, blendingMode, blending) {
  const blend = (x, y, t) => x * (1 - t) + y * t;
  if (blendingMode === "add") return blend(a, Math.min(1, a + b), blending);
  if (blendingMode === "multiply")
    return blend(a, Math.max(0, a * b), blending);
  if (blendingMode === "lighter") return blend(a, Math.max(a, b), blending);
  if (blendingMode === "darker") return blend(a, Math.min(a, b), blending);
  return blend(a, b, 1 - blending);
}

/**
 * `HalftoneShader.js`'s fragment for one texel, in the module's own order, for
 * the row's `shape` (default the module's `DOT`), `blendingMode` (default
 * `LINEAR`), `blending` (default 1) and `greyscale` (default off), with
 * `disable` off — the configuration every row draws.
 *
 * Returns RGBA in [0, 1]; the module writes `vec4(r, g, b, 1.0)`.
 */
export function halftoneExpected(bytes, bx, by, settings) {
  const p = [bx + 0.5, by + 0.5];
  const antiAlias = Math.min(settings.radius * 0.5, 1.25);
  const shape = settings.shape ?? "dot";
  const blendingMode = settings.blendingMode ?? "linear";
  const blending = settings.blending ?? 1;
  const greyscale = settings.greyscale ?? false;
  const out = [];
  for (let channel = 0; channel < 3; channel++) {
    const { corners, normal } = referenceCell(
      p,
      settings.rotations[channel],
      settings.radius,
      settings.scatter ?? 0,
    );
    let coverage = 0;
    for (const corner of corners) {
      const ink = Math.abs(cellSample(bytes, corner, settings.radius)[channel]);
      const signed = distanceToDotRadius(
        ink,
        corner,
        normal,
        p,
        settings.rotations[channel],
        settings.radius,
        shape,
      );
      if (signed > 0) coverage += Math.min(1, Math.max(0, signed / antiAlias));
    }
    const screened = Math.min(1, Math.max(0, coverage));
    const colour = sampleImage(bytes, p[0], p[1])[channel];
    out.push(blendColour(screened, colour, blendingMode, blending));
  }
  if (greyscale) {
    const grey = (out[0] + out[1] + out[2]) / 3;
    return [grey, grey, grey, 1];
  }
  return [out[0], out[1], out[2], 1];
}

// ---------------------------------------------------------------------------
// VelocityShader
// ---------------------------------------------------------------------------

/** A column-major 4×4 identity. */
const IDENTITY = Object.freeze([
  1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1,
]);

/** Multiplies two column-major 4×4 matrices, `a * b`. */
function multiply(a, b) {
  const out = new Array(16).fill(0);
  for (let column = 0; column < 4; column++)
    for (let row = 0; row < 4; row++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) sum += a[k * 4 + row] * b[column * 4 + k];
      out[column * 4 + row] = sum;
    }
  return out;
}

/** A column-major translation matrix, `[x, y, z]`. */
export function translation([x = 0, y = 0, z = 0]) {
  return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
}

/**
 * The harness camera's view matrix at `eye`, column-major: the inverse of the
 * camera's world matrix, whose columns are the harness rotation's basis with
 * the eye as its translation.
 */
function viewMatrix(eye = EYE) {
  const x = rotate(QUATERNION, [1, 0, 0]);
  const y = rotate(QUATERNION, [0, 1, 0]);
  const z = rotate(QUATERNION, [0, 0, 1]);
  const dot = (axis) => axis[0] * eye[0] + axis[1] * eye[1] + axis[2] * eye[2];
  return [
    x[0],
    y[0],
    z[0],
    0,
    x[1],
    y[1],
    z[1],
    0,
    x[2],
    y[2],
    z[2],
    0,
    -dot(x),
    -dot(y),
    -dot(z),
    1,
  ];
}

/** The harness camera's perspective projection, column-major, OpenGL `[-1, 1]` depth. */
function projectionMatrix({ near = NEAR, far = FAR } = {}) {
  const f = 1 / TAN_HALF_FOV;
  const nf = 1 / (near - far);
  return [
    f / ASPECT,
    0,
    0,
    0,
    0,
    f,
    0,
    0,
    0,
    0,
    (far + near) * nf,
    -1,
    0,
    0,
    2 * far * near * nf,
    0,
  ];
}

/** The projection-then-view matrix of a camera at `eye`. */
function projectionViewMatrix(eye = EYE) {
  return multiply(projectionMatrix(), viewMatrix(eye));
}

/** The eye of a camera panned by `[dx, dy]` along the harness camera's own axes. */
function pannedEye([dx, dy]) {
  const x = rotate(QUATERNION, [1, 0, 0]);
  const y = rotate(QUATERNION, [0, 1, 0]);
  return EYE.map((value, index) => value + x[index] * dx + y[index] * dy);
}

/**
 * The published matrices of one `VelocityShader` row.
 *
 * Both engines encode the same quantity: fourJS's `MotionVectorPass` graph is
 * `ndc(current) - ndc(previous)` times 0.5 with each clip position divided by
 * its **own** `w` (`packages/render/src/motion-vector-pass.ts`), and r187's
 * fragment divides each clip position by its own `w` too, then applies a
 * second 0.5 and a +0.5 before packing. {@link velocityNative} and
 * {@link velocityPacked} are those two encodings of one delta.
 *
 * The rows keep the camera's view depth unchanged between the two poses (the
 * pan is inside the image plane, the model motion is lateral), so `w` is the
 * same before and after and the delta is a pure screen-space shift. That keeps
 * the packed fraction away from the `packDepthToRG` clamps and makes the two
 * encodings exactly comparable, which is what {@link VELOCITY_ROWS} is for.
 */
export const VELOCITY_ROWS = Object.freeze([
  Object.freeze({
    id: "velocity-pan",
    module: "VelocityShader",
    uniform: "previousProjectionViewMatrix",
    values: Object.freeze([Object.freeze([0, 0]), Object.freeze([0.6, 0.15])]),
    pan: Object.freeze([0.6, 0.15]),
    translate: null,
  }),
  Object.freeze({
    id: "velocity-pan-opposite",
    module: "VelocityShader",
    uniform: "previousProjectionViewMatrix",
    values: Object.freeze([Object.freeze([0, 0]), Object.freeze([-0.5, 0.3])]),
    pan: Object.freeze([-0.5, 0.3]),
    translate: null,
  }),
  Object.freeze({
    id: "velocity-translate",
    module: "VelocityShader",
    uniform: "modelMatrixPrev",
    values: Object.freeze([
      Object.freeze([0.55, -0.3]),
      Object.freeze([-0.4, 0.25]),
    ]),
    pan: null,
    translate: Object.freeze([0.55, -0.3, 0]),
  }),
  Object.freeze({
    id: "velocity-translate-opposite",
    module: "VelocityShader",
    uniform: "modelMatrixPrev",
    values: Object.freeze([
      Object.freeze([0.55, -0.3]),
      Object.freeze([-0.4, 0.25]),
    ]),
    pan: null,
    translate: Object.freeze([-0.4, 0.25, 0]),
  }),
]);

/** The three uniforms and the two camera eyes of one row, as flat arrays. */
export function velocityMatrices(row) {
  const currentEye = EYE;
  const previousEye = row.pan === null ? EYE : pannedEye(row.pan);
  return {
    currentEye,
    previousEye,
    currentProjectionViewMatrix: projectionViewMatrix(currentEye),
    previousProjectionViewMatrix: projectionViewMatrix(previousEye),
    modelMatrixPrev:
      row.translate === null ? [...IDENTITY] : translation(row.translate),
  };
}

/**
 * The NDC delta one row produces at one texel — the fragment's own value,
 * because perspective-correct interpolation of a clip position recovers the
 * clip position of the box surface point the ray hits.
 */
export function velocityDelta(bx, by, row) {
  const surface = boxSurface(bx, by);
  if (surface === null) return null;
  const matrices = velocityMatrices(row);
  const current = projectNdc(surface.point, matrices.currentEye);
  const previousPoint =
    row.translate === null
      ? surface.point
      : surface.point.map(
          (value, index) => value + (row.translate[index] ?? 0),
        );
  const previous = projectNdc(previousPoint, matrices.previousEye);
  return [current[0] - previous[0], current[1] - previous[1]];
}

/**
 * r187 `ShaderChunk/packing.glsl.js`'s `packDepthToRG`, as CPU arithmetic:
 * `if (v <= 0.0) return vec2(0.0); if (v >= 1.0) return vec2(1.0);
 * float vuf; float gf = modf(v * 256.0, vuf); return vec2(vuf * Inv255, gf);`
 * with `Inv255 = 1.0 / 255.0`.
 */
export function packDepthToRG(value) {
  if (value <= 0) return [0, 0];
  if (value >= 1) return [1, 1];
  const scaled = value * 256;
  const vuf = Math.floor(scaled);
  return [vuf / 255, scaled - vuf];
}

/**
 * `VelocityShader.js`'s fragment output for one fragment's NDC delta:
 * `vel = (ndcCurrent - ndcPrevious) * 0.5; vel = vel * 0.5 + 0.5;` then
 * `gl_FragColor = vec4(v1.x, v1.y, v2.x, v2.y)` with `v1 = packDepthToRG(vel.x)`
 * and `v2 = packDepthToRG(vel.y)`. Returns RGBA in [0, 1].
 */
export function velocityPacked(delta) {
  const velocityX = delta[0] * 0.25 + 0.5;
  const velocityY = delta[1] * 0.25 + 0.5;
  const first = packDepthToRG(velocityX);
  const second = packDepthToRG(velocityY);
  return [first[0], first[1], second[0], second[1]];
}

/**
 * fourJS `MotionVectorPass`'s own encoding of the same delta: its graph writes
 * `vec4((ndc(current) - ndc(previous)) * 0.5, 0, 1)` (see
 * `packages/render/src/motion-vector-pass.ts`), so its first two channels are
 * the delta in signed UV units and its alpha is one.
 */
export function velocityNative(delta) {
  return [delta[0] * 0.5, delta[1] * 0.5, 0, 1];
}

// ---------------------------------------------------------------------------
// The sampled texels
// ---------------------------------------------------------------------------

/**
 * The texels every row samples: three inside the harness box, each on a
 * different face, and two that no velocity fragment covers — the harness
 * background and the hidden sphere's interior — which pin that only the box
 * writes velocity. A rigid lateral motion shifts a nearer point further in NDC
 * than a farther one, so the box deltas are not constant across the three and
 * the rows' values differ by far more than the packing's own write unit.
 */
export const TEXELS = Object.freeze([
  Object.freeze({ name: "box-front", bx: 16, by: 12 }),
  Object.freeze({ name: "box-front-left", bx: 13, by: 10 }),
  Object.freeze({ name: "box-top", bx: 16, by: 15 }),
  Object.freeze({ name: "background", bx: 0, by: 0 }),
  Object.freeze({ name: "sphere-gone", bx: 23, by: 14 }),
]);

/** The harness's own rotation defaults, in the module's radians. */
export const HALFTONE_ROTATIONS = Object.freeze([
  Math.PI / 12,
  Math.PI / 6,
  Math.PI / 4,
]);

/**
 * One `HalftoneShader` row: the uniform it moves, the values that uniform
 * takes across its pair or quartet, and the settings it draws with. Rows that
 * are not themselves the `shape` / `blending` / `blendingMode` / `greyscale`
 * pair keep the module defaults (`DOT`, linear, blending 1, greyscale off).
 */
export const HALFTONE_ROWS = Object.freeze([
  Object.freeze({
    id: "halftone-radius-small",
    module: "HalftoneShader",
    uniform: "radius",
    values: Object.freeze([2, 3.25]),
    texels: Object.freeze([
      Object.freeze({ name: "screen-a", bx: 2, by: 20 }),
      Object.freeze({ name: "screen-b", bx: 1, by: 5 }),
      Object.freeze({ name: "screen-c", bx: 4, by: 18 }),
      Object.freeze({ name: "screen-d", bx: 11, by: 25 }),
    ]),
    settings: Object.freeze({
      radius: 2,
      rotations: HALFTONE_ROTATIONS,
      scatter: 0,
    }),
  }),
  Object.freeze({
    id: "halftone-radius-large",
    module: "HalftoneShader",
    uniform: "radius",
    values: Object.freeze([2, 3.25]),
    texels: Object.freeze([
      Object.freeze({ name: "screen-a", bx: 2, by: 20 }),
      Object.freeze({ name: "screen-b", bx: 1, by: 5 }),
      Object.freeze({ name: "screen-c", bx: 4, by: 18 }),
      Object.freeze({ name: "screen-d", bx: 11, by: 25 }),
    ]),
    settings: Object.freeze({
      radius: 3.25,
      rotations: HALFTONE_ROTATIONS,
      scatter: 0,
    }),
  }),
  Object.freeze({
    id: "halftone-rotate-default",
    module: "HalftoneShader",
    uniform: "rotateR",
    values: Object.freeze([Math.PI / 12, 0]),
    texels: Object.freeze([
      Object.freeze({ name: "shifted-corner", bx: 2, by: 2 }),
      Object.freeze({ name: "background-low", bx: 1, by: 1 }),
      Object.freeze({ name: "background-mid", bx: 5, by: 1 }),
      Object.freeze({ name: "background-far", bx: 19, by: 1 }),
    ]),
    settings: Object.freeze({
      radius: 2.5,
      rotations: HALFTONE_ROTATIONS,
      scatter: 0,
    }),
  }),
  Object.freeze({
    id: "halftone-rotate-shifted",
    module: "HalftoneShader",
    uniform: "rotateR",
    values: Object.freeze([Math.PI / 12, 0]),
    texels: Object.freeze([
      Object.freeze({ name: "shifted-corner", bx: 2, by: 2 }),
      Object.freeze({ name: "background-low", bx: 1, by: 1 }),
      Object.freeze({ name: "background-mid", bx: 5, by: 1 }),
      Object.freeze({ name: "background-far", bx: 19, by: 1 }),
    ]),
    settings: Object.freeze({
      radius: 2.5,
      rotations: Object.freeze([0, Math.PI / 6, Math.PI / 4]),
      scatter: 0,
    }),
  }),
  Object.freeze({
    id: "halftone-scatter-none",
    module: "HalftoneShader",
    uniform: "scatter",
    values: Object.freeze([0, 0.5]),
    texels: Object.freeze([
      Object.freeze({ name: "screen-upper", bx: 27, by: 5 }),
      Object.freeze({ name: "screen-lower", bx: 16, by: 27 }),
      Object.freeze({ name: "screen-left", bx: 5, by: 27 }),
      Object.freeze({ name: "screen-right", bx: 1, by: 20 }),
    ]),
    settings: Object.freeze({
      radius: 2.6,
      rotations: HALFTONE_ROTATIONS,
      scatter: 0,
    }),
  }),
  Object.freeze({
    id: "halftone-scatter-half",
    module: "HalftoneShader",
    uniform: "scatter",
    values: Object.freeze([0, 0.5]),
    texels: Object.freeze([
      Object.freeze({ name: "screen-upper", bx: 24, by: 5 }),
      Object.freeze({ name: "screen-lower", bx: 5, by: 16 }),
      Object.freeze({ name: "screen-left", bx: 16, by: 31 }),
      Object.freeze({ name: "screen-right", bx: 5, by: 5 }),
    ]),
    settings: Object.freeze({
      radius: 2.6,
      rotations: HALFTONE_ROTATIONS,
      scatter: 0.5,
    }),
  }),
  Object.freeze({
    id: "halftone-blend-half",
    module: "HalftoneShader",
    uniform: "blending",
    values: Object.freeze([1, 0.5]),
    texels: Object.freeze([
      Object.freeze({ name: "shifted-corner", bx: 2, by: 2 }),
      Object.freeze({ name: "background-low", bx: 1, by: 1 }),
      Object.freeze({ name: "background-mid", bx: 5, by: 1 }),
      Object.freeze({ name: "background-far", bx: 19, by: 1 }),
    ]),
    settings: Object.freeze({
      radius: 2.5,
      rotations: HALFTONE_ROTATIONS,
      scatter: 0,
      shape: "dot",
      blendingMode: "linear",
      blending: 0.5,
      greyscale: false,
    }),
  }),
  Object.freeze({
    id: "halftone-blend-full",
    module: "HalftoneShader",
    uniform: "blending",
    values: Object.freeze([1, 0.5]),
    texels: Object.freeze([
      Object.freeze({ name: "shifted-corner", bx: 2, by: 2 }),
      Object.freeze({ name: "background-low", bx: 1, by: 1 }),
      Object.freeze({ name: "background-mid", bx: 5, by: 1 }),
      Object.freeze({ name: "background-far", bx: 19, by: 1 }),
    ]),
    settings: Object.freeze({
      radius: 2.5,
      rotations: HALFTONE_ROTATIONS,
      scatter: 0,
      shape: "dot",
      blendingMode: "linear",
      blending: 1,
      greyscale: false,
    }),
  }),
  Object.freeze({
    id: "halftone-greyscale-off",
    module: "HalftoneShader",
    uniform: "greyscale",
    values: Object.freeze([false, true]),
    texels: Object.freeze([
      Object.freeze({ name: "shifted-corner", bx: 2, by: 2 }),
      Object.freeze({ name: "background-low", bx: 1, by: 1 }),
      Object.freeze({ name: "background-mid", bx: 5, by: 1 }),
      Object.freeze({ name: "background-far", bx: 19, by: 1 }),
    ]),
    settings: Object.freeze({
      radius: 2.5,
      rotations: HALFTONE_ROTATIONS,
      scatter: 0,
      shape: "dot",
      blendingMode: "linear",
      blending: 1,
      greyscale: false,
    }),
  }),
  Object.freeze({
    id: "halftone-greyscale-on",
    module: "HalftoneShader",
    uniform: "greyscale",
    values: Object.freeze([false, true]),
    texels: Object.freeze([
      Object.freeze({ name: "shifted-corner", bx: 2, by: 2 }),
      Object.freeze({ name: "background-low", bx: 1, by: 1 }),
      Object.freeze({ name: "background-mid", bx: 5, by: 1 }),
      Object.freeze({ name: "background-far", bx: 19, by: 1 }),
    ]),
    settings: Object.freeze({
      radius: 2.5,
      rotations: HALFTONE_ROTATIONS,
      scatter: 0,
      shape: "dot",
      blendingMode: "linear",
      blending: 1,
      greyscale: true,
    }),
  }),
  Object.freeze({
    id: "halftone-shape-ellipse",
    module: "HalftoneShader",
    uniform: "shape",
    values: Object.freeze([2, 4]),
    texels: Object.freeze([
      Object.freeze({ name: "shifted-corner", bx: 2, by: 2 }),
      Object.freeze({ name: "background-low", bx: 1, by: 1 }),
      Object.freeze({ name: "background-mid", bx: 5, by: 1 }),
      Object.freeze({ name: "background-far", bx: 19, by: 1 }),
    ]),
    settings: Object.freeze({
      radius: 2.5,
      rotations: HALFTONE_ROTATIONS,
      scatter: 0,
      shape: "ellipse",
      blendingMode: "linear",
      blending: 1,
      greyscale: false,
    }),
  }),
  Object.freeze({
    id: "halftone-shape-square",
    module: "HalftoneShader",
    uniform: "shape",
    values: Object.freeze([2, 4]),
    texels: Object.freeze([
      Object.freeze({ name: "shifted-corner", bx: 2, by: 2 }),
      Object.freeze({ name: "background-low", bx: 1, by: 1 }),
      Object.freeze({ name: "background-mid", bx: 5, by: 1 }),
      Object.freeze({ name: "background-far", bx: 19, by: 1 }),
    ]),
    settings: Object.freeze({
      radius: 2.5,
      rotations: HALFTONE_ROTATIONS,
      scatter: 0,
      shape: "square",
      blendingMode: "linear",
      blending: 1,
      greyscale: false,
    }),
  }),
  Object.freeze({
    id: "halftone-shape-line",
    module: "HalftoneShader",
    uniform: "shape",
    values: Object.freeze([3, 5]),
    texels: Object.freeze([
      Object.freeze({ name: "grid-a", bx: 3, by: 3 }),
      Object.freeze({ name: "grid-b", bx: 28, by: 3 }),
      Object.freeze({ name: "grid-c", bx: 5, by: 5 }),
      Object.freeze({ name: "grid-d", bx: 26, by: 5 }),
    ]),
    settings: Object.freeze({
      radius: 2.5,
      rotations: HALFTONE_ROTATIONS,
      scatter: 0,
      shape: "line",
      blendingMode: "linear",
      blending: 1,
      greyscale: false,
    }),
  }),
  Object.freeze({
    id: "halftone-shape-diamond",
    module: "HalftoneShader",
    uniform: "shape",
    values: Object.freeze([3, 5]),
    texels: Object.freeze([
      Object.freeze({ name: "grid-a", bx: 3, by: 3 }),
      Object.freeze({ name: "grid-b", bx: 28, by: 3 }),
      Object.freeze({ name: "grid-c", bx: 5, by: 5 }),
      Object.freeze({ name: "grid-d", bx: 26, by: 5 }),
    ]),
    settings: Object.freeze({
      radius: 2.5,
      rotations: HALFTONE_ROTATIONS,
      scatter: 0,
      shape: "diamond",
      blendingMode: "linear",
      blending: 1,
      greyscale: false,
    }),
  }),
  Object.freeze({
    id: "halftone-blendmode-multiply",
    module: "HalftoneShader",
    uniform: "blendingMode",
    values: Object.freeze([2, 3]),
    texels: Object.freeze([
      Object.freeze({ name: "shifted-corner", bx: 2, by: 2 }),
      Object.freeze({ name: "background-low", bx: 1, by: 1 }),
      Object.freeze({ name: "background-mid", bx: 5, by: 1 }),
      Object.freeze({ name: "background-far", bx: 19, by: 1 }),
    ]),
    settings: Object.freeze({
      radius: 2.5,
      rotations: HALFTONE_ROTATIONS,
      scatter: 0,
      shape: "dot",
      blendingMode: "multiply",
      blending: 1,
      greyscale: false,
    }),
  }),
  Object.freeze({
    id: "halftone-blendmode-add",
    module: "HalftoneShader",
    uniform: "blendingMode",
    values: Object.freeze([2, 3]),
    texels: Object.freeze([
      Object.freeze({ name: "shifted-corner", bx: 2, by: 2 }),
      Object.freeze({ name: "background-low", bx: 1, by: 1 }),
      Object.freeze({ name: "background-mid", bx: 5, by: 1 }),
      Object.freeze({ name: "background-far", bx: 19, by: 1 }),
    ]),
    settings: Object.freeze({
      radius: 2.5,
      rotations: HALFTONE_ROTATIONS,
      scatter: 0,
      shape: "dot",
      blendingMode: "add",
      blending: 1,
      greyscale: false,
    }),
  }),
  Object.freeze({
    id: "halftone-blendmode-lighter",
    module: "HalftoneShader",
    uniform: "blendingMode",
    values: Object.freeze([4, 5]),
    texels: Object.freeze([
      Object.freeze({ name: "screen-a", bx: 2, by: 20 }),
      Object.freeze({ name: "screen-b", bx: 1, by: 5 }),
      Object.freeze({ name: "screen-c", bx: 4, by: 18 }),
      Object.freeze({ name: "screen-d", bx: 11, by: 25 }),
    ]),
    settings: Object.freeze({
      radius: 2.5,
      rotations: HALFTONE_ROTATIONS,
      scatter: 0,
      shape: "dot",
      blendingMode: "lighter",
      blending: 0.5,
      greyscale: false,
    }),
  }),
  Object.freeze({
    id: "halftone-blendmode-darker",
    module: "HalftoneShader",
    uniform: "blendingMode",
    values: Object.freeze([4, 5]),
    texels: Object.freeze([
      Object.freeze({ name: "screen-a", bx: 2, by: 20 }),
      Object.freeze({ name: "screen-b", bx: 1, by: 5 }),
      Object.freeze({ name: "screen-c", bx: 4, by: 18 }),
      Object.freeze({ name: "screen-d", bx: 11, by: 25 }),
    ]),
    settings: Object.freeze({
      radius: 2.5,
      rotations: HALFTONE_ROTATIONS,
      scatter: 0,
      shape: "dot",
      blendingMode: "darker",
      blending: 0.5,
      greyscale: false,
    }),
  }),
]);

/**
 * The one harness texel where the engines' rasteriser writes the box and the
 * centre-ray oracle does not: `(11, 8)`, measured once on the shared harness
 * (both engines agree with each other there bit for bit). A Halftone row's
 * nine-tap disc can reach several texels from its cell corner, so the page
 * gates the harness colour at every footprint texel and the check proves no
 * footprint reaches this one.
 */
export const SILHOUETTE_EXCEPTION = Object.freeze({ bx: 11, by: 8 });

/**
 * Every texel a Halftone row's gather reads at one fragment: the four cell
 * corners per channel, each corner's nine-tap disc, and every bilinear texel
 * each of those thirty points mixes. The check compares this set against the
 * page's gated footprint so the oracle's colour input is measured, not
 * assumed.
 */
export function halftoneFootprint(bx, by, settings) {
  const texels = new Set();
  for (const [x, y] of halftoneFootprintPoints(bx, by, settings))
    for (const [tx, ty] of bilinearFootprint(x, y)) texels.add(`${tx},${ty}`);
  return [...texels].map((key) => key.split(",").map(Number));
}

/**
 * Whether every texel a row's gather reads at one fragment lies on one uniform
 * colour — the condition under which the module's `rand()` disc angle cannot
 * change the result. `bytes` is the engine's own harness image; the check
 * asserts this so a row whose screen arithmetic is being measured is not
 * quietly also measuring the hash.
 */
export function halftoneUniformFootprint(bytes, bx, by, settings) {
  const colours = new Set();
  for (const [tx, ty] of halftoneFootprint(bx, by, settings)) {
    const offset = 4 * (ty * SIZE + tx);
    colours.add(`${bytes[offset]},${bytes[offset + 1]},${bytes[offset + 2]}`);
  }
  return colours.size === 1;
}

// ---------------------------------------------------------------------------
// Tolerances
// ---------------------------------------------------------------------------

/** One half-float write unit at `value`, the `rgba16float` destination's quantum. */
export const halfUnit = (value) => halfFloatUnit(value);

/** The zero-scatter Halftone rows' bound against the CPU port: four half-float write units. */
export function halftoneTolerance(value) {
  return 4 * halfFloatUnit(value);
}

/**
 * The measured worst gap between a zero-scatter Halftone **pass** and this
 * file's closed form, at the packet's sampled texels, once the form uses
 * SwiftShader's `sin`/`cos`.
 *
 * Decomposition at `halftone-shape-line` `grid-d` / `grid-b`, blue, with the
 * pass forced to `p = (26.5, 5.5)` (so it is not a fragment-coordinate, Y-flip,
 * or resolution-uniform error — `vUV * size` and `gl_FragCoord` are both
 * `26.5, 5.5`):
 *
 * - host `cos(π/4)` is `0.707106769`; `cos` of the **uniform** on SwiftShader
 *   is `0.707151353` (`sin²+cos² = 1.000126`). The same bits from a GLSL
 *   literal constant-fold back to libm, which is why an isolated line-branch
 *   probe at this centre matched the old port to 4e-6;
 * - that normal error makes `mod(length(n·p), radius)` `0.130270` instead of
 *   `0.127417`. Two corners lie in the `|rad−dist|/aa` slope (`aa = 1.25`),
 *   so the coverage moves by `2 × 0.002853 / 1.25 = 0.004565`. The old port
 *   read `0.153904`; the GPU half-float is `0.149292`. This port reads
 *   `0.149300`;
 * - over every zero-scatter row texel, float32 ShaderPass output matches this
 *   port to `2.2e-6`. The half-float store (`rgba16float`) is the rest:
 *   measured worst `1.20e-4`. **1.3e-4** encloses it. WebGPU on the same
 *   SwiftShader `Sin`/`Cos` (`src/Pipeline/ShaderCore.cpp`, shared by the GL
 *   and Vulkan pipelines) is the same polynomial, which is why both projects
 *   previously shared the `4.612e-3` figure.
 */
export const HALFTONE_EXACT_MEASURED = 1.3e-4;

/**
 * The `scatter = 0.5` row's bound against this port: **6e-5**, above the
 * measured worst `3.0e-5` (half-float store) once `rand`'s `sin` is
 * {@link swiftShaderSin}.
 *
 * A port that replaced the hash with 0, with the corner's unhashed grid
 * position, or with a random-number stand-in still moves these texels by
 * 0.05 to 0.22, past this bound. The polynomial is what the pinned adapter
 * runs; it is not a widened window around host `Math.sin`.
 */
export const HALFTONE_SCATTER_DELTA = 6e-5;

/** A Halftone row's per-channel bound, by whether its `rand` term is on the pixel. */
export function halftoneRowBound(row, value) {
  return (
    halftoneTolerance(value) +
    (row.settings.scatter === 0 ? HALFTONE_EXACT_MEASURED : 0) +
    (row.settings.scatter === 0 ? 0 : HALFTONE_SCATTER_DELTA)
  );
}

/**
 * The measured worst gap between r187's packed `VelocityShader` output and
 * {@link velocityPacked} at the packet's texels: **9.6e-3**, one
 * `packDepthToRG` write step of the packing's low byte (`fract(vel * 256)`,
 * whose half-float quantum near 0.5 is 2^-11). The delta itself matches to
 * 2.6e-4 in NDC units, so the residual is the packing, not the motion.
 */
export const VELOCITY_PACKED_MEASURED = 9.6e-3;

/** The measured worst gap between fourJS's signed-UV output and {@link velocityNative}: **1.3e-4**. */
export const VELOCITY_NATIVE_MEASURED = 1.3e-4;

/** r187's packed RGBA bound: the measured gap plus four half-float write units. */
export function velocityPackedTolerance(value) {
  return VELOCITY_PACKED_MEASURED + 4 * halfFloatUnit(value);
}

/** fourJS's signed-UV bound: the measured gap plus four half-float write units. */
export function velocityNativeTolerance(value) {
  return VELOCITY_NATIVE_MEASURED + 4 * halfFloatUnit(value);
}

/**
 * The constraint {@link VELOCITY_ROWS} obeys and the check re-proves from the
 * oracle's own numbers: every published pair of matrices keeps the camera's
 * view depth unchanged between the two poses, so `w` is identical on both
 * sides of the subtraction and the delta is a pure screen-space shift.
 */
export const VELOCITY_W_DIVERGENCE =
  "Every published pair of Velocity matrices keeps the camera's view depth unchanged, so w is identical before and after and the NDC delta is a pure screen-space shift.";

/** The clear colour every destination is cleared to before a row draws. */
export const ROW_CLEAR = CLEAR;
