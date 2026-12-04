/**
 * Independent expected values for the shared scene-input harness of the
 * scene-input add-on packets (#1409e-0 and the packets after it).
 *
 * This file imports no renderer and no fourJS package: every number is plain
 * arithmetic over the harness scene — a unit box at the origin and a sphere of
 * radius 0.4 at `(0.8, 0.4, 0.2)` — seen by one perspective camera. The page
 * (`addon-scene-inputs-page.mjs`) builds the same scene on fourJS and on
 * three.js r187, renders the scene's colour, window depth and view-space
 * normals into textures on both engines, and the check
 * (`addon-scene-inputs-check.ts`) holds the gate texels of every texture to
 * the values this file computes. Neither engine can drift away from the other
 * without failing a gate.
 *
 * ## The scene
 *
 * - Target 32×32, pixel ratio 1.
 * - Perspective camera, fov 50° (vertical, radians in fourJS and degrees in
 *   r187 — the same angle), aspect 1, near 0.1, far 20.
 * - Eye `(0, 1.5, 4)`, target `(0, 0.5, 0)`, up `(0, 1, 0)`. The view basis is
 *   built *here* — {@link cameraPose} hands both engines the same position and
 *   orientation, computed once from the same basis, so neither engine runs its
 *   own `lookAt` and the two view matrices cannot diverge.
 * - Unit box at the origin, unlit RGB `(1, 0, 0)`. Sphere radius 0.4 centred
 *   at `(0.8, 0.4, 0.2)`, unlit RGB `(0, 1, 0)`. Clear `(0.05, 0.05, 0.2, 1)`.
 *   Box and sphere sit at different depths and their silhouettes overlap on
 *   screen (the sphere pokes past the box's front face around x = 0.5), so
 *   depth and normals are not a constant and not the clear colour.
 *
 * ## The three textures the later packets sample
 *
 * - `tColor`: the RGBA8 scene colour — unlit object colours over the clear.
 * - `tDepth`: **window depth in the red channel**, of an `rgba16float` target.
 *   r187 `GTAOShader.js` `getDepth` reads it as
 *   `return textureLod(tDepth, uv.xy, 0.0).r;` and r187 `BokehShader.js`
 *   `getDepth` reads it as `return texture2D( tDepth, screenPosition ).x`
 *   when `DEPTH_PACKING` is **not** 1. The Bokeh module's *default*
 *   `'DEPTH_PACKING': 1` instead calls `unpackRGBAToDepth` — a four-byte
 *   RGBA packing this harness does **not** produce. Every Bokeh row in
 *   #1409e-1 must set `defines.DEPTH_PACKING = 0` so `getDepth` reads `.x`;
 *   do not leave the default.
 * - `tNormal`: **packed RGB view-space normals.** r187 `GTAOShader.js`
 *   `getViewNormal` for `NORMAL_VECTOR_TYPE == 1` (the module default) reads
 *   `return unpackRGBToNormal(textureLod(tNormal, uv, 0.).rgb);`, and r187's
 *   `ShaderChunk/packing.glsl.js` defines the pair this file reproduces:
 *   `packNormalToRGB` is `normalize( normal ) * 0.5 + 0.5` and
 *   `unpackRGBToNormal` is `2.0 * rgb - 1.0`. Both engines write packed
 *   view-space normals that way; the copies below are transcriptions of those
 *   chunks, not imports of `three/src`.
 *
 * ## The oracle
 *
 * {@link sceneTexel} rays the box (slab test, axis-aligned) and the sphere
 * (quadratic) through each texel centre with the same camera the page uploads.
 * A hit's window depth is the hyperbolic mapping
 * `far * (distance - near) / (distance * (far - near))` — the value both
 * engines' depth conventions produce for the same projection, whether the
 * backend maps clip depth to `[0, 1]` through `[-1, 1]` (WebGL 2) or directly
 * (WebGPU). A hit's normal is the analytic surface normal transformed into
 * view space by the same basis and packed with `packNormalToRGB`. The gate
 * texels sit well inside their objects, where the engines' interpolated
 * values and the analytic ray agree far below the readback tolerance; the
 * silhouette texels are printed for inspection and asserted for nothing.
 *
 * ## Reuse for #1409e-1 through #1409e-9
 *
 * Import this file for the scene contract (`SIZE`, camera constants,
 * {@link cameraPose}, {@link sceneTexel}, {@link GATES}, {@link OCCLUSION_GATES},
 * packing helpers), the shared clamp-to-edge bilinear sampler
 * ({@link bilinearSample}, {@link bilinearFootprint}), and SwiftShader's
 * runtime `sin`/`cos` ({@link swiftShaderSin}, {@link swiftShaderCos}) for
 * later packets that hash with `fract(sin(dot(...)))`. Import `createAddonSceneInputs` from
 * `addon-scene-inputs-page.mjs` to obtain the live `tColor` / `tDepth` /
 * `tNormal` targets on both engines. Do not rebuild the camera with `lookAt`,
 * do not invent a second box/sphere layout, and do not sample silhouette
 * texels as gates — a gate is one this file already matched.
 */

