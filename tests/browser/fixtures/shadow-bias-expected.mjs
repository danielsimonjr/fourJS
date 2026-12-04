// Independent CPU oracle for the r187 shadow-bias semantics (#1454). This file
// imports neither fourJS nor three: it owns the fixture's authored constants and
// evaluates r187's receiver arithmetic — `ShadowNode.setupShadowCoord`'s
// `coordZ.add(bias)` (forward) and `getPointShadowDepthFn`'s raw bias addend —
// per sampled pixel, in the shadow map's own windowed `[0, 1]` depth space.
//
// r187's rule, spelled out: the receiver claims the depth `f(viewZ) + bias`,
// where `f` is the shadow camera's windowed perspective (or linear
// orthographic) depth mapping, and a fragment is lit when the stored occluder
// depth is at least the claimed depth. `normalBias` displaces the lookup
// position along the fragment's world normal before the projection, so for the
// perspective lights it rotates the ray as well as raising it. A positive bias
// therefore *darkens* (demands deeper occluders) — the sign three's own
// examples exploit with small negative values.
//
// The old fourJS reading this packet replaces ("the scaled interpretation")
// subtracted `bias * (far − near)` from the receiver's view-space depth before
// the same mapping (and subtracted `bias` from the receiver on the raw paths),
// which moves the shadow edge the other way. Every nonzero-bias row here has a
// `scaled` companion mask computed with that old arithmetic, and the check
// asserts the two disagree outside the tap-filter transition band, so a fourJS
// that still scales or subtracts fails the row.

/** The one-row target; every sampled pixel sits on the quad's center height. */
export const TARGET_SIZE = 32;

/** The receiver plane: `z = 0`, world x and y in `[-1, 1]`, normal `+z`. */
export const RECEIVER_Z = 0;

/** Edge half-band (world units) excluded from the engine tap-filter comparisons. */
export const EDGE_MARGIN = 0.1;

/**
 * The shared blocker for the directional and spot probes: a plane tilted about
 * the Y axis whose depth sweeps across the receiver plane, so the shadow edge
 * is where the blocker's depth equals the (possibly displaced) lookup depth.
 * In world space the wall is `z = z0 + slope * x` over `x` in `[minX, maxX]`
 * and full height; the casters build it from a `planeGeometry` rotated about Y.
 */
export const PLANE = {
  z0: 0.4,
  slope: 1.2,
  minX: -1.6,
  maxX: 2.3,
  height: 4,
};

/** The caster mesh's Y rotation and size that realize {@link PLANE} in world space. */
export const PLANE_MESH = {
  rotationY: -Math.atan(PLANE.slope),
  centerX: 0.35,
  centerZ: PLANE.z0 + PLANE.slope * 0.35,
  width: (PLANE.maxX - PLANE.minX) / Math.cos(Math.atan(PLANE.slope)),
};

/** The directional light, its shadow camera, and the designed biases. */
export const DIRECTIONAL = {
  position: [0, 0, 2],
  extent: 1,
  mapSize: 96,
  near: 0.1,
  far: 2.6,
  bias: 0.08,
  normalBias: 0.5,
};

/** The spot light, its shadow camera (fov = 2 * angle), and the designed biases.
 *
 * The half-angle's tangent is 1/sqrt(2) — deliberately irrational, so the
 * perspective uv of a receiver pixel center never lands exactly on a shadow
 * texel boundary, where nearest sampling is implementation-defined. The
 * directional's linear mapping is kept exact instead: with `mapSize` 96 and a
 * 32-pixel target every receiver pixel center is exactly a texel center. */
export const SPOT = {
  position: [0, 0, 2],
  angle: Math.atan(1 / Math.SQRT2),
  mapSize: 96,
  near: 0.3,
  far: 6,
  bias: 0.05,
  normalBias: 0.4,
};

/** The point light, its shadow camera, and the designed biases. */
export const POINT = {
  position: [0, 0, 3],
  normalLight: [0, 0, 3],
  movedLight: [1.4, 0, 3],
  mapSize: 96,
  near: 0.5,
  far: 4.5,
  biasNegative: -0.04,
  biasPositive: 0.04,
  normalBias: 0.6,
};

