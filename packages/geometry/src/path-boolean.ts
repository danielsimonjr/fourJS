/**
 * §51 Boolean operations on flattened closed contours.
 *
 * Curves are flattened first ({@link Path.flatten}); the clip then runs on
 * polygons. That is a deliberate quality trade: Bézier/arc Boolean of the
 * arrangement is the same planar-subdivision packet §52 still wants for
 * self-intersections, and this module does not pretend to be that packet.
 *
 * | operation   | algorithm                                                                 |
 * | ----------- | ------------------------------------------------------------------------- |
 * | `intersect` | Sutherland–Hodgman when the clip operand is a single convex ring; otherwise an even-odd (or the clip's fill-rule) classification of split edge fragments, then a stitch |
 * | `union`     | fragment classify + stitch on flattened closed contours                   |
 * | `subtract`  | as union, keeping subject-outside-clip and clip-inside-subject (reversed) |
 * | `xor`       | both differences, as two (or more) contours                               |
 *
 * ## Honesty about concave rings and holes
 *
 * Axis-aligned rectangles, and other simple convex operands that cross in
 * proper edge interiors, come back exact: one contour for an overlapping
 * pair's intersection, two contours for a disjoint union. Concave clip
 * polygons take the fragment path, which is correct for ordinary crossings
 * but can drop or duplicate a sliver when rings only *touch* (a vertex on a
 * foreign edge, a shared collinear run) or when a hole's boundary is not a
 * clean subset of its outline after flattening. Nested holes are best-effort:
 * a hole is emitted as a second contour with opposite winding when the
 * fragment walk produces one, which {@link Path.fillRings} then groups under
 * `nonzero`. Self-intersecting input is out of scope — §52 still refuses it.
 *
 * Vertex order is deterministic: each contour is rotated to start at its
 * lexicographically smallest vertex, and contours are sorted by that vertex
 * (then by the rest of the ring).
 */

import type { FillRule } from "./path.js";
import type { Point2D } from "./tessellation.js";
import { GeometryWorkLimitError } from "./work-limit.js";

/** The four §51 Boolean combinations. */
export type BooleanOp = "union" | "intersect" | "subtract" | "xor";

const BOOLEAN_OPS: readonly BooleanOp[] = [
  "union",
  "intersect",
  "subtract",
  "xor",
];

/** Interior-side probe, relative to an edge of length ~1, in world units. */
const INTERIOR_NUDGE = 1e-8;

/** Treat two coordinates as the same split vertex. */
const SNAP = 1e-10;

/**
 * The most edge pairs, point probes and snap comparisons one
 * {@link booleanPolygons} call may make before it is refused (§85). Two
 * operands of about 10,000 points each stay below it when they cross a few
 * thousand times. Every edge of one operand is tested against every edge of
 * the other, and every crossing is compared with the crossings before it, so
 * operands with more points or crossings would run for minutes.
 */
export const MAXIMUM_BOOLEAN_WORK = 2 ** 29;

/** `SNAP` with room for the rounding of an edge length. */
const SNAP_SLACK = SNAP * (1 + 2 ** -40);

/** What one split point costs: it is filed and looked up under nine grid cells. */
const SPLIT_POINT_WORK = 512;

/** What one edge fragment costs to split off, classify and stitch. */
const FRAGMENT_WORK = 64;

let booleanWork = 0;

function spendBooleanWork(amount: number): void {
  booleanWork += amount;
  if (booleanWork > MAXIMUM_BOOLEAN_WORK) {
    throw new GeometryWorkLimitError(
      "The paths have too many points or crossings to combine within the work limit (§85).",
    );
  }
}

function pointCount(rings: readonly (readonly Point2D[])[]): number {
  let count = 0;
  for (const ring of rings) {
    count += ring.length;
  }
  return count;
}

/**
 * Boolean-combines two sets of flattened closed rings.
 *
 * Rings are closed (last point not repeated). Degenerate rings (fewer than
 * three vertices, or zero signed area) are ignored.
 *
 * @throws GeometryWorkLimitError when the operands have too many points or
 *   crossings for {@link MAXIMUM_BOOLEAN_WORK}.
 */
