// Independent CPU oracle for the r187 shadow-node constructor rows. This file
// imports neither fourJS nor three: it owns the fixture's authored constants and
// evaluates r187's shadow-node semantics — the shadow camera's orthographic
// depth mapping, the per-fragment compare against the stored texel, and the
// point path's `getPointShadowDepthFn` reference depth with the cube face's
// largest-absolute-component divide — per sampled pixel.

/** The one-row target; every sampled pixel sits on the quad's center height. */
export const TARGET_SIZE = 8;

/** The shared directional light and its shadow camera. */
export const DIRECTIONAL = {
  position: [0, 0, 2],
  near: 0.1,
  far: 2.6,
  extent: 1,
  mapSize: 16,
  bias: 0,
};

/**
 * The directional blocker: a half-plane at 0.5 units from the light covering
 * world x in [minX, maxX] and every y, so the stored map varies across x only
 * and the rows stay portable between the engines' texel-row conventions.
 */
export const BLOCKER = { minX: -1, maxX: 0, distance: 0.5 };

/** The point light, its shadow camera (r187's PointLightShadow defaults) and map. */
export const POINT = {
  position: [0, 0, 2],
  near: 0.5,
  far: 500,
  bias: 0,
  mapSize: 64,
};

/**
 * The point blocker: an axis-aligned box. Its silhouette on the quad sits near
 * x = -1/3; both engines shadow the same texels, and the rows exclude the
 * transition band where the engine's own tap filter blends (see the check).
 */
export const BOX = { min: [-2.2, -2, 0.8], max: [-0.2, 2, 1.2] };

/** The transition half-band, in world units, excluded from the engine-equality asserts. */
export const EDGE_MARGIN = 0.15;

/** Orthographic stored depth for a surface `distance` units in front of the light. */
function orthoDepth(distance, near, far) {
  return (near - distance) / (near - far);
}

/** Slab-test entry distance of a ray from `origin` along `dir` into the box, or null. */
function rayBoxEntry(origin, dir, box) {
  let entry = -Infinity;
  let exit = Infinity;
  for (let axis = 0; axis < 3; axis += 1) {
    const d = dir[axis];
    if (d === 0) {
      if (origin[axis] < box.min[axis] || origin[axis] > box.max[axis])
        return null;
      continue;
    }
    let a = (box.min[axis] - origin[axis]) / d;
    let b = (box.max[axis] - origin[axis]) / d;
    if (a > b) [a, b] = [b, a];
    entry = Math.max(entry, a);
    exit = Math.min(exit, b);
  }
  if (entry > exit || exit <= 0) return null;
  return Math.max(entry, 0);
}

/**
 * One directional row at a continuous world x: the r187 `ShadowNode` pipeline.
 * The fragment's shadow coordinate projects its (possibly displaced) world
 * position through the shadow camera; the compare is against the stored texel
 * under the coordinate, where the blocker's surface holds its orthographic
 * depth and every other texel holds the depth clear value of one.
 */
export function expectedDirectionalAt(xq, row) {
  const lookupX = xq + (row.displaced ?? 0);
  const extent = row.extent ?? DIRECTIONAL.extent;
  const u = (lookupX / extent) * 0.5 + 0.5;
  const fragmentDepth = orthoDepth(2, DIRECTIONAL.near, DIRECTIONAL.far);
  if (u < 0 || u > 1 || fragmentDepth > 1) return 1;
  const column = Math.min(
    Math.floor(u * DIRECTIONAL.mapSize),
    DIRECTIONAL.mapSize - 1,
  );
  const centerU = (column + 0.5) / DIRECTIONAL.mapSize;
  const worldX = (centerU * 2 - 1) * extent;
  const blocked = worldX >= BLOCKER.minX && worldX <= BLOCKER.maxX;
  const stored = blocked
    ? orthoDepth(BLOCKER.distance, DIRECTIONAL.near, DIRECTIONAL.far)
    : 1;
  return fragmentDepth <= stored ? 1 : 0;
}

/** Samples the directional oracle at a pixel center. */
export function expectedDirectionalPixel(pixelX, row) {
  return expectedDirectionalAt(((pixelX + 0.5) / TARGET_SIZE) * 2 - 1, row);
}

/**
 * One point row at a continuous world x: the r187 `PointShadowNode` pipeline.
 * The reference depth is r187's `getPointShadowDepthFn` — `far/(far-near) +
 * bias` minus `(near*far)/((far-near)*viewZ)` for the fragment's largest
 * absolute offset component — and the stored texel is the one the fragment's
 * cube direction lands on, holding the nearest box hit of that texel's center
 * ray evaluated with the same depth function.
 */
export function expectedPointAt(xq, row) {
  const light = row.light ?? POINT.position;
  const near = POINT.near;
  const far = POINT.far;
  const depthA = far / (far - near) + POINT.bias;
  const nearFar = (near * far) / (far - near);
  const offset = [xq - light[0], -light[1], -light[2]];
  const viewZ = Math.max(...offset.map(Math.abs));
  const distance = Math.hypot(...offset);
  const reference = depthA - nearFar / viewZ;
  const direction = offset.map((value) => value / distance);
  // The GL cube-map convention for the -Z face:
  // s = 0.5*(1 - x/|z|) and t = 0.5*(1 - y/|z|).
  const s = 0.5 * (1 - direction[0] / Math.abs(direction[2]));
  const t = 0.5 * (1 - direction[1] / Math.abs(direction[2]));
  const column = Math.min(Math.floor(s * POINT.mapSize), POINT.mapSize - 1);
  const texelRow = Math.min(Math.floor(t * POINT.mapSize), POINT.mapSize - 1);
  const centerDx = 1 - 2 * ((column + 0.5) / POINT.mapSize);
  const centerDy = 1 - 2 * ((texelRow + 0.5) / POINT.mapSize);
  const ray = [centerDx, centerDy, -1];
  const entry = rayBoxEntry(light, ray, BOX);
  let stored = 1;
  if (entry !== null) {
    const hitDistance = entry * Math.hypot(centerDx, centerDy, 1);
    const hitMaxAbs = Math.max(...ray.map((value) => Math.abs(value * entry)));
    stored = depthA - nearFar / (hitDistance * hitMaxAbs);
  }
  return reference <= stored ? 1 : 0;
}

/** Samples the point oracle at a pixel center. */
export function expectedPointPixel(pixelX, row) {
  return expectedPointAt(((pixelX + 0.5) / TARGET_SIZE) * 2 - 1, row);
}

/**
 * The world-x positions where a row's CPU mask can transition: the blocker
 * edge (shifted by a displaced lookup), the custom frustum's left edge, and,
 * for point rows, the bisected silhouette boundary of the box.
 */
export function rowMaskEdges(row) {
  const extent = row.extent ?? DIRECTIONAL.extent;
  const edges = [];
  if (row.kind === "point") {
    const edge = pointMaskEdge(row);
    if (edge !== null) edges.push(edge);
    return edges;
  }
  edges.push(BLOCKER.maxX - (row.displaced ?? 0));
  if (row.extent !== undefined) edges.push(-extent);
  return edges;
}

/** Bisects the point oracle's shadow boundary between the quad's ends. */
function pointMaskEdge(row) {
  if (expectedPointAt(-1, row) !== 0 || expectedPointAt(1, row) !== 1)
    return null;
  let low = -1;
  let high = 1;
  while (high - low > 1e-4) {
    const middle = (low + high) / 2;
    if (expectedPointAt(middle, row) === 0) low = middle;
    else high = middle;
  }
  return (low + high) / 2;
}
