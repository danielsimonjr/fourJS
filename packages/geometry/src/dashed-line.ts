import { BufferGeometry } from "./buffer-geometry.js";
import type { Point3D } from "./primitives-3d.js";

/** Sizes and phase are expressed in scaled path-distance units. */
export interface DashedLineOptions {
  readonly dashSize: number;
  readonly gapSize: number;
  readonly scale?: number;
  readonly offset?: number;
  readonly closed?: boolean;
  /** Treat each consecutive pair as a fresh path with the specified phase. */
  readonly segments?: boolean;
  /** Carry the accumulated distance between independent pairs. */
  readonly continuousSegments?: boolean;
}

/** Builds native line segments, carrying the dash pattern through polyline corners. */
export function dashedLineGeometry(
  points: readonly Point3D[],
  options: DashedLineOptions,
): BufferGeometry {
  const {
    dashSize,
    gapSize,
    scale = 1,
    offset = 0,
    closed = false,
    segments = false,
  } = options;
  const period = dashSize + gapSize;
  if (
    ![period, scale, offset].every(Number.isFinite) ||
    dashSize <= 0 ||
    gapSize < 0 ||
    scale <= 0
  )
    throw new RangeError(
      "Expected positive dash size and scale, nonnegative gap size and finite phase.",
    );
  if (segments && (closed || points.length % 2 !== 0))
    throw new RangeError(
      "Independent segments require complete point pairs and an open path.",
    );
  for (const { x, y, z } of points)
    if (![x, y, z].every((n) => Number.isFinite(Math.fround(n))))
      throw new RangeError(
        "Line coordinates must fit in finite float32 values.",
      );
  const positions: number[] = [];
  const remainder = offset % period;
  const startPhase = remainder < 0 ? (remainder + period) % period : remainder;
  let phase = startPhase;
  const edgeCount =
    closed && points.length > 1 ? points.length : points.length - 1;
  for (let i = 0; i < edgeCount; i += segments ? 2 : 1) {
    const a = points[i],
      b = points[(i + 1) % points.length];
    const dx = b.x - a.x,
      dy = b.y - a.y,
      dz = b.z - a.z;
    const length = Math.hypot(dx, dy, dz) * scale;
    if (length === 0) continue;
    if (!Number.isFinite(length))
      throw new RangeError("Scaled edge length exceeds numeric range.");
    if (gapSize > 0 && length / period > 1_000_001)
      throw new RangeError("Dash density exceeds the supported resolution.");
    if (segments && !options.continuousSegments) phase = startPhase;
    let cursor = 0;
    while (cursor < length) {
      const visible = gapSize === 0 || phase < dashSize;
      const remaining = (visible ? dashSize : period) - phase;
      const end = gapSize === 0 ? length : Math.min(length, cursor + remaining);
      if (end <= cursor || positions.length >= 6_000_000)
        throw new RangeError("Dash density exceeds the supported resolution.");
      if (visible) {
        for (const fraction of [cursor / length, end / length])
          positions.push(
            a.x + dx * fraction,
            a.y + dy * fraction,
            a.z + dz * fraction,
          );
      }
      phase =
        end === cursor + remaining
          ? visible
            ? dashSize
            : 0
          : phase + (end - cursor);
      if (phase >= period) phase = 0;
      cursor = end;
    }
  }
  return new BufferGeometry({
    mode: "lines",
    positions: new Float32Array(positions),
  });
}
