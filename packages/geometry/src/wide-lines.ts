import { Vector4, type DepthRange, type Matrix4 } from "@fourjs/math";
import { BufferGeometry } from "./buffer-geometry.js";
import type { Point3D } from "./primitives-3d.js";
import {
  WIDE_LINE_ROUND_CAP_SEGMENTS,
  defaultWideLineCap,
  type WideLineCap,
} from "./wide-line-caps.js";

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
  /** Emit UV.x as cumulative local path distance and UV.y across the stroke. Independent pairs omit the gaps between them. */
  readonly pathUvs?: boolean;
  /** Maximum miter length in half-widths before switching to a bevel. Defaults to four. */
  readonly miterLimit?: number;
  /** Defaults to round on solid polylines and butt when only pairs are drawn. */
  readonly cap?: WideLineCap;
}
type Offset = readonly [number, number];
interface Edge {
  a: Vector4;
  b: Vector4;
  clippedStart: boolean;
  clippedEnd: boolean;
  startDistance: number;
  endDistance: number;
  normal: Offset;
  startOffset: Offset;
  endOffset: Offset;
}

/** Expands a 3D polyline into local-space triangles with constant pixel width.
 * Rebuild after camera, world-transform or viewport changes. Round endcaps tessellate
 * the same outward semicircle r187 draws through its screen-space line discard;
 * butt ends stop at the segment endpoint. Bounded miter joins and exact near/far
 * clipping run before the perspective divide.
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
    pathUvs = false,
    cap = defaultWideLineCap({ segments, pathUvs }),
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
  const inverse = clipFromLocal.clone().invert(),
    negativeDeterminant = clipFromLocal.determinant() < 0;
  const projected: Vector4[] = [];
  const distances: number[] | undefined = options.pathUvs ? [] : undefined;
  let distance = 0;
  const pointDistance = (a: Point3D, b: Point3D) =>
    Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
  for (const [i, point] of points.entries()) {
    const { x, y, z } = point;
    if (![x, y, z].every(Number.isFinite))
      throw new RangeError("Wide line positions must be finite.");
    const v = new Vector4(x, y, z, 1).applyMatrix4(clipFromLocal);
    if (
      segments ||
      !projected.length ||
      !v.equals(projected[projected.length - 1])
    ) {
      if (distances) {
        if (i > 0 && (!segments || i % 2 === 1))
          distance += pointDistance(points[i - 1], point);
        distances.push(distance);
      }
      projected.push(v);
    }
  }
  if (
    closed &&
    projected.length > 1 &&
    projected[0].equals(projected[projected.length - 1])
  ) {
    projected.pop();
    distances?.pop();
  }
  function clip(
    startIndex: number,
    endIndex: number,
    endDistance = distances?.[endIndex] ?? 0,
  ): Edge | null {
    const a = projected[startIndex],
      b = projected[endIndex];
    const startDistance = distances?.[startIndex] ?? 0;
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
      startDistance: startDistance + (endDistance - startDistance) * lo,
      endDistance: startDistance + (endDistance - startDistance) * hi,
      normal,
      startOffset: normal,
      endOffset: normal,
      clippedStart: lo !== 0,
      clippedEnd: hi !== 1,
    };
  }
  const edges: (Edge | null)[] = [];
  for (let i = 0; i + 1 < projected.length; i += segments ? 2 : 1)
    edges.push(clip(i, i + 1));
  if (closed && projected.length > 2)
    edges.push(
      clip(
        projected.length - 1,
        0,
        distances
          ? distance + pointDistance(points[points.length - 1], points[0])
          : 0,
      ),
    );
  const positions: number[] = [];
  const uvs: number[] | undefined = distances ? [] : undefined;
  const local = new Vector4();
  function vertex(p: Vector4, off: Offset, side: number, along: number) {
    local
      .set(
        p.x + (off[0] * side * width * p.w) / w,
        p.y + (off[1] * side * width * p.w) / h,
        p.z,
        p.w,
      )
      .applyMatrix4(inverse);
    uvs?.push(along, 0.5 * (side + 1));
    positions.push(local.x / local.w, local.y / local.w, local.z / local.w);
  }
  function vertexAt(
    p: Vector4,
    off: Offset,
    side: number,
    _alongDistance: number,
    _across: number,
  ) {
    local
      .set(
        p.x + (off[0] * side * width * p.w) / w,
        p.y + (off[1] * side * width * p.w) / h,
        p.z,
        p.w,
      )
      .applyMatrix4(inverse);
    return [local.x / local.w, local.y / local.w, local.z / local.w] as const;
  }
  function pushCapTriangle(
    a: readonly [number, number, number],
    b: readonly [number, number, number],
    c: readonly [number, number, number],
    uvA: readonly [number, number],
    uvB: readonly [number, number],
    uvC: readonly [number, number],
  ) {
    const verts = negativeDeterminant ? [a, b, c] : [a, c, b];
    const uvs3 = negativeDeterminant ? [uvA, uvB, uvC] : [uvA, uvC, uvB];
    for (let i = 0; i < 3; i++) {
      const v = verts[i],
        u = uvs3[i];
      if (!v || !u) continue;
      positions.push(v[0], v[1], v[2]);
      uvs?.push(u[0], u[1]);
    }
  }
  function appendRoundCap(
    p: Vector4,
    along: Offset,
    perp: Offset,
    outward: 1 | -1,
    alongDistance: number,
  ) {
    const arcSteps = WIDE_LINE_ROUND_CAP_SEGMENTS / 2;
    const centerUv: [number, number] = [alongDistance, 0.5];
    const center = vertexAt(p, [0, 0], 0, alongDistance, centerUv[1]);
    const arc: (readonly [number, number, number])[] = [];
    const arcUv: (readonly [number, number])[] = [];
    for (let i = 0; i <= arcSteps; i++) {
      const t = (i / arcSteps) * Math.PI - Math.PI / 2;
      const off: Offset = [
        along[0] * outward * Math.cos(t) + perp[0] * Math.sin(t),
        along[1] * outward * Math.cos(t) + perp[1] * Math.sin(t),
      ];
      const across = 0.5 + 0.5 * Math.sin(t);
      arc.push(vertexAt(p, off, 1, alongDistance, across));
      arcUv.push([alongDistance, across]);
    }
    for (let i = 0; i < arcSteps; i++) {
      const a = arc[i],
        b = arc[i + 1],
        ua = arcUv[i],
        ub = arcUv[i + 1];
      if (!a || !b || !ua || !ub) continue;
      pushCapTriangle(center, a, b, centerUv, ua, ub);
    }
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
        vertex(
          prev.b,
          turn > 0 ? prev.normal : next.normal,
          side,
          prev.endDistance,
        );
        vertex(
          prev.b,
          turn > 0 ? next.normal : prev.normal,
          side,
          prev.endDistance,
        );
        vertex(prev.b, prev.normal, 0, prev.endDistance);
      }
    }
  }
  const firstEdge = edges.findIndex((edge) => edge !== null);
  const lastEdge =
    edges.length - 1 - [...edges].reverse().findIndex((edge) => edge !== null);
  edges.forEach((edge, index) => {
    if (!edge) return;
    const { a, b, startOffset: s, endOffset: e, normal } = edge;
    const dx = (b.x / b.w - a.x / a.w) * w,
      dy = (b.y / b.w - a.y / a.w) * h;
    const len = Math.hypot(dx, dy);
    const along: Offset = len === 0 ? [1, 0] : [dx / len, dy / len];
    const perp = normal;
    vertex(a, s, 1, edge.startDistance);
    vertex(a, s, -1, edge.startDistance);
    vertex(b, e, 1, edge.endDistance);
    vertex(b, e, 1, edge.endDistance);
    vertex(a, s, -1, edge.startDistance);
    vertex(b, e, -1, edge.endDistance);
    if (cap === "round") {
      const drawStartCap =
        (!segments && index === firstEdge) || segments
          ? !edge.clippedStart
          : false;
      const drawEndCap =
        (!segments && index === lastEdge) || segments
          ? !edge.clippedEnd
          : false;
      if (drawStartCap) appendRoundCap(a, along, perp, -1, edge.startDistance);
      if (drawEndCap) appendRoundCap(b, along, perp, 1, edge.endDistance);
    }
  });
  return new BufferGeometry({
    positions: new Float32Array(positions),
    ...(uvs && { uvs: Float32Array.from(uvs) }),
  });
}
