import { Vector4, type DepthRange, type Matrix4 } from "@fourjs/math";
import { BufferGeometry } from "./buffer-geometry.js";
import type { Point3D } from "./primitives-3d.js";

/** Pixel dimensions and local-to-clip projection for a wide-line mesh. */
export interface WideLineOptions {
  readonly clipFromLocal: Matrix4;
  readonly viewportWidth: number;
  readonly viewportHeight: number;
  readonly width: number;
  readonly depthRange?: DepthRange;
  /** Draw consecutive pairs separately instead of joining a polyline. */
  readonly segments?: boolean;
  /** Connect the last polyline point to the first. */
  readonly closed?: boolean;
  /** Maximum miter length in half-widths before switching to a bevel. Defaults to four. */
  readonly miterLimit?: number;
}
type Offset = readonly [number, number];
interface Edge {
  a: Vector4;
  b: Vector4;
  clippedStart: boolean;
  clippedEnd: boolean;
  normal: Offset;
  startOffset: Offset;
  endOffset: Offset;
}

/** Expands a 3D polyline into local-space triangles with constant pixel width.
 * Rebuild after camera, world-transform or viewport changes. The mesh has butt ends,
 * bounded miter joins and exact near/far clipping before the perspective divide.
 */
export function wideLineGeometry(
  points: readonly Point3D[],
  options: WideLineOptions,
): BufferGeometry {
  const {
    clipFromLocal,
    viewportWidth: w,
    viewportHeight: h,
    width,
    depthRange = "negative-one-to-one",
    segments = false,
    closed = false,
    miterLimit = 4,
  } = options;
  if (
    ![w, h, width, miterLimit].every((n) => Number.isFinite(n) && n > 0) ||
    miterLimit < 1
  )
    throw new RangeError(
      "Wide lines require positive finite viewport dimensions and width and a miter limit of at least one.",
    );
  if (segments && (closed || points.length % 2 !== 0))
    throw new RangeError(
      "Independent wide segments require complete point pairs and cannot form a closed polyline.",
    );
  if (
    !clipFromLocal.elements.every(Number.isFinite) ||
    clipFromLocal.determinant() === 0
  )
    throw new RangeError("Wide lines require an invertible finite projection.");
  const inverse = clipFromLocal.clone().invert();
  const projected: Vector4[] = [];
  for (const { x, y, z } of points) {
    if (![x, y, z].every(Number.isFinite))
      throw new RangeError("Wide line positions must be finite.");
    const v = new Vector4(x, y, z, 1).applyMatrix4(clipFromLocal);
    if (
      segments ||
      !projected.length ||
      !v.equals(projected[projected.length - 1])
    )
      projected.push(v);
  }
  if (
    closed &&
    projected.length > 1 &&
    projected[0].equals(projected[projected.length - 1])
  )
    projected.pop();
  function clip(a: Vector4, b: Vector4): Edge | null {
    let lo = 0,
      hi = 1;
    // Signed distances in homogeneous clip space, in near and far plane order.
    const nearA = depthRange === "negative-one-to-one" ? a.z + a.w : a.z,
      nearB = depthRange === "negative-one-to-one" ? b.z + b.w : b.z;
    for (const [da, db] of [
      [nearA, nearB],
      [a.w - a.z, b.w - b.z],
    ]) {
      if (da < 0 && db < 0) return null;
      if (da < 0) lo = Math.max(lo, da / (da - db));
      if (db < 0) hi = Math.min(hi, da / (da - db));
    }
    if (lo >= hi) return null;
    const start = lo === 0 ? a : new Vector4().lerpVectors(a, b, lo);
    const end = hi === 1 ? b : new Vector4().lerpVectors(a, b, hi);
    if (start.w <= 0 || end.w <= 0) return null;
    const dx = (end.x / end.w - start.x / start.w) * w,
      dy = (end.y / end.w - start.y / start.w) * h;
    const len = Math.hypot(dx, dy);
    if (len === 0) return null;
    const normal: Offset = [-dy / len, dx / len];
    return {
      a: start,
      b: end,
      normal,
      startOffset: normal,
      endOffset: normal,
      clippedStart: lo !== 0,
      clippedEnd: hi !== 1,
    };
  }
  const edges: (Edge | null)[] = [];
  for (let i = 0; i + 1 < projected.length; i += segments ? 2 : 1)
    edges.push(clip(projected[i], projected[i + 1]));
  if (closed && projected.length > 2)
    edges.push(clip(projected[projected.length - 1], projected[0]));
  const positions: number[] = [];
  const local = new Vector4();
  function vertex(p: Vector4, off: Offset, side: number) {
    local
      .set(
        p.x + (off[0] * side * width * p.w) / w,
        p.y + (off[1] * side * width * p.w) / h,
        p.z,
        p.w,
      )
      .applyMatrix4(inverse);
    positions.push(local.x / local.w, local.y / local.w, local.z / local.w);
  }
  if (!segments) {
    const count =
      closed && projected.length > 2 ? edges.length : edges.length - 1;
    for (let i = 0; i < count; i++) {
      const prev = edges[i],
        next = edges[(i + 1) % edges.length];
      if (!prev || !next || prev.clippedEnd || next.clippedStart) continue;
      const [ax, ay] = prev.normal,
        [bx, by] = next.normal;
      const denominator = 1 + ax * bx + ay * by;
      if (denominator > 1e-12 && 2 / denominator <= miterLimit * miterLimit) {
        const miter: Offset = [
          (ax + bx) / denominator,
          (ay + by) / denominator,
        ];
        prev.endOffset = next.startOffset = miter;
      } else {
        const turn = ax * by - ay * bx;
        if (turn === 0) continue;
        const side = turn > 0 ? -1 : 1;
        vertex(prev.b, turn > 0 ? prev.normal : next.normal, side);
        vertex(prev.b, turn > 0 ? next.normal : prev.normal, side);
        vertex(prev.b, prev.normal, 0);
      }
    }
  }
  for (const edge of edges) {
    if (!edge) continue;
    const { a, b, startOffset: s, endOffset: e } = edge;
    vertex(a, s, 1);
    vertex(a, s, -1);
    vertex(b, e, 1);
    vertex(b, e, 1);
    vertex(a, s, -1);
    vertex(b, e, -1);
  }
  return new BufferGeometry({ positions: new Float32Array(positions) });
}
