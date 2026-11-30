import {
  createMulberry32,
  improvedNoise,
  Matrix4,
  Quaternion,
  Vector3,
} from "@fourjs/math";

/** Terrain queries consumed by seeded forest placement. Slope is the upward normal component. */
export interface ForestTerrain {
  readonly parameters: { readonly size: number };
  readonly minY: number;
  readonly maxY: number;
  sampleHeight(x: number, z: number): number;
  sampleSlope(x: number, z: number): number;
}

/** Controls the seeded altitude, slope, density and scale distribution of forest instances. */
export interface ForestPlacementOptions {
  readonly seed?: number;
  readonly count?: number;
  readonly sink?: number;
  readonly altitudeMin?: number;
  readonly altitudeMax?: number;
  readonly minSlope?: number;
  readonly densityFrequency?: number;
  readonly minScale?: number;
  readonly maxScale?: number;
}

/** Column-major instance matrices and associated culling and regional color streams. */
export interface ForestPlacement {
  readonly count: number;
  readonly matrices: Float32Array;
  readonly cull: Float32Array;
  readonly region: Float32Array;
}

function blend(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** Places canopy instances in deterministic terrain patches, limiting rejected candidates to fourteen attempts per requested tree. */
export function placeForest(
  terrain: ForestTerrain,
  options: ForestPlacementOptions = {},
): ForestPlacement {
  const {
    seed = 1,
    count = 500000,
    sink = 0.4,
    altitudeMin = 0.12,
    altitudeMax = 0.46,
    minSlope = 0.55,
    densityFrequency = 0.012,
    minScale = 0.7,
    maxScale = 1.8,
  } = options;
  const size = terrain.parameters.size,
    span = terrain.maxY - terrain.minY;
  if (!Number.isSafeInteger(count) || count < 0 || count > 1_000_000)
    throw new RangeError("Forest count must be between zero and one million.");
  if (
    ![
      seed,
      size,
      sink,
      altitudeMin,
      altitudeMax,
      minSlope,
      densityFrequency,
      minScale,
      maxScale,
      span,
      terrain.minY,
    ].every(Number.isFinite) ||
    size <= 0 ||
    span <= 0
  )
    throw new RangeError(
      "Forest requires finite parameters and a positive terrain extent and height span.",
    );
  const random = createMulberry32(seed >>> 0 || 1);
  const cullRandom = createMulberry32((seed ^ 0x9e3779b9) >>> 0 || 1);
  const dx = random.nextFloat01() * 256,
    dz = random.nextFloat01() * 256,
    ds = random.nextFloat01() * 256;
  const rx = cullRandom.nextFloat01() * 256,
    rz = cullRandom.nextFloat01() * 256,
    rs = cullRandom.nextFloat01() * 256;
  const matrices = new Float32Array(count * 16),
    cull = new Float32Array(count * 4),
    region = new Float32Array(count);
  const matrix = new Matrix4(),
    pos = new Vector3(),
    rotation = new Quaternion(),
    scale = new Vector3();
  const euler = { x: 0, y: 0, z: 0, order: "XYZ" as const };
  let placed = 0;
  for (let attempt = 0; attempt < count * 14 && placed < count; attempt++) {
    const x = (random.nextFloat01() - 0.5) * size,
      z = (random.nextFloat01() - 0.5) * size;
    const y = terrain.sampleHeight(x, z),
      altitude = (y - terrain.minY) / span;
    if (
      !Number.isFinite(altitude) ||
      altitude < altitudeMin ||
      altitude > altitudeMax
    )
      continue;
    if (!(terrain.sampleSlope(x, z) >= minSlope)) continue;
    const density =
      blend(
        -0.12,
        0.22,
        improvedNoise(x * densityFrequency + dx, z * densityFrequency + dz, ds),
      ) * blend(altitudeMax, altitudeMax - 0.14, altitude);
    if (random.nextFloat01() >= density) continue;
    pos.set(x, y - sink, z);
    euler.x = (random.nextFloat01() - 0.5) * 0.12;
    euler.y = random.nextFloat01() * Math.PI * 2;
    euler.z = (random.nextFloat01() - 0.5) * 0.12;
    rotation.setFromEuler(euler);
    const s =
      minScale +
      random.nextFloat01() * random.nextFloat01() * (maxScale - minScale);
    scale.set(
      s * (0.85 + random.nextFloat01() * 0.3),
      s,
      s * (0.85 + random.nextFloat01() * 0.3),
    );
    matrix.compose(pos, rotation, scale);
    matrices.set(matrix.elements, placed * 16);
    const offset = placed * 4;
    cull[offset] = x;
    cull[offset + 1] = y - sink;
    cull[offset + 2] = z;
    cull[offset + 3] = cullRandom.nextFloat01();
    region[placed] = Math.min(
      1,
      Math.max(0, improvedNoise(x * 0.02 + rx, z * 0.02 + rz, rs) * 0.6 + 0.5),
    );
    placed++;
  }
  return {
    count: placed,
    matrices: matrices.subarray(0, placed * 16),
    cull: cull.subarray(0, placed * 4),
    region: region.subarray(0, placed),
  };
}