/** The harness target's edge length in texels. */
export const SIZE = 32;

/** Vertical field of view, radians. */
export const FIELD_OF_VIEW = (50 * Math.PI) / 180;

/** Projection aspect (the target is square). */
export const ASPECT = 1;

/** Near plane distance. */
export const NEAR = 0.1;

/** Far plane distance. */
export const FAR = 20;

/** Camera eye, world units. */
export const EYE = [0, 1.5, 4];

/** Camera aim point, world units. */
export const TARGET = [0, 0.5, 0];

/** Camera up hint, world units. */
export const UP = [0, 1, 0];

/** The scene clear colour, RGBA. */
export const CLEAR = [0.05, 0.05, 0.2, 1];

/** The unit box's unlit colour, RGBA. */
export const BOX_COLOR = [1, 0, 0, 1];

/** The sphere's unlit colour, RGBA. */
export const SPHERE_COLOR = [0, 1, 0, 1];

/** Half extents of the axis-aligned unit box at the origin. */
export const BOX_HALF = 0.5;

/** Centre of the sphere, world units. */
export const SPHERE_CENTER = [0.8, 0.4, 0.2];

/** Radius of the sphere, world units. */
export const SPHERE_RADIUS = 0.4;

/**
 * Sphere tessellation both engines are asked for. The sphere's *normal* is
 * reconstructed analytically per fragment (see {@link sphereCenterView}), so
 * the tessellation only shapes the silhouette and the triangle-plane depth:
 * at 256×128 the plane sits ~3e-5 world units inside the true sphere at the
 * interior gates — ~2e-7 in window depth, far inside
 * {@link floatTolerance}.
 */
export const SPHERE_SEGMENTS = { widthSegments: 256, heightSegments: 128 };

// ---------------------------------------------------------------------------
// The camera basis, built here and uploaded to both engines
// ---------------------------------------------------------------------------

const normalize = (v) => {
  const length = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / length, v[1] / length, v[2] / length];
};
const subtract = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

/** Backward axis: from target towards the eye; the camera looks down −Z. */
const Z_AXIS = normalize(subtract(EYE, TARGET));
/** Right axis. */
const X_AXIS = normalize(cross(UP, Z_AXIS));
/** Up axis: completes the right-handed basis. */
const Y_AXIS = cross(Z_AXIS, X_AXIS);

/**
 * The camera pose both engines receive, decomposed once from the basis above:
 * the eye as the position and the basis as a quaternion. The page writes
 * `position` and `rotation` on the fourJS camera and `position` and
 * `quaternion` on the r187 camera from these exact numbers — neither engine
 * calls its own `lookAt`, so the two view matrices are the same rotation
 * applied to the same eye, not two implementations of one.
 */