export function booleanPolygons(
  subject: readonly (readonly Point2D[])[],
  clip: readonly (readonly Point2D[])[],
  op: BooleanOp,
  subjectFill: FillRule = "nonzero",
  clipFill: FillRule = "nonzero",
): Point2D[][] {
  if (!BOOLEAN_OPS.includes(op)) {
    throw new RangeError(`booleanOp: unknown operation ${String(op)} (§85).`);
  }
  booleanWork = 0;
  const subjectRings = usableRings(subject);
  const clipRings = usableRings(clip);
  if (subjectRings.length === 0) {
    return op === "union" || op === "xor" ? finalize(clipRings) : [];
  }
  if (clipRings.length === 0) {
    return op === "intersect" ? [] : finalize(subjectRings);
  }

  if (op === "intersect" && isSingleConvex(clipRings)) {
    const clipped: Point2D[][] = [];
    for (const ring of subjectRings) {
      const piece = sutherlandHodgman(ring, clipRings[0]);
      if (piece.length >= 3 && doubleArea(piece) !== 0) {
        clipped.push(piece);
      }
    }
    return finalize(clipped);
  }

  return finalize(
    fragmentBoolean(subjectRings, clipRings, op, subjectFill, clipFill),
  );
}

/** Drops rings that cannot bound a filled region. */
function usableRings(rings: readonly (readonly Point2D[])[]): Point2D[][] {
  const out: Point2D[][] = [];
  for (const ring of rings) {
    const copy = dedupeRing(ring);
    if (copy.length >= 3 && doubleArea(copy) !== 0) {
      out.push(copy);
    }
  }
  return out;
}

/** Removes consecutive duplicate vertices and a repeated closer. */
function dedupeRing(ring: readonly Point2D[]): Point2D[] {
  const points: Point2D[] = [];
  for (const point of ring) {
    const last = points[points.length - 1];
    if (last !== undefined && samePoint(last, point)) {
      continue;
    }
    points.push({ x: point.x, y: point.y });
  }
  if (points.length > 1 && samePoint(points[0], points[points.length - 1])) {
    points.pop();
  }
  return points;
}

/** True when `clip` is one convex ring — the Sutherland–Hodgman case. */
function isSingleConvex(rings: readonly Point2D[][]): boolean {
  return rings.length === 1 && isConvex(rings[0]);
}

/**
 * A convex ring turns consistently and its edge directions make one full
 * revolution. A star can pass the turn-sign test alone. Count transitions
 * between the two half-circles of directions, assigning horizontal edges to
 * opposite halves so a full turn crosses the boundary exactly twice.
 * The caller has already removed duplicate neighbours.
 */
export function isConvex(ring: readonly Point2D[]): boolean {
  const count = ring.length;
  if (count < 3) return false;
  let sign = 0;
  let crossings = 0;
  for (let i = 0; i < count; i += 1) {
    const a = ring[i];
    const b = ring[(i + 1) % count];
    const c = ring[(i + 2) % count];
    const dx = b.x - a.x,
      dy = b.y - a.y;
    const ex = c.x - b.x,
      ey = c.y - b.y;
    const cross = dx * ey - dy * ex;
    if (cross === 0) {
      // Only forward collinear subdivisions preserve the edge direction.
      if (dx * ex + dy * ey <= 0) return false;
      continue;
    }
    const next = cross > 0 ? 1 : -1;
    if (sign !== 0 && sign !== next) return false;
    sign = next;
    const incomingUpper = dy > 0 || (dy === 0 && dx > 0);
    const outgoingUpper = ey > 0 || (ey === 0 && ex > 0);
    if (incomingUpper !== outgoingUpper && ++crossings > 2) return false;
  }
  return crossings === 2;
}

