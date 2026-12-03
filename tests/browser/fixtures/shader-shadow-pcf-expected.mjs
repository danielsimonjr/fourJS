/**
 * Independent expected values for the r187 PCF and point disk shadow filters.
 *
 * Nothing here imports fourJS or three: the two helpers r187 builds both
 * filters from — `interleavedGradientNoise` and `vogelDiskSample` from
 * `nodes/utils/PostProcessingUtils.js` — are transcribed, and the compare is
 * r187's `TextureNode` fallback `step(reference, stored)` for a forward depth
 * map (a `LessEqualCompare` depth texture).
 *
 * ## Planar filter
 *
 * The planar map is a 4×4 depth texture whose texel depth depends on its
 * column: 0.25 in columns 0 and 2, 0.75 in columns 1 and 3. Every fragment
 * reads five Vogel taps around `shadowCoord.xy`, rotated by that fragment's own
 * interleaved gradient noise, and the result is the mean of the five compares.
 * A kernel with a fixed rotation, a dropped tap, or a 3×3 box sum produces a
 * different number here.
 *
 * ## Point filter
 *
 * The point map is a shadow cube with one stored depth per face in r187's
 * +X, −X, +Y, −Y, +Z, −Z order. Each tap's direction re-enters the cube map,
 * and its reference depth is `depthA + depthB / maxAbs`, where `depthA` is
 * `far / (far - near) + bias` and `depthB` is
 * `-(near * far) / ((far - near) * distance)`. That `maxAbs` divide is the
 * perspective divide a cube face applies to an off-axis tap; dropping it
 * compares every tap against the center reference instead.
 */

/** r187's golden angle in `vogelDiskSample`, `2π · (2 − φ)`. */
const GOLDEN_ANGLE = 2.399963229728653;

/** r187's `interleavedGradientNoise(position)`. */
function interleavedGradientNoise(x, y) {
  const dot = x * 0.06711056 + y * 0.00583715;
  const first = dot - Math.floor(dot);
  const scaled = 52.9829189 * first;
  return scaled - Math.floor(scaled);
}

/** r187's `vogelDiskSample(index, count, phi)` — a point on the unit disk. */
function vogelDiskSample(index, count, phi) {
  const r = Math.sqrt((index + 0.5) / count);
  const theta = index * GOLDEN_ANGLE + phi;
  return [Math.cos(theta) * r, Math.sin(theta) * r];
}

/** The disk rotation r187 derives at pixel centre `column + 0.5` on row 0. */
export function fragmentRotation(column) {
  return interleavedGradientNoise(column + 0.5, 0.5) * 2 * Math.PI;
}

/**
 * The disk rotation r187 derives at pixel centre `column + 0.5`, `y` pixel
 * centres from the top. r187's `screenCoordinate` measures `y` downward on
 * both of its builds, so a two-row target rotates its top row with `y = 0.5`
 * and its bottom row with `y = 1.5`; fourJS's `fragmentPixel` measures `y`
 * upward, so the matching fourJS rotation passes
 * `interleavedGradientNoise(x, height - y) * 2π` explicitly.
 */
export function fragmentRotationAt(column, y) {
  return interleavedGradientNoise(column + 0.5, y) * 2 * Math.PI;
}

/** The planar map's size in texels. */
export const PCF_MAP_SIZE = 4;
/** The shadow coordinate both filters read; `z` is the row's reference. */
export const PCF_SHADOW_UV = [0.4375, 0.4225];

/** The planar map's stored depth in `column` — 0.25 on even, 0.75 on odd. */
export function planarDepth(column) {
  return column % 2 === 0 ? 0.25 : 0.75;
}

/**
 * One planar PCF row: the five tap compares and their mean for the fragment in
 * `column` at reference `reference`, with the disk scaled by
 * `radius / mapSize` texels.
 */
export function expectedPcf(
  column,
  reference,
  { radius = 1.25, mapSize = PCF_MAP_SIZE, uv = PCF_SHADOW_UV, y = 0.5 } = {},
) {
  const phi = fragmentRotationAt(column, y);
  const texel = radius / mapSize;
  const taps = [];
  for (let index = 0; index < 5; index += 1) {
    const sample = vogelDiskSample(index, 5, phi);
    const u = uv[0] + sample[0] * texel;
    const tx = Math.min(mapSize - 1, Math.max(0, Math.floor(u * mapSize)));
    taps.push(planarDepth(tx) >= reference ? 1 : 0);
  }
  return {
    taps,
    result: taps.reduce((sum, tap) => sum + tap, 0) / taps.length,
  };
}

/**
 * One planar PCF cell on a **non-square** map whose stored depth depends on
 * the row: r187 scales the disk per axis — `texelSize = 1 / mapSize` as a
 * `vec2` — so the `x` offsets step by `radius / mapSize.x` texels and the `y`
 * offsets by `radius / mapSize.y`. A helper that scales both axes with one
 * scalar lands on different rows here.
 */