/** The directional rows the single-map probe renders. */
export const DIRECTIONAL_ROWS = [
  { name: "dir-bias-zero", kind: "directional", bias: 0, normalBias: 0 },
  {
    name: "dir-bias-negative",
    kind: "directional",
    bias: -DIRECTIONAL.bias,
    normalBias: 0,
  },
  {
    name: "dir-bias-positive",
    kind: "directional",
    bias: DIRECTIONAL.bias,
    normalBias: 0,
  },
  {
    name: "dir-normal-bias",
    kind: "directional",
    bias: 0,
    normalBias: DIRECTIONAL.normalBias,
  },
  {
    name: "dir-bias-positive-reversed",
    kind: "directional",
    bias: DIRECTIONAL.bias,
    normalBias: 0,
    reversed: true,
  },
];

/** The directional rows the atlas probe renders (the cascade tile branch). */
export const ATLAS_DIRECTIONAL_ROWS = [
  { name: "dir-atlas-bias-zero", kind: "directional", bias: 0, normalBias: 0 },
  {
    name: "dir-atlas-bias-positive",
    kind: "directional",
    bias: DIRECTIONAL.bias,
    normalBias: 0,
  },
];

/** The spot rows the atlas probe renders. */
export const SPOT_ROWS = [
  { name: "spot-bias-zero", kind: "spot", bias: 0, normalBias: 0 },
  { name: "spot-bias-negative", kind: "spot", bias: -SPOT.bias, normalBias: 0 },
  { name: "spot-bias-positive", kind: "spot", bias: SPOT.bias, normalBias: 0 },
  {
    name: "spot-normal-bias",
    kind: "spot",
    bias: 0,
    normalBias: SPOT.normalBias,
  },
];

/** The point rows the point probe renders. */
export const POINT_ROWS = [
  { name: "point-bias-zero", kind: "point", bias: 0, normalBias: 0 },
  {
    name: "point-bias-negative",
    kind: "point",
    bias: POINT.biasNegative,
    normalBias: 0,
  },
  {
    name: "point-bias-positive",
    kind: "point",
    bias: POINT.biasPositive,
    normalBias: 0,
  },
  {
    name: "point-normal-bias",
    kind: "point",
    bias: 0,
    normalBias: POINT.normalBias,
    light: POINT.movedLight,
  },
];

/** Windowed depth of a surface `distance` view units in front of an orthographic shadow camera. */
function orthoDepth(distance, near, far) {
  return (distance - near) / (far - near);
}

/** Windowed depth of a surface `distance` view units in front of a perspective shadow camera. */
function perspDepth(distance, near, far) {
  return (far * (distance - near)) / ((far - near) * distance);
}

/**
 * Where the tilted wall's surface crosses the depth the lookup at
 * `lookupZ` claims: the shadow edge sits at the wall's `x` there, because the
 * blocker shadows exactly the lookups whose ray reaches the wall nearer than
 * the lookup's own depth.
 */
function wallCrossingX(lookupZ, z0, slope) {
  return (lookupZ - z0) / slope;
}

/** Whether a wall point is inside the caster quad the engines rasterize. */
function withinWall(x, wall) {
  return x >= wall.minX && x <= wall.maxX;
}

/**
 * One directional row at a continuous world x: r187's orthographic shadow
 * camera. The lookup (displaced along `+z` by the row's normalBias) projects
 * to the map column under `u`; the stored texel holds the wall's depth at the
 * texel center, or the clear value 1 where the wall is outside the shadow
 * camera's depth range.
 */