/**
 * Sutherland–Hodgman clip of `subject` against a convex `clip` ring.
 *
 * The clip ring is walked as given; "inside" is the left side of each directed
 * clip edge when the clip is counter-clockwise, and the right side when it is
 * clockwise, so either winding is accepted.
 */
export function sutherlandHodgman(
  subject: readonly Point2D[],
  clip: readonly Point2D[],
): Point2D[] {
  const clipArea = doubleArea(clip);
  if (clipArea === 0) {
    return [];
  }
  const leftIsInside = clipArea > 0;
  let output: Point2D[] = subject.map((point) => ({ x: point.x, y: point.y }));
  for (let c = 0; c < clip.length; c += 1) {
    const c0 = clip[c];
    const c1 = clip[(c + 1) % clip.length];
    const input = output;
    output = [];
    spendBooleanWork(input.length);
    if (input.length === 0) {
      break;
    }
    let previous = input[input.length - 1];
    for (const current of input) {
      const currentIn = insideHalfPlane(current, c0, c1, leftIsInside);
      const previousIn = insideHalfPlane(previous, c0, c1, leftIsInside);
      if (currentIn) {
        if (!previousIn) {
          output.push(lineIntersection(previous, current, c0, c1));
        }
        output.push(current);
      } else if (previousIn) {
        output.push(lineIntersection(previous, current, c0, c1));
      }
      previous = current;
    }
  }
  return dedupeRing(output);
}

/** Point is on the interior side of directed clip edge `c0 → c1`. */
function insideHalfPlane(
  point: Point2D,
  c0: Point2D,
  c1: Point2D,
  leftIsInside: boolean,
): boolean {
  const side =
    (c1.x - c0.x) * (point.y - c0.y) - (c1.y - c0.y) * (point.x - c0.x);
  return leftIsInside ? side >= 0 : side <= 0;
}

/** Intersection of segment `s0→s1` with the infinite line `c0→c1`. */
function lineIntersection(
  s0: Point2D,
  s1: Point2D,
  c0: Point2D,
  c1: Point2D,
): Point2D {
  const dxs = s1.x - s0.x;
  const dys = s1.y - s0.y;
  const dxc = c1.x - c0.x;
  const dyc = c1.y - c0.y;
  const den = dxs * dyc - dys * dxc;
  if (den === 0) {
    return { x: s1.x, y: s1.y };
  }
  const t = ((c0.x - s0.x) * dyc - (c0.y - s0.y) * dxc) / den;
  return { x: s0.x + t * dxs, y: s0.y + t * dys };
}

/**
 * Classify-and-stitch Boolean used for union / subtract / xor, and for
 * intersection when the clip is not a single convex ring.
 *
 * Each operand's edges are split at crossings and at foreign vertices that
 * land on an edge. A fragment is kept according to `op` by probing a point
 * just inside the fragment's own ring against the other operand's fill.
 * Surviving directed fragments are walked, turning leftmost at each vertex.
 */
function fragmentBoolean(
  subject: readonly Point2D[][],
  clip: readonly Point2D[][],
  op: BooleanOp,
  subjectFill: FillRule,
  clipFill: FillRule,
): Point2D[][] {
  const splits = collectIntersections(subject, clip);
  const subjectFragments = splitRings(subject, splits.subject);
  const clipFragments = splitRings(clip, splits.clip);

  if (splits.count === 0) {
    return containmentBoolean(subject, clip, op, subjectFill, clipFill);
  }

  const kept: DirectedEdge[] = [];
  keepFragments(subjectFragments, subject, clip, clipFill, op, "subject", kept);
  keepFragments(clipFragments, clip, subject, subjectFill, op, "clip", kept);
  return stitch(kept);
}