export function cameraPose() {
  // The camera's world rotation maps camera-local axes onto the basis, so its
  // matrix has the basis as columns. Convert to a quaternion with the classic
  // largest-component branch (the basis is orthonormal by construction).
  const m = [
    [X_AXIS[0], Y_AXIS[0], Z_AXIS[0]],
    [X_AXIS[1], Y_AXIS[1], Z_AXIS[1]],
    [X_AXIS[2], Y_AXIS[2], Z_AXIS[2]],
  ];
  const trace = m[0][0] + m[1][1] + m[2][2];
  let qw, qx, qy, qz;
  if (trace > 0) {
    const s = Math.sqrt(trace + 1) * 2;
    qw = 0.25 * s;
    qx = (m[2][1] - m[1][2]) / s;
    qy = (m[0][2] - m[2][0]) / s;
    qz = (m[1][0] - m[0][1]) / s;
  } else if (m[0][0] > m[1][1] && m[0][0] > m[2][2]) {
    const s = Math.sqrt(1 + m[0][0] - m[1][1] - m[2][2]) * 2;
    qw = (m[2][1] - m[1][2]) / s;
    qx = 0.25 * s;
    qy = (m[0][1] + m[1][0]) / s;
    qz = (m[0][2] + m[2][0]) / s;
  } else if (m[1][1] > m[2][2]) {
    const s = Math.sqrt(1 + m[1][1] - m[0][0] - m[2][2]) * 2;
    qw = (m[0][2] - m[2][0]) / s;
    qx = (m[0][1] + m[1][0]) / s;
    qy = 0.25 * s;
    qz = (m[1][2] + m[2][1]) / s;
  } else {
    const s = Math.sqrt(1 + m[2][2] - m[0][0] - m[1][1]) * 2;
    qw = (m[1][0] - m[0][1]) / s;
    qx = (m[0][2] + m[2][0]) / s;
    qy = (m[1][2] + m[2][1]) / s;
    qz = 0.25 * s;
  }
  const length = Math.hypot(qx, qy, qz, qw);
  return {
    position: [...EYE],
    quaternion: [qx / length, qy / length, qz / length, qw / length],
  };
}

/** Transforms a world-space direction or point into view space with the basis. */
export function toView(v) {
  const d = subtract(v, EYE);
  return [dot(d, X_AXIS), dot(d, Y_AXIS), dot(d, Z_AXIS)];
}

/**
 * The sphere's centre in view space — the constant the analytic sphere-normal
 * materials subtract from the interpolated view-space position. The page
 * feeds it to both engines' sphere normal materials, which reconstruct the
 * normal per fragment as `normalize(positionView − centreView)` instead of
 * interpolating vertex normals: the interpolated position sits on a triangle
 * plane ~3e-5 world units inside the sphere at the shipped tessellation, so
 * the analytic normal matches the ray oracle to ~1e-4 packed, where
 * interpolated vertex normals trail by up to ~4e-3 (one tessellation segment
 * is 1.4° of arc — no reasonable segment count closes that).
 */
export function sphereCenterView() {
  return toView(SPHERE_CENTER);
}

// ---------------------------------------------------------------------------
// The r187 packing chunks, transcribed
// ---------------------------------------------------------------------------

/**
 * r187 `ShaderChunk/packing.glsl.js` `packNormalToRGB`, as CPU arithmetic:
 * `return normalize( normal ) * 0.5 + 0.5;`
 */
export function packNormalToRGB(normal) {
  const length = Math.hypot(normal[0], normal[1], normal[2]);
  return [
    (normal[0] / length) * 0.5 + 0.5,
    (normal[1] / length) * 0.5 + 0.5,
    (normal[2] / length) * 0.5 + 0.5,
  ];
}

/**
 * r187 `ShaderChunk/packing.glsl.js` `unpackRGBToNormal`, as CPU arithmetic:
 * `return 2.0 * rgb - 1.0;`
 */