export function expectedDirectionalAt(xq, row) {
  const nb = row.normalBias ?? 0;
  const lookupZ = RECEIVER_Z + nb;
  const viewZ = DIRECTIONAL.position[2] - lookupZ;
  const fragmentDepth = orthoDepth(viewZ, DIRECTIONAL.near, DIRECTIONAL.far);
  const reference = fragmentDepth + (row.bias ?? 0);
  // r187's frustum test runs on the biased reference.
  if (reference > 1) return 1;
  const u = (xq / DIRECTIONAL.extent) * 0.5 + 0.5;
  if (u < 0 || u > 1) return 1;
  const column = Math.min(
    Math.floor(u * DIRECTIONAL.mapSize),
    DIRECTIONAL.mapSize - 1,
  );
  const centerU = (column + 0.5) / DIRECTIONAL.mapSize;
  const worldX = (centerU * 2 - 1) * DIRECTIONAL.extent;
  const wallZ = PLANE.z0 + PLANE.slope * worldX;
  const wallViewZ = DIRECTIONAL.position[2] - wallZ;
  const rendered =
    withinWall(worldX, PLANE) &&
    wallViewZ >= DIRECTIONAL.near &&
    wallViewZ <= DIRECTIONAL.far;
  const stored = rendered
    ? orthoDepth(wallViewZ, DIRECTIONAL.near, DIRECTIONAL.far)
    : 1;
  return stored >= reference ? 1 : 0;
}

/**
 * One spot row at a continuous world x: r187's perspective spot shadow
 * camera. The displaced lookup rotates the ray (its view distance shrinks by
 * the normalBias), so both the sampled column and the reference depth move.
 */
export function expectedSpotAt(xq, row) {
  const nb = row.normalBias ?? 0;
  const lookupZ = RECEIVER_Z + nb;
  const viewZ = SPOT.position[2] - lookupZ;
  const fragmentDepth = perspDepth(viewZ, SPOT.near, SPOT.far);
  const reference = fragmentDepth + (row.bias ?? 0);
  if (reference > 1) return 1;
  const tanHalf = Math.tan(SPOT.angle);
  const ndcX = xq / (viewZ * tanHalf);
  const u = ndcX * 0.5 + 0.5;
  if (u < 0 || u > 1) return 1;
  const column = Math.min(Math.floor(u * SPOT.mapSize), SPOT.mapSize - 1);
  const centerX = (2 * ((column + 0.5) / SPOT.mapSize) - 1) * viewZ * tanHalf;
  // The texel-center ray from the light at the origin's x: view distance q,
  // x = centerX * q / viewZ. It hits the wall where
  // 2 - q = z0 + slope * centerX * q / viewZ.
  const denominator = 1 + (PLANE.slope * centerX) / viewZ;
  if (denominator <= 0) return 1;
  const hitViewZ = (SPOT.position[2] - PLANE.z0) / denominator;
  const wallX = (centerX * hitViewZ) / viewZ;
  const rendered =
    withinWall(wallX, PLANE) && hitViewZ >= SPOT.near && hitViewZ <= SPOT.far;
  const stored = rendered ? perspDepth(hitViewZ, SPOT.near, SPOT.far) : 1;
  return stored >= reference ? 1 : 0;
}

/**
 * One point row at a continuous world x: r187's `PointShadowNode`. The
 * reference depth is `getPointShadowDepthFn`'s — `far/(far-near) + bias` minus
 * `(near*far)/((far-near)*viewZ)` for the lookup's largest absolute offset
 * component — evaluated against the stored cube texel, which holds the wall
 * depth of the texel-center ray (bias-free: the caster pass never sees the
 * receiver's bias).
 */