/** No-crossing Boolean: each ring is entirely inside or entirely outside. */
function containmentBoolean(
  subject: readonly Point2D[][],
  clip: readonly Point2D[][],
  op: BooleanOp,
  subjectFill: FillRule,
  clipFill: FillRule,
): Point2D[][] {
  const subjectInside = subject.map((ring) => ringOnOrIn(ring, clip, clipFill));
  const clipInside = clip.map((ring) => ringOnOrIn(ring, subject, subjectFill));
  // Mutual containment: identical fills (the two-rect-equal case). Union and
  // intersect are either operand; subtract and xor are empty.
  if (
    subjectInside.every(Boolean) &&
    clipInside.every(Boolean) &&
    subject.length > 0 &&
    clip.length > 0
  ) {
    return op === "intersect" || op === "union"
      ? subject.map((ring) => copyRing(ring, false))
      : [];
  }
  const result: Point2D[][] = [];
  for (let i = 0; i < subject.length; i += 1) {
    const inside = subjectInside[i];
    if (keepWhole("subject", op, inside)) {
      result.push(
        copyRing(subject[i], inside && (op === "xor" || op === "subtract")),
      );
    }
  }
  for (let i = 0; i < clip.length; i += 1) {
    const inside = clipInside[i];
    if (keepWhole("clip", op, inside)) {
      result.push(
        copyRing(clip[i], inside && (op === "xor" || op === "subtract")),
      );
    }
  }
  return result;
}

/**
 * Whether a whole ring of one operand is kept when there are no crossings.
 *
 * `inside` means every vertex is on or in the other operand's fill — identical
 * rectangles are inside each other, and subtract/xor of equals is empty.
 */
function keepWhole(
  side: "subject" | "clip",
  op: BooleanOp,
  inside: boolean,
): boolean {
  if (side === "subject") {
    if (op === "intersect") {
      return inside;
    }
    if (op === "union") {
      return !inside;
    }
    // subtract, xor: keep the ring (xor reverses it when inside)
    return op === "subtract" ? !inside : true;
  }
  if (op === "intersect") {
    return false;
  }
  if (op === "union") {
    return !inside;
  }
  if (op === "subtract") {
    return inside;
  }
  return true;
}

function copyRing(ring: readonly Point2D[], reversed: boolean): Point2D[] {
  const copy = ring.map((point) => ({ x: point.x, y: point.y }));
  if (reversed) {
    copy.reverse();
  }
  return copy;
}

function ringOnOrIn(
  ring: readonly Point2D[],
  other: readonly Point2D[][],
  fill: FillRule,
): boolean {
  const probeWork = 2 * pointCount(other);
  return ring.every((point) => {
    spendBooleanWork(probeWork);
    return onOrIn(point, other, fill);
  });
}

function onOrIn(
  point: Point2D,
  rings: readonly Point2D[][],
  fill: FillRule,
): boolean {
  if (ringsContain(rings, point.x, point.y, fill)) {
    return true;
  }
  for (const ring of rings) {
    if (pointOnRing(point, ring)) {
      return true;
    }
  }
  return false;
}

function keepFragments(
  fragments: readonly RingFragment[],
  ownRings: readonly Point2D[][],
  otherRings: readonly Point2D[][],
  otherFill: FillRule,
  op: BooleanOp,
  side: "subject" | "clip",
  out: DirectedEdge[],
): void {
  const probeWork = pointCount(otherRings);
  for (const fragment of fragments) {
    if (samePoint(fragment.a, fragment.b)) {
      continue;
    }
    spendBooleanWork(FRAGMENT_WORK + probeWork);
    const inside = probeInside(
      fragment,
      ownRings[fragment.ring],
      otherRings,
      otherFill,
    );
    const keep = classifyFragment(side, op, inside);
    if (keep === "drop") {
      continue;
    }
    if (keep === "reverse") {
      out.push({ a: fragment.b, b: fragment.a });
    } else {
      out.push({ a: fragment.a, b: fragment.b });
    }
  }
}

type Keep = "keep" | "reverse" | "drop";