export function unpackRGBToNormal(rgb) {
  return [2 * rgb[0] - 1, 2 * rgb[1] - 1, 2 * rgb[2] - 1];
}

/**
 * Window depth of a camera-space distance, the value both engines' depth
 * conventions produce: WebGL 2 maps clip depth through `[-1, 1]` to `[0, 1]`
 * and WebGPU maps it directly, and both arrive at
 * `far * (distance - near) / (distance * (far - near))`.
 */
export function windowDepth(distance) {
  return (FAR * (distance - NEAR)) / (distance * (FAR - NEAR));
}

// ---------------------------------------------------------------------------
// The CPU oracle
// ---------------------------------------------------------------------------

/** Ray-box slab test; returns the entry distance and the entry face normal. */
function boxHit(direction) {
  let entry = -Infinity;
  let exit = Infinity;
  let normal = null;
  for (let axis = 0; axis < 3; axis++) {
    if (Math.abs(direction[axis]) < 1e-12) {
      if (EYE[axis] < -BOX_HALF || EYE[axis] > BOX_HALF) return null;
      continue;
    }
    const tMin = (-BOX_HALF - EYE[axis]) / direction[axis];
    const tMax = (BOX_HALF - EYE[axis]) / direction[axis];
    const near = Math.min(tMin, tMax);
    const far = Math.max(tMin, tMax);
    if (near > entry) {
      entry = near;
      normal = [0, 0, 0];
      normal[axis] = direction[axis] > 0 ? -1 : 1;
    }
    if (far < exit) exit = far;
    if (entry > exit) return null;
  }
  if (entry < 0) return null;
  return { distance: entry, normal };
}

/** Ray-sphere quadratic; returns the entry distance and the surface normal. */
function sphereHit(direction) {
  const offset = subtract(EYE, SPHERE_CENTER);
  const a = dot(direction, direction);
  const b = 2 * dot(offset, direction);
  const c = dot(offset, offset) - SPHERE_RADIUS * SPHERE_RADIUS;
  const discriminant = b * b - 4 * a * c;
  if (discriminant < 0) return null;
  const t = (-b - Math.sqrt(discriminant)) / (2 * a);
  if (t < 0) return null;
  const point = EYE.map((value, axis) => value + direction[axis] * t);
  return { distance: t, normal: normalize(subtract(point, SPHERE_CENTER)) };
}

/**
 * The harness scene's value at one texel centre: which surface the ray hits
 * (or the background), that surface's colour, its window depth, and its packed
 * view-space normal. The background depth is the clear depth 1 and the
 * background normal is the packed zero vector — the same values both engines'
 * clears produce.
 */
export function sceneTexel(bx, by) {
  const u = (bx + 0.5) / SIZE;
  const v = (by + 0.5) / SIZE;
  const ndcX = 2 * u - 1;
  const ndcY = 2 * v - 1;
  // The texel-centre ray in view space, then rotated into the world by the
  // same basis the page uploads (the view matrix's rows are the basis).
  const view = [
    ndcX * Math.tan(FIELD_OF_VIEW / 2) * ASPECT,
    ndcY * Math.tan(FIELD_OF_VIEW / 2),
    -1,
  ];
  const direction = [
    X_AXIS[0] * view[0] + Y_AXIS[0] * view[1] + Z_AXIS[0] * view[2],
    X_AXIS[1] * view[0] + Y_AXIS[1] * view[1] + Z_AXIS[1] * view[2],
    X_AXIS[2] * view[0] + Y_AXIS[2] * view[1] + Z_AXIS[2] * view[2],
  ];
  const box = boxHit(direction);
  const sphere = sphereHit(direction);
  const hits = [
    box === null ? null : { ...box, kind: "box", color: [...BOX_COLOR] },
    sphere === null
      ? null
      : { ...sphere, kind: "sphere", color: [...SPHERE_COLOR] },
  ].filter((hit) => hit !== null);
  if (hits.length === 0)
    return {
      kind: "background",
      color: [...CLEAR],
      depth: 1,
      normal: [0.5, 0.5, 0.5],
    };
  const best = hits.reduce((a, b) => (a.distance <= b.distance ? a : b));
  // The hit parameter `t` scales the view ray whose z component is exactly
  // −1, so `t` *is* the axial camera-space distance the window depth is a
  // function of — not the ray's euclidean length.
  const distance = best.distance;
  return {
    kind: best.kind,
    color: best.color,
    depth: windowDepth(distance),
    normal: packNormalToRGB([
      dot(best.normal, X_AXIS),
      dot(best.normal, Y_AXIS),
      dot(best.normal, Z_AXIS),
    ]),
  };
}

