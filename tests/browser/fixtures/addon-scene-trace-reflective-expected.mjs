/**
 * A *reflective* second scene-input set for the #1409e-5 SSR comparison.
 *
 * `addon-scene-trace-page.mjs` renders the shared #1409e-0 harness scene, whose
 * measured property is that no camera ray's reflection lands on a rendered
 * surface. That makes every SSR row it draws a miss-path row: the r187
 * `SSRShader` write and the fourJS `mix` both resolve to "leave the source
 * texel", and the reflection march, the band test, the opacity and the
 * reflected-colour sample are all unobservable. This file supplies what that
 * harness cannot: a second camera over the *same* analytic scene — the unit box
 * at the origin and the radius-0.4 sphere at `(0.8, 0.4, 0.2)`, unchanged — from
 * which the box's front face reflects the sphere. Both engines then write
 * non-trivial reflected texels and can be held to the independent float32 CPU
 * march.
 *
 * This module imports no renderer and no fourJS package: it is plain arithmetic
 * over the harness's published geometry (`addon-scene-inputs-expected.mjs`), so
 * the row has a third opinion that is neither engine.
 *
 * ## The pose
 *
 * Eye `(1.65, 0.85, 1.96)`, target `(0, 0.3, 0.1)`, the harness's fov/near/far.
 * An ordinary three-quarter view of the scene: the camera is above and to the
 * right of the box, so the box's +X face reflects the sphere sitting to its
 * right, which is the pair of surfaces the harness scene was built to have in
 * front of each other.
 *
 * ## Why the images are built here rather than read back
 *
 * The page already reads the *harness* `tColor`/`tDepth`/`tNormal` back from
 * fourJS and re-uploads them as r187 `DataTexture`s. For this row the two
 * engines each render the second pose into their own targets and the page reads
 * both back — the images below are the CPU oracle for that pair, used by the
 * package tests and by the check as the predicted hit colours. Nothing here
 * needs a GPU.
 */

import {
  BOX_COLOR,
  BOX_HALF,
  CLEAR,
  FAR,
  FIELD_OF_VIEW,
  NEAR,
  SIZE,
  SPHERE_CENTER,
  SPHERE_COLOR,
  SPHERE_RADIUS,
  packNormalToRGB,
  windowDepth,
} from "./addon-scene-inputs-expected.mjs";

/** The second camera's eye, in world space (`addon-scene-inputs-expected` units). */
export const REFLECTIVE_EYE = [1.65, 0.85, 1.96];

/** The second camera's target, in world space. */
export const REFLECTIVE_TARGET = [0, 0.3, 0.1];

/**
 * The same largest-component quaternion `cameraPose()` uses, built from
 * {@link reflectiveBasis}. Callers write these numbers onto both engines;
 * they must not call `lookAt`.
 *
 * @param {number[]} [eye]
 * @param {number[]} [target]
 * @returns {{ position: number[], quaternion: number[] }}
 */