function classifyFragment(
  side: "subject" | "clip",
  op: BooleanOp,
  inside: boolean,
): Keep {
  if (side === "subject") {
    switch (op) {
      case "intersect":
        return inside ? "keep" : "drop";
      case "union":
        return inside ? "drop" : "keep";
      case "subtract":
        return inside ? "drop" : "keep";
      case "xor":
        return inside ? "reverse" : "keep";
    }
  }
  switch (op) {
    case "intersect":
      return inside ? "keep" : "drop";
    case "union":
      return inside ? "drop" : "keep";
    case "subtract":
      return inside ? "reverse" : "drop";
    case "xor":
      return inside ? "reverse" : "keep";
  }
}

/**
 * Probes a point just toward the fragment's own interior, so a shared
 * boundary is classified from the filled side rather than "on the line".
 */
function probeInside(
  fragment: RingFragment,
  ownRing: readonly Point2D[],
  other: readonly Point2D[][],
  otherFill: FillRule,
): boolean {
  const dx = fragment.b.x - fragment.a.x;
  const dy = fragment.b.y - fragment.a.y;
  const length = Math.hypot(dx, dy);
  if (length === 0) {
    return false;
  }
  const midX = (fragment.a.x + fragment.b.x) / 2;
  const midY = (fragment.a.y + fragment.b.y) / 2;
  const inward = doubleArea(ownRing) >= 0 ? 1 : -1;
  const px = midX - inward * (dy / length) * INTERIOR_NUDGE;
  const py = midY + inward * (dx / length) * INTERIOR_NUDGE;
  return ringsContain(other, px, py, otherFill);
}

/** Whether `(px, py)` is inside the filled region of `rings`. */
export function ringsContain(
  rings: readonly (readonly Point2D[])[],
  px: number,
  py: number,
  fill: FillRule,
): boolean {
  if (fill === "even-odd") {
    let inside = false;
    for (const ring of rings) {
      if (windingNumber(px, py, ring) !== 0) {
        inside = !inside;
      }
    }
    return inside;
  }
  let winding = 0;
  for (const ring of rings) {
    winding += windingNumber(px, py, ring);
  }
  return winding !== 0;
}

function windingNumber(
  px: number,
  py: number,
  ring: readonly Point2D[],
): number {
  let winding = 0;
  for (let i = 0; i < ring.length; i += 1) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const side = (b.x - a.x) * (py - a.y) - (px - a.x) * (b.y - a.y);
    if (a.y <= py) {
      if (b.y > py && side > 0) {
        winding += 1;
      }
    } else if (b.y <= py && side < 0) {
      winding -= 1;
    }
  }
  return winding;
}

interface DirectedEdge {
  a: Point2D;
  b: Point2D;
}

interface RingFragment extends DirectedEdge {
  ring: number;
}

interface EdgeSplits {
  readonly subject: Map<string, Point2D[]>;
  readonly clip: Map<string, Point2D[]>;
  readonly count: number;
}

function edgeKey(ring: number, edge: number): string {
  return `${String(ring)}:${String(edge)}`;
}