// ---------------------------------------------------------------------------
// The sampled texels
// ---------------------------------------------------------------------------

/**
 * The gate texels, chosen inside their surfaces with margins of at least two
 * texels to every silhouette: the background corner `(0, 0)`, a box front-face
 * (+Z) texel, a box top-face (+Y) texel, and a sphere-interior texel. Every
 * gate is asserted per channel on both engines against the oracle.
 */
export const GATES = [
  { name: "background", bx: 0, by: 0 },
  { name: "box-front", bx: 16, by: 12 },
  { name: "box-top", bx: 16, by: 15 },
  { name: "sphere", bx: 23, by: 14 },
];

/**
 * Texels where the box and sphere both lie on the ray but the nearer surface
 * wins — the only place a missing depth test writes the wrong normal. Gated
 * like {@link GATES}: both engines must match the oracle's nearer surface.
 */
export const OCCLUSION_GATES = [
  { name: "box-occludes-sphere", bx: 19, by: 14 },
];

/**
 * Texels on or beside a silhouette, printed by the check for inspection and
 * gated for nothing: rasterization at an edge is a renderer's own business,
 * and the plan's gates sit away from every edge.
 */
export const SILHOUETTES = [
  { name: "left-of-box", bx: 10, by: 12 },
  { name: "right-of-sphere", bx: 26, by: 15 },
  { name: "below-box", bx: 16, by: 17 },
  { name: "sphere-near-box", bx: 21, by: 13 },
  { name: "sphere-right", bx: 25, by: 14 },
];

/** Every texel the page samples, gates first. */
export const SAMPLED_TEXELS = [...GATES, ...OCCLUSION_GATES, ...SILHOUETTES];

// ---------------------------------------------------------------------------
// Tolerances
// ---------------------------------------------------------------------------

/** One LSB of the RGBA8 colour target. */
export const COLOR_UNIT = 1 / 255;

/**
 * One write unit of an `rgba16float` texel at `value` — the film family's
 * `channelUnit` convention (`2^(floor(log2|value|) - 10)`).
 */
export function halfFloatUnit(value) {
  return 2 ** Math.max(-24, Math.floor(Math.log2(Math.abs(value || 1))) - 10);
}

/**
 * The depth and normal rows' tolerance: **two** half-float write units of the
 * value. The engines' own error against the analytic ray is far smaller —
 * float32 noise, 24-bit depth-buffer quantization, and the sphere's
 * tessellation sagitta (~3.5e-6 in depth at the interior gates with the
 * {@link SPHERE_SEGMENTS} tessellation) — so two units cover the value
 * landing on either side of a half-float rounding midpoint. Not a fraction of
 * the scene's depth spread: the gate depths sit 1.2 to 3.7 units apart, which
 * is what makes the non-constancy bound below honest.
 */
export function floatTolerance(value) {
  return 2 * halfFloatUnit(value);
}

/**
 * The sphere rows' normal term: the engines shade the **tessellated** sphere,
 * and their per-fragment normals — on the interpolated-vertex-normal path and
 * the analytic `normalize(position − centre)` path alike — sit a measured
 * window away from the analytic ray normal. The engines agree with each other
 * bit-for-bit and with the exact plane-point arithmetic on the flat box faces
 * (measured exactly there), but at the sphere's ~7-texel screen size the
 * fragment's reconstructed surface point trails the exact ray-plane point by
 * a fraction of a pixel: measured 1.1e-3 packed at the gate on WebGL2,
 * bit-identically on both engines, and up to ~2.4e-3 across the disc and
 * across backends. The term is the enclosing power of two above three times
 * the gate measurement. The depth rows need no such term: the fixed-function
 * depth evaluation is exact.
 */