export function expectedPointAt(xq, row) {
  const nb = row.normalBias ?? 0;
  const light = row.light ?? POINT.normalLight;
  const shadowPosition = [xq - light[0], -light[1], RECEIVER_Z + nb - light[2]];
  const viewZ = Math.max(...shadowPosition.map(Math.abs));
  const distance = Math.hypot(...shadowPosition);
  const near = POINT.near;
  const far = POINT.far;
  const depthRange = far - near;
  const nearFar = (near * far) / depthRange;
  // r187's frustum guard runs on the lookup's view distance, not the reference.
  if (viewZ < near || viewZ > far) return 1;
  const reference = far / depthRange + (row.bias ?? 0) - nearFar / viewZ;
  const direction = shadowPosition.map((value) => value / distance);
  // The GL cube-map convention for the -Z face:
  // s = 0.5*(1 - x/|z|) and t = 0.5*(1 - y/|z|).
  const s = 0.5 * (1 - direction[0] / Math.abs(direction[2]));
  const t = 0.5 * (1 - direction[1] / Math.abs(direction[2]));
  if (s < 0 || s > 1 || t < 0 || t > 1) return 1;
  const column = Math.min(Math.floor(s * POINT.mapSize), POINT.mapSize - 1);
  const texelRow = Math.min(Math.floor(t * POINT.mapSize), POINT.mapSize - 1);
  const centerDx = 1 - 2 * ((column + 0.5) / POINT.mapSize);
  const centerDy = 1 - 2 * ((texelRow + 0.5) / POINT.mapSize);
  const ray = [centerDx, centerDy, -1];
  // Texel-center ray from the light: view distance e, x offset = centerDx * e.
  // It hits the wall where 3 - e = z0 + slope * centerDx * e.
  const denominator = 1 + PLANE.slope * centerDx;
  let stored = 1;
  if (denominator > 0) {
    const numerator = light[2] - PLANE.z0 - PLANE.slope * light[0];
    const hitViewZ = numerator / denominator;
    const wallX = light[0] + centerDx * hitViewZ;
    const rendered =
      withinWall(wallX, PLANE) &&
      hitViewZ >= POINT.near &&
      hitViewZ <= POINT.far;
    if (rendered) {
      stored = far / depthRange - nearFar / hitViewZ;
    }
  }
  return reference <= stored ? 1 : 0;
}

/** Samples a row's CPU mask at every target pixel. */
export function expectedRow(kind, row) {
  const evaluate =
    kind === "point"
      ? expectedPointAt
      : kind === "spot"
        ? expectedSpotAt
        : expectedDirectionalAt;
  return Array.from({ length: TARGET_SIZE }, (_, pixel) =>
    evaluate(((pixel + 0.5) / TARGET_SIZE) * 2 - 1, row),
  );
}

/**
 * The old fourJS reading's mask for the same row: `shadowReceiverDepth`
 * subtracted `bias * (far - near)` from the receiver's view depth before the
 * perspective mapping (and the raw paths subtracted `bias` from the receiver's
 * windowed depth), which moves the edge the opposite way. The check asserts
 * this mask differs from the raw one outside the transition band, so a fourJS
 * that still scales or subtracts fails.
 */
export function scaledRow(kind, row) {
  const evaluate =
    kind === "point"
      ? scaledPointAt
      : kind === "spot"
        ? scaledSpotAt
        : scaledDirectionalAt;
  return Array.from({ length: TARGET_SIZE }, (_, pixel) =>
    evaluate(((pixel + 0.5) / TARGET_SIZE) * 2 - 1, row),
  );
}

/** The old fourJS directional receiver: the windowed depth minus the bias. */
function scaledDirectionalAt(xq, row) {
  const nb = row.normalBias ?? 0;
  const viewZ = DIRECTIONAL.position[2] - (RECEIVER_Z + nb);
  const fragmentDepth = orthoDepth(viewZ, DIRECTIONAL.near, DIRECTIONAL.far);
  const claimed = fragmentDepth - (row.bias ?? 0);
  if (claimed > 1) return 1;
  const u = (xq / DIRECTIONAL.extent) * 0.5 + 0.5;
  if (u < 0 || u > 1) return 1;
  const column = Math.min(
    Math.floor(u * DIRECTIONAL.mapSize),
    DIRECTIONAL.mapSize - 1,
  );
  const worldX =
    (2 * ((column + 0.5) / DIRECTIONAL.mapSize) - 1) * DIRECTIONAL.extent;
  const wallZ = PLANE.z0 + PLANE.slope * worldX;
  const wallViewZ = DIRECTIONAL.position[2] - wallZ;
  const rendered =
    withinWall(worldX, PLANE) &&
    wallViewZ >= DIRECTIONAL.near &&
    wallViewZ <= DIRECTIONAL.far;
  const stored = rendered
    ? orthoDepth(wallViewZ, DIRECTIONAL.near, DIRECTIONAL.far)
    : 1;
  return stored >= claimed ? 1 : 0;
}