function collectIntersections(
  subject: readonly Point2D[][],
  clip: readonly Point2D[][],
): EdgeSplits {
  // Every edge pair incurs one intersection test and two vertex probes.
  // Charge all three before starting the quadratic walks. Split and snap
  // costs remain data-dependent and are counted when discovered.
  spendBooleanWork(3 * pointCount(subject) * pointCount(clip));
  const subjectSplits = new Map<string, Point2D[]>();
  const clipSplits = new Map<string, Point2D[]>();
  const pool = new SnapPool();
  const members = new Map<string, Set<Point2D>>();
  let count = 0;

  const add = (
    map: Map<string, Point2D[]>,
    ring: number,
    edge: number,
    point: Point2D,
  ): void => {
    const key = edgeKey(ring, edge);
    const list = map.get(key);
    spendBooleanWork(SPLIT_POINT_WORK);
    // Pooled points are distinct objects exactly when they differ, so identity
    // decides whether this edge already has the split.
    const snapped = pool.snap(point);
    if (list === undefined) {
      map.set(key, [snapped]);
      members.set(
        `${map === subjectSplits ? "s" : "c"}${key}`,
        new Set([snapped]),
      );
      return;
    }
    const seen = members.get(`${map === subjectSplits ? "s" : "c"}${key}`);
    if (seen !== undefined && !seen.has(snapped)) {
      seen.add(snapped);
      list.push(snapped);
    }
  };

  for (let si = 0; si < subject.length; si += 1) {
    const sRing = subject[si];
    for (let se = 0; se < sRing.length; se += 1) {
      const s0 = sRing[se];
      const s1 = sRing[(se + 1) % sRing.length];
      for (let ci = 0; ci < clip.length; ci += 1) {
        const cRing = clip[ci];
        for (let ce = 0; ce < cRing.length; ce += 1) {
          const c0 = cRing[ce];
          const c1 = cRing[(ce + 1) % cRing.length];
          const hit = segmentIntersection(s0, s1, c0, c1);
          if (hit !== undefined) {
            // A shared vertex (t = 0 or 1 on both edges) is not a crossing —
            // identical rectangles meet at every corner and must fall through
            // to the containment Boolean, not an empty stitch.
            const proper =
              (hit.tA > 0 && hit.tA < 1) || (hit.tB > 0 && hit.tB < 1);
            if (proper) {
              count += 1;
            }
            if (hit.tA > 0 && hit.tA < 1) {
              add(subjectSplits, si, se, hit.point);
            }
            if (hit.tB > 0 && hit.tB < 1) {
              add(clipSplits, ci, ce, hit.point);
            }
          }
        }
        for (const vertex of cRing) {
          const t = parameterOnSegment(vertex, s0, s1);
          if (t !== undefined && t > 0 && t < 1) {
            count += 1;
            add(subjectSplits, si, se, vertex);
          }
        }
      }
    }
  }

  for (let ci = 0; ci < clip.length; ci += 1) {
    const cRing = clip[ci];
    for (let ce = 0; ce < cRing.length; ce += 1) {
      const c0 = cRing[ce];
      const c1 = cRing[(ce + 1) % cRing.length];
      for (const sRing of subject) {
        for (const vertex of sRing) {
          const t = parameterOnSegment(vertex, c0, c1);
          if (t !== undefined && t > 0 && t < 1) {
            count += 1;
            add(clipSplits, ci, ce, vertex);
          }
        }
      }
    }
  }

  return { subject: subjectSplits, clip: clipSplits, count };
}

function splitRings(
  rings: readonly Point2D[][],
  splits: Map<string, Point2D[]>,
): RingFragment[] {
  const fragments: RingFragment[] = [];
  for (let r = 0; r < rings.length; r += 1) {
    const ring = rings[r];
    for (let e = 0; e < ring.length; e += 1) {
      const a = ring[e];
      const b = ring[(e + 1) % ring.length];
      const extras = splits.get(edgeKey(r, e)) ?? [];
      const ordered = [a, ...sortAlong(extras, a, b), b];
      for (let i = 0; i + 1 < ordered.length; i += 1) {
        if (!samePoint(ordered[i], ordered[i + 1])) {
          fragments.push({ ring: r, a: ordered[i], b: ordered[i + 1] });
        }
      }
    }
  }
  return fragments;
}

function sortAlong(
  points: readonly Point2D[],
  a: Point2D,
  b: Point2D,
): Point2D[] {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  return points.slice().sort((p, q) => {
    const tp = (p.x - a.x) * dx + (p.y - a.y) * dy;
    const tq = (q.x - a.x) * dx + (q.y - a.y) * dy;
    return tp - tq;
  });
}