export function reflectiveCameraPose(
  eye = REFLECTIVE_EYE,
  target = REFLECTIVE_TARGET,
) {
  const { x, y, z } = reflectiveBasis(eye, target);
  const m = [
    [x[0], y[0], z[0]],
    [x[1], y[1], z[1]],
    [x[2], y[2], z[2]],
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
    position: [...eye],
    quaternion: [qx / length, qy / length, qz / length, qw / length],
  };
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const normalise = (a) => {
  const length = Math.hypot(...a);
  return a.map((value) => value / length);
};

/**
 * The camera basis for a look-at pose, built exactly the way the harness builds
 * `cameraPose()`: backward axis from target to eye, right = up x backward, up =
 * backward x right.
 *
 * @param {number[]} eye
 * @param {number[]} target
 * @returns {{x: number[], y: number[], z: number[]}}
 */
export function reflectiveBasis(eye, target) {
  const z = normalise(sub(eye, target));
  const x = normalise(cross([0, 1, 0], z));
  return { x, y: cross(z, x), z };
}

/** Ray-box slab test; returns the entry distance and the entry face normal. */
function boxHit(eye, direction) {
  let entry = -Infinity;
  let exit = Infinity;
  let normal = null;
  for (let axis = 0; axis < 3; axis++) {
    if (Math.abs(direction[axis]) < 1e-12) {
      if (eye[axis] < -BOX_HALF || eye[axis] > BOX_HALF) return null;
      continue;
    }
    const a = (-BOX_HALF - eye[axis]) / direction[axis];
    const b = (BOX_HALF - eye[axis]) / direction[axis];
    const near = Math.min(a, b);
    const far = Math.max(a, b);
    if (near > entry) {
      entry = near;
      normal = [0, 0, 0];
      normal[axis] = direction[axis] > 0 ? -1 : 1;
    }
    if (far < exit) exit = far;
  }
  if (entry > exit || entry < 0) return null;
  return { distance: entry, normal };
}

/** Ray-sphere quadratic; returns the entry distance and the surface normal. */
function sphereHit(eye, direction) {
  const offset = sub(eye, SPHERE_CENTER);
  const a = dot(direction, direction);
  const b = 2 * dot(offset, direction);
  const c = dot(offset, offset) - SPHERE_RADIUS * SPHERE_RADIUS;
  const discriminant = b * b - 4 * a * c;
  if (discriminant < 0) return null;
  const t = (-b - Math.sqrt(discriminant)) / (2 * a);
  if (t < 0) return null;
  const point = eye.map((value, axis) => value + direction[axis] * t);
  return { distance: t, normal: normalise(sub(point, SPHERE_CENTER)) };
}

/**
 * The scene's value at one texel centre from `eye`: the nearer of the box and
 * the sphere, or the background. Colour, window depth and packed view normal,
 * in the oracle's conventions.
 *
 * @param {number[]} eye
 * @param {{x: number[], y: number[], z: number[]}} basis
 * @param {number} bx Texel x, bottom-up.
 * @param {number} by Texel y, bottom-up.
 */
export function reflectiveSceneTexel(eye, basis, bx, by) {
  const u = (bx + 0.5) / SIZE;
  const v = (by + 0.5) / SIZE;
  const view = [
    (2 * u - 1) * Math.tan(FIELD_OF_VIEW / 2),
    (2 * v - 1) * Math.tan(FIELD_OF_VIEW / 2),
    -1,
  ];
  const direction = [
    basis.x[0] * view[0] + basis.y[0] * view[1] + basis.z[0] * view[2],
    basis.x[1] * view[0] + basis.y[1] * view[1] + basis.z[1] * view[2],
    basis.x[2] * view[0] + basis.y[2] * view[1] + basis.z[2] * view[2],
  ];
  const box = boxHit(eye, direction);
  const sphere = sphereHit(eye, direction);
  const hits = [
    box === null ? null : { ...box, kind: "box", colour: [...BOX_COLOR] },
    sphere === null
      ? null
      : { ...sphere, kind: "sphere", colour: [...SPHERE_COLOR] },
  ].filter((hit) => hit !== null);
  if (hits.length === 0)
    return {
      kind: "background",
      colour: [...CLEAR],
      depth: 1,
      normal: [0.5, 0.5, 0.5],
    };
  const best = hits.reduce((a, b) => (a.distance <= b.distance ? a : b));
  return {
    kind: best.kind,
    colour: best.colour.slice(0, 3),
    depth: windowDepth(best.distance),
    normal: packNormalToRGB([
      dot(best.normal, basis.x),
      dot(best.normal, basis.y),
      dot(best.normal, basis.z),
    ]),
  };
}

/**
 * The second pose's whole image set as the trace oracle's `TraceImages`:
 * `colour` RGBA (alpha 1), `depth` the window-depth red channel, `normal` the
 * packed view normals with reflectivity 1 in alpha — the same shape
 * `analyticImages()` returns for the harness pose.
 *
 * @param {number[]} [eye]
 * @param {number[]} [target]
 */
export function reflectiveImages(
  eye = REFLECTIVE_EYE,
  target = REFLECTIVE_TARGET,
) {
  const basis = reflectiveBasis(eye, target);
  const colour = new Array(SIZE * SIZE * 4);
  const depth = new Array(SIZE * SIZE);
  const normal = new Array(SIZE * SIZE * 4);
  for (let by = 0; by < SIZE; by++)
    for (let bx = 0; bx < SIZE; bx++) {
      const texel = reflectiveSceneTexel(eye, basis, bx, by);
      const offset = 4 * (by * SIZE + bx);
      colour[offset] = texel.colour[0];
      colour[offset + 1] = texel.colour[1];
      colour[offset + 2] = texel.colour[2];
      colour[offset + 3] = 1;
      depth[by * SIZE + bx] = texel.depth;
      normal[offset] = texel.normal[0];
      normal[offset + 1] = texel.normal[1];
      normal[offset + 2] = texel.normal[2];
      normal[offset + 3] = 1;
    }
  return { colour, depth, normal };
}

/**
 * The settings the reflective row draws. `maxDistance` 2 and `thickness` 0.5
 * are inside r187's sensible range for this scene (the box and the sphere are
 * two units apart, and the band has to span the reflected surface's own depth
 * slope); both are row values, not tolerances.
 */
export const REFLECTIVE_SETTINGS = Object.freeze({
  maxDistance: 2,
  thickness: 0.5,
  opacity: 1,
});

/** The texels the reflective row samples: six texels on each engine's hits. */
export const REFLECTIVE_TEXELS = Object.freeze([
  { name: "box-face-reflects-sphere", bx: 18, by: 13 },
  { name: "box-face-reflects-sphere-left", bx: 18, by: 11 },
  { name: "box-interior-hit", bx: 20, by: 10 },
  { name: "box-adjacent-hit", bx: 19, by: 12 },
  { name: "box-partial-hit", bx: 18, by: 10 },
]);

export { NEAR, FAR };