/** The old fourJS spot receiver: the view depth shrinks by bias * (far - near). */
function scaledSpotAt(xq, row) {
  const nb = row.normalBias ?? 0;
  const viewZ = SPOT.position[2] - (RECEIVER_Z + nb);
  const shifted = Math.max(
    viewZ - (row.bias ?? 0) * (SPOT.far - SPOT.near),
    SPOT.near,
  );
  const claimed = perspDepth(shifted, SPOT.near, SPOT.far);
  if (claimed > 1) return 1;
  const tanHalf = Math.tan(SPOT.angle);
  const ndcX = xq / (viewZ * tanHalf);
  const u = ndcX * 0.5 + 0.5;
  if (u < 0 || u > 1) return 1;
  const column = Math.min(Math.floor(u * SPOT.mapSize), SPOT.mapSize - 1);
  const centerX = (2 * ((column + 0.5) / SPOT.mapSize) - 1) * viewZ * tanHalf;
  const denominator = 1 + (PLANE.slope * centerX) / viewZ;
  if (denominator <= 0) return 1;
  const hitViewZ = (SPOT.position[2] - PLANE.z0) / denominator;
  const wallX = (centerX * hitViewZ) / viewZ;
  const rendered =
    withinWall(wallX, PLANE) && hitViewZ >= SPOT.near && hitViewZ <= SPOT.far;
  const stored = rendered ? perspDepth(hitViewZ, SPOT.near, SPOT.far) : 1;
  return stored >= claimed ? 1 : 0;
}

/** The old fourJS point receiver: the view distance shrinks by bias * (far - near). */
function scaledPointAt(xq, row) {
  const nb = row.normalBias ?? 0;
  const light = row.light ?? POINT.normalLight;
  const shadowPosition = [xq - light[0], -light[1], RECEIVER_Z + nb - light[2]];
  const viewZ = Math.max(...shadowPosition.map(Math.abs));
  const near = POINT.near;
  const far = POINT.far;
  const depthRange = far - near;
  if (viewZ < near || viewZ > far) return 1;
  const shifted = Math.max(viewZ - (row.bias ?? 0) * depthRange, near);
  const claimed = far / depthRange - (near * far) / (depthRange * shifted);
  const distance = Math.hypot(...shadowPosition);
  const direction = shadowPosition.map((value) => value / distance);
  const s = 0.5 * (1 - direction[0] / Math.abs(direction[2]));
  const t = 0.5 * (1 - direction[1] / Math.abs(direction[2]));
  if (s < 0 || s > 1 || t < 0 || t > 1) return 1;
  const column = Math.min(Math.floor(s * POINT.mapSize), POINT.mapSize - 1);
  const texelRow = Math.min(Math.floor(t * POINT.mapSize), POINT.mapSize - 1);
  const centerDx = 1 - 2 * ((column + 0.5) / POINT.mapSize);
  const centerDy = 1 - 2 * ((texelRow + 0.5) / POINT.mapSize);
  const denominator = 1 + PLANE.slope * centerDx;
  let stored = 1;
  if (denominator > 0) {
    const numerator = light[2] - PLANE.z0 - PLANE.slope * light[0];
    const hitViewZ = numerator / denominator;
    const wallX = light[0] + centerDx * hitViewZ;
    const rendered =
      withinWall(wallX, PLANE) &&
      hitViewZ >= POINT.near &&
      hitViewZ <= POINT.far;
    if (rendered) {
      stored = far / depthRange - (near * far) / (depthRange * hitViewZ);
    }
  }
  return claimed <= stored ? 1 : 0;
}

/**
 * The world-x positions where a row's CPU mask can transition: the wall's
 * crossing of the (possibly displaced) lookup depth, and the wall's clipping
 * boundaries. The check excludes samples within `EDGE_MARGIN` of any of them
 * from the engine-equality asserts.
 */
export function rowMaskEdges(kind, row) {
  const mask = expectedRow(kind, row);
  const edges = [];
  for (let pixel = 1; pixel < TARGET_SIZE; pixel += 1) {
    if (mask[pixel] !== mask[pixel - 1]) {
      const x0 = ((pixel - 0.5) / TARGET_SIZE) * 2 - 1;
      const x1 = ((pixel + 0.5) / TARGET_SIZE) * 2 - 1;
      edges.push((x0 + x1) / 2);
    }
  }
  return edges;
}