function segmentIntersection(
  a0: Point2D,
  a1: Point2D,
  b0: Point2D,
  b1: Point2D,
): { point: Point2D; tA: number; tB: number } | undefined {
  const dxa = a1.x - a0.x;
  const dya = a1.y - a0.y;
  const dxb = b1.x - b0.x;
  const dyb = b1.y - b0.y;
  const den = dxa * dyb - dya * dxb;
  if (den === 0) {
    return undefined;
  }
  const tA = ((b0.x - a0.x) * dyb - (b0.y - a0.y) * dxb) / den;
  const tB = ((b0.x - a0.x) * dya - (b0.y - a0.y) * dxa) / den;
  if (tA < 0 || tA > 1 || tB < 0 || tB > 1) {
    return undefined;
  }
  return { point: { x: a0.x + tA * dxa, y: a0.y + tA * dya }, tA, tB };
}

function parameterOnSegment(
  point: Point2D,
  a: Point2D,
  b: Point2D,
): number | undefined {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) {
    return samePoint(point, a) ? 0 : undefined;
  }
  const cross = Math.abs((point.x - a.x) * dy - (point.y - a.y) * dx);
  // The edge is no longer than |dx| + |dy|, so a point this far off it fails
  // the test below as well, without the cost of the exact length.
  if (cross > SNAP_SLACK * (Math.abs(dx) + Math.abs(dy))) {
    return undefined;
  }
  if (cross > SNAP * Math.hypot(dx, dy)) {
    return undefined;
  }
  const t = ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared;
  if (t < 0 || t > 1) {
    return undefined;
  }
  return t;
}

function pointOnRing(point: Point2D, ring: readonly Point2D[]): boolean {
  for (let i = 0; i < ring.length; i += 1) {
    const t = parameterOnSegment(point, ring[i], ring[(i + 1) % ring.length]);
    if (t !== undefined) {
      return true;
    }
  }
  return false;
}

/** Side of the grid cells {@link SnapPool} files points under: above `SNAP`. */
const SNAP_CELL_SCALE = 2 ** 30;

/**
 * The split points found so far. {@link SnapPool.snap} returns the earliest
 * of them within `SNAP` of a point on both axes, or adds the point.
 *
 * Points are filed by grid cell. A cell is wider than `SNAP` and its side is
 * a power of two, so the cell of a coordinate is exact and two points within
 * `SNAP` are in the same cell or in neighbours: the nine cells around a point
 * hold every candidate.
 */
class SnapPool {
  private readonly points: Point2D[] = [];
  private readonly cells = new Map<string, number[]>();

  snap(point: Point2D): Point2D {
    const cellX = Math.floor(point.x * SNAP_CELL_SCALE);
    const cellY = Math.floor(point.y * SNAP_CELL_SCALE);
    let best = -1;
    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dy = -1; dy <= 1; dy += 1) {
        const cell = this.cells.get(
          `${String(cellX + dx)},${String(cellY + dy)}`,
        );
        if (cell === undefined) {
          continue;
        }
        for (const index of cell) {
          if (best >= 0 && index >= best) {
            break;
          }
          const existing = this.points[index];
          if (
            Math.abs(existing.x - point.x) <= SNAP &&
            Math.abs(existing.y - point.y) <= SNAP
          ) {
            best = index;
            break;
          }
        }
      }
    }
    if (best >= 0) {
      return this.points[best];
    }
    const fresh = { x: point.x, y: point.y };
    const key = `${String(cellX)},${String(cellY)}`;
    const cell = this.cells.get(key);
    if (cell === undefined) {
      this.cells.set(key, [this.points.length]);
    } else {
      cell.push(this.points.length);
    }
    this.points.push(fresh);
    return fresh;
  }
}

/**
 * Walks the kept fragments into closed contours. Each contour starts at the
 * unused fragment that is smallest by start point, then end point, and turns
 * leftmost at every vertex; among equal choices the earliest fragment wins.
 * Fragments are indexed by their start point, so a walk looks only at the
 * fragments that leave the vertex it stands on.
 */
