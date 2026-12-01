import type { Ray } from "@fourjs/math";

/** Nearest ellipsoid surface hit. Parameter is measured along the supplied local ray direction. */
export interface GaussianRayHit {
  readonly index: number;
  readonly parameter: number;
}

/** Intersects a local ray with the oriented ellipsoids in a Gaussian splat cloud. */
export function raycastGaussianSplats(
  source: {
    readonly positions: Float32Array;
    readonly covariances: Float32Array;
    readonly colors: Uint8Array;
  },
  ray: Ray,
  options: {
    sigma?: number;
    minimumOpacity?: number;
    near?: number;
    far?: number;
    /** Visit every qualifying splat in source order while computing the nearest hit. */
    onHit?: (index: number, parameter: number) => void;
  } = {},
): GaussianRayHit | undefined {
  const { positions, covariances, colors } = source,
    count = positions.length / 3;
  const { sigma = 2, minimumOpacity = 0.2, near = 0, far = Infinity } = options;
  if (
    !Number.isInteger(count) ||
    covariances.length !== count * 6 ||
    colors.length !== count * 4
  )
    throw new RangeError("Inconsistent Gaussian streams.");
  if (
    !Number.isFinite(sigma) ||
    sigma <= 0 ||
    !Number.isFinite(minimumOpacity) ||
    minimumOpacity < 0 ||
    minimumOpacity > 1 ||
    !Number.isFinite(near) ||
    near < 0 ||
    !(far >= near)
  )
    throw new RangeError("Invalid Gaussian raycast limits.");
  const { origin: o, direction: d } = ray;
  if (![o.x, o.y, o.z, d.x, d.y, d.z].every(Number.isFinite) || !d.lengthSq())
    throw new RangeError("Expected a finite nonzero ray.");
  let index = -1,
    best = far;
  for (let i = 0; i < count; i++) {
    if (colors[4 * i + 3] < minimumOpacity * 255) continue;
    const k = 6 * i,
      xx = covariances[k],
      yy = covariances[k + 3],
      zz = covariances[k + 5];
    const widest = Math.max(xx, yy, zz);
    if (!(widest > 0)) continue;
    // A relative variance floor keeps planar splats pickable. Solve L v = p
    // for the covariance's Cholesky factor, mapping the ellipsoid to a sphere.
    const floor = 1e-4 * widest;
    const l00 = Math.sqrt(xx + floor),
      l10 = covariances[k + 1] / l00,
      l20 = covariances[k + 2] / l00;
    const l11 = Math.sqrt(yy + floor - l10 * l10),
      l21 = (covariances[k + 4] - l20 * l10) / l11,
      l22 = Math.sqrt(zz + floor - l20 * l20 - l21 * l21);
    if (!(l00 > 0 && l11 > 0 && l22 > 0)) continue;
    const px = (o.x - positions[3 * i]) / l00,
      py = (o.y - positions[3 * i + 1] - l10 * px) / l11,
      pz = (o.z - positions[3 * i + 2] - l20 * px - l21 * py) / l22;
    const dx = d.x / l00,
      dy = (d.y - l10 * dx) / l11,
      dz = (d.z - l20 * dx - l21 * dy) / l22;
    const speed = dx * dx + dy * dy + dz * dz;
    const mid = -(px * dx + py * dy + pz * dz) / speed;
    const x = px + mid * dx,
      y = py + mid * dy,
      z = pz + mid * dz;
    const radius = sigma * sigma - (x * x + y * y + z * z);
    if (radius < 0) continue;
    const half = Math.sqrt(radius / speed);
    const t = mid - half >= near ? mid - half : mid + half;
    if (!(t >= near && t <= far)) continue;
    options.onHit?.(i, t);
    if (index < 0 || t < best) {
      best = t;
      index = i;
    }
  }
  return index < 0 ? undefined : { index, parameter: best };
}