export const SPHERE_NORMAL_DEVIATION = 2 ** -8;

/**
 * The smallest depth gap between two object gates, computed from the oracle
 * itself (sphere `0.9774`, box front `0.9780`, box top `0.9792`: the closest
 * pair is 1.2 half-float units apart). The check holds pairwise gate
 * distinctness to **half** of this: the engines' own depth error is a few
 * 1e-6, so distinctness at that threshold is deterministic, not a tolerance
 * artefact — while the CPU-vs-rendered tolerance above stays at two whole
 * units because a value can land on either side of a half-float midpoint.
 */
// ---------------------------------------------------------------------------
// Shared bilinear sample and SwiftShader trig
// ---------------------------------------------------------------------------

/**
 * Bilinear sample at a continuous **texel** coordinate, clamp-to-edge.
 * `(0.5, 0.5)` is the centre of texel `(0, 0)`. `texel` is called only with
 * indices already clamped into the image and returns that texel's channels.
 * A UV sample is this function at `(u * width, v * height)`.
 */
export function bilinearSample(texel, x, y, width = SIZE, height = SIZE) {
  const fx = x - 0.5;
  const fy = y - 0.5;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;
  const at = (bx, by) =>
    texel(
      Math.min(width - 1, Math.max(0, bx)),
      Math.min(height - 1, Math.max(0, by)),
    );
  const a = at(x0, y0);
  const b = at(x0 + 1, y0);
  const c = at(x0, y0 + 1);
  const d = at(x0 + 1, y0 + 1);
  return a.map(
    (_, channel) =>
      a[channel] * (1 - tx) * (1 - ty) +
      b[channel] * tx * (1 - ty) +
      c[channel] * (1 - tx) * ty +
      d[channel] * tx * ty,
  );
}

/** The texels a bilinear sample at `(x, y)` mixes, clamped into the image. */
export function bilinearFootprint(x, y, width = SIZE, height = SIZE) {
  const x0 = Math.floor(x - 0.5);
  const y0 = Math.floor(y - 0.5);
  return [
    [x0, y0],
    [x0 + 1, y0],
    [x0, y0 + 1],
    [x0 + 1, y0 + 1],
  ].map(([bx, by]) => [
    Math.min(width - 1, Math.max(0, bx)),
    Math.min(height - 1, Math.max(0, by)),
  ]);
}

/**
 * SwiftShader's runtime `sin`/`cos` (`src/Pipeline/ShaderCore.cpp`).
 *
 * Playwright pins ANGLE and Dawn to SwiftShader. A GLSL `cos(literal)` is
 * constant-folded with host libm, but `cos`/`sin` of a **uniform** run this
 * order-5 polynomial of `sin(2πx)` on `[-1/4, 1/4]`, in float32, after the
 * same range reduction. `#1409e-6` uses it for the halftone grid; a later
 * packet's `fract(sin(dot(...)))` hash should call {@link swiftShaderSin}
 * rather than copying the polynomial.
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

/** SwiftShader `Sin`: range-reduce then the order-5 polynomial. */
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

export const MIN_GATE_DEPTH_GAP = (() => {
  const depths = GATES.filter(
    (gate) => sceneTexel(gate.bx, gate.by).kind !== "background",
  ).map((gate) => sceneTexel(gate.bx, gate.by).depth);
  let smallest = Infinity;
  for (let a = 0; a < depths.length; a++)
    for (let b = a + 1; b < depths.length; b++)
      smallest = Math.min(smallest, Math.abs(depths[a] - depths[b]));
  return smallest;
})();