function stitch(edges: readonly DirectedEdge[]): Point2D[][] {
  const count = edges.length;
  const used = new Uint8Array(count);
  const leaving = new Map<string, number[]>();
  for (let i = 0; i < count; i += 1) {
    const key = pointKey(edges[i].a);
    const list = leaving.get(key);
    if (list === undefined) {
      leaving.set(key, [i]);
    } else {
      list.push(i);
    }
  }
  const order = edges.map((_, index) => index);
  order.sort((p, q) => {
    const byStart = comparePoints(edges[p].a, edges[q].a);
    if (byStart !== 0) {
      return byStart;
    }
    const byEnd = comparePoints(edges[p].b, edges[q].b);
    return byEnd !== 0 ? byEnd : p - q;
  });
  const contours: Point2D[][] = [];
  let remaining = count;

  for (const startIndex of order) {
    if (used[startIndex] === 1) {
      continue;
    }
    used[startIndex] = 1;
    remaining -= 1;
    const start = edges[startIndex];
    const contour: Point2D[] = [{ x: start.a.x, y: start.a.y }];
    let current = start;
    let guard = remaining + 2;
    for (;;) {
      contour.push({ x: current.b.x, y: current.b.y });
      if (samePoint(current.b, start.a) && contour.length > 2) {
        contour.pop();
        break;
      }
      const incomingX = current.b.x - current.a.x;
      const incomingY = current.b.y - current.a.y;
      const candidates = leaving.get(pointKey(current.b));
      const nextIndex =
        candidates === undefined
          ? -1
          : pickLeftmost(edges, used, candidates, incomingX, incomingY);
      if (nextIndex < 0) {
        break;
      }
      used[nextIndex] = 1;
      remaining -= 1;
      current = edges[nextIndex];
      guard -= 1;
      if (guard < 0) {
        break;
      }
    }
    if (contour.length >= 3 && doubleArea(contour) !== 0) {
      contours.push(contour);
    }
  }
  return contours;
}

/** A map key equal for exactly the points {@link samePoint} calls the same. */
function pointKey(point: Point2D): string {
  return `${String(point.x + 0)},${String(point.y + 0)}`;
}

function pickLeftmost(
  edges: readonly DirectedEdge[],
  used: Uint8Array,
  candidates: readonly number[],
  incomingX: number,
  incomingY: number,
): number {
  let best = -1;
  let bestAngle = -Infinity;
  for (const i of candidates) {
    spendBooleanWork(1);
    if (used[i] === 1) {
      continue;
    }
    const ox = edges[i].b.x - edges[i].a.x;
    const oy = edges[i].b.y - edges[i].a.y;
    const angle = Math.atan2(
      incomingX * oy - incomingY * ox,
      incomingX * ox + incomingY * oy,
    );
    if (angle > bestAngle) {
      bestAngle = angle;
      best = i;
    }
  }
  return best;
}

function finalize(rings: readonly Point2D[][]): Point2D[][] {
  const normalised = rings
    .map((ring) => rotateLex(dedupeRing(ring)))
    .filter((ring) => ring.length >= 3 && doubleArea(ring) !== 0);
  normalised.sort(compareRings);
  return normalised;
}

function rotateLex(ring: Point2D[]): Point2D[] {
  if (ring.length === 0) {
    return ring;
  }
  let best = 0;
  for (let i = 1; i < ring.length; i += 1) {
    if (comparePoints(ring[i], ring[best]) < 0) {
      best = i;
    }
  }
  if (best === 0) {
    return ring;
  }
  return ring.slice(best).concat(ring.slice(0, best));
}

function compareRings(a: readonly Point2D[], b: readonly Point2D[]): number {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i += 1) {
    const cmp = comparePoints(a[i], b[i]);
    if (cmp !== 0) {
      return cmp;
    }
  }
  return a.length - b.length;
}

function comparePoints(a: Point2D, b: Point2D): number {
  if (a.x !== b.x) {
    return a.x < b.x ? -1 : 1;
  }
  if (a.y !== b.y) {
    return a.y < b.y ? -1 : 1;
  }
  return 0;
}

function samePoint(a: Point2D, b: Point2D): boolean {
  return a.x === b.x && a.y === b.y;
}

function doubleArea(points: readonly Point2D[]): number {
  let sum = 0;
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return sum;
}