export function expectedPcfRows(
  column,
  reference,
  {
    radius = 1.25,
    mapSize = [4, 8],
    uv = PCF_SHADOW_UV,
    y = 0.5,
    rowDepth,
  } = {},
) {
  const phi = fragmentRotationAt(column, y);
  const taps = [];
  for (let index = 0; index < 5; index += 1) {
    const sample = vogelDiskSample(index, 5, phi);
    const u = uv[0] + sample[0] * (radius / mapSize[0]);
    const v = uv[1] + sample[1] * (radius / mapSize[1]);
    const tx = Math.min(
      mapSize[0] - 1,
      Math.max(0, Math.floor(u * mapSize[0])),
    );
    const ty = Math.min(
      mapSize[1] - 1,
      Math.max(0, Math.floor(v * mapSize[1])),
    );
    taps.push(rowDepth(tx, ty) >= reference ? 1 : 0);
  }
  return {
    taps,
    result: taps.reduce((sum, tap) => sum + tap, 0) / taps.length,
  };
}

/**
 * The cube stores one depth on every face. Disk taps that cross a cube-map
 * edge therefore read the same value, which is what makes the rows portable
 * between r187's WebGL and WebGPU builds: those two disagree about which face
 * a +Z-ish direction reads, and a per-face map would make the expected value
 * build-dependent. The `maxAbs` divide is load-bearing on the nonzero-radius
 * point rows at distance 1.5: dropping it (equivalent to forcing `maxAbs = 1`)
 * raises every tap's reference so the stored 0.2791 fails the compare and the
 * mixed means (0.2–0.6) collapse to 0. The radius-zero row at 1.5 also moves
 * (1 → 0) because the centre direction's largest component is 0.8, not 1. The
 * radius-zero rows at three and four units stay dark either way.
 */
export const CUBE_FACE_DEPTH = 0.2791;

/** The light-to-fragment direction both point rows share. */
export const POINT_DIRECTION = [0, 0.6, 0.8];

/** The cube face r187's `cubeTexture` selects for a direction. */
export function cubeFace([x, y, z]) {
  const ax = Math.abs(x),
    ay = Math.abs(y),
    az = Math.abs(z);
  if (ax >= ay && ax >= az) return x >= 0 ? 0 : 1;
  if (ay >= az) return y >= 0 ? 2 : 3;
  return z >= 0 ? 4 : 5;
}

/** Normalizes a vector the way the shader's `normalize` does. */
function normalize([x, y, z]) {
  const length = Math.sqrt(x * x + y * y + z * z);
  return [x / length, y / length, z / length];
}

/** Right-handed cross product, r187's `cross`. */
function cross([ax, ay, az], [bx, by, bz]) {
  return [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
}

/**
 * One point PCF row: the five tap compares, their mean, and the face each tap
 * landed on.
 *
 * `radius = 0` collapses every tap onto the center reference, so the row is the
 * single `LessEqualCompare` and must match the planar boundary rows exactly.
 * The tangent frame is r187's: `cross(bd3D, +Y)` when `|x| > |z|`, otherwise
 * `cross(bd3D, +X)`, then `cross(bd3D, tangent)`.
 */
export function expectedPointShadow(
  column,
  distance,
  {
    direction = POINT_DIRECTION,
    radius = 0,
    mapSize = PCF_MAP_SIZE,
    near = 1,
    far = 5,
    bias = 0,
    faceDepth = CUBE_FACE_DEPTH,
    /** When true, skip the per-tap divide (`maxAbs = 1`) to pin that it matters. */
    dropMaxAbs = false,
  } = {},
) {
  const unit = normalize(direction);
  const absolute = unit.map(Math.abs);
  const axis = absolute[0] > absolute[2] ? [0, 1, 0] : [1, 0, 0];
  const tangent = normalize(cross(unit, axis));
  const bitangent = cross(unit, tangent);
  const texel = radius / mapSize;
  const phi = fragmentRotation(column);
  const depthA = far / (far - near) + bias;
  const depthB = -(near * far) / ((far - near) * distance);
  const taps = [];
  const faces = [];
  const references = [];
  for (let index = 0; index < 5; index += 1) {
    const sample = vogelDiskSample(index, 5, phi);
    const tap = unit.map(
      (value, component) =>
        value +
        (tangent[component] * sample[0] + bitangent[component] * sample[1]) *
          texel,
    );
    const maxAbs = dropMaxAbs ? 1 : Math.max(...tap.map(Math.abs));
    const reference = depthA + depthB / maxAbs;
    faces.push(cubeFace(tap));
    references.push(reference);
    taps.push(faceDepth >= reference ? 1 : 0);
  }
  return {
    taps,
    faces,
    references,
    result: taps.reduce((sum, tap) => sum + tap, 0) / taps.length,
  };
}
