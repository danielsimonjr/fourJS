/**
 * Global Catmull-Clark refinement with openNURBS crease and sharpness rules.
 *
 * Ported from ON_SubDimple::GlobalSubdivide, the EvaluateCatmullClarkSubdivisionPoint
 * functions, ON_SubDEdgeSharpness and ON_SubDSectorType in openNURBS 8. The
 * order of floating-point operations matches the original so that results agree
 * bit for bit. Copyright (c) 1993-2026 Robert McNeel & Associates. All rights
 * reserved. openNURBS, Rhinoceros, and Rhino3D are registered trademarks of
 * Robert McNeel & Associates. The original is provided "as is" without express
 * or implied warranty. See http://www.opennurbs.org.
 */
import { rhinoError } from "./rhino-error.js";
import {
  cornerVertex,
  EDGE_CREASE,
  EDGE_SMOOTH,
  EDGE_SMOOTH_X,
  edgeCorners,
  edgeFaceCount,
  isSmoothEdge,
  SubDSectorWalk,
  VERTEX_CORNER,
  VERTEX_CREASE,
  VERTEX_DART,
  VERTEX_SMOOTH,
  type SubDLevel,
  type SubDLists,
} from "./rhino-subd-level.js";

type Point = [x: number, y: number, z: number];

/** ON_SubDEdgeSharpness::MaximumValue and ::Tolerance. */
const MAXIMUM_SHARPNESS = 4;
const SHARPNESS_TOLERANCE = 0.01;
/** Marks an end coefficient that has not been computed. */
const UNSET_COEFFICIENT = -8883;
/**
 * Largest face whose edge sums keep the original order of operations. The
 * original costs time proportional to the square of the edge count.
 */
const ORDERED_FACE_EDGES = 1024;
// Avoid allocating cache entries when only a handful of additions are saved.
const CACHE_FACE_EDGES = 32;
// Prefix storage earns back its setup cost on wide faces.
const PREFIX_FACE_EDGES = 256;
interface OrderedFace {
  readonly coordinates: Float64Array;
  readonly prefix: Float64Array;
  readonly offsets: Map<number, number>;
}
interface FaceSums {
  readonly totals: Map<number, Point | null>;
  ordered?: Map<number, OrderedFace>;
}

// --- Sharpness ---------------------------------------------------------------

/** ON_SubDEdgeSharpness::Sanitize(): snaps to nearby integers. */
function sanitize(sharpness: number): number {
  if (!(sharpness >= 0 && sharpness <= MAXIMUM_SHARPNESS)) return 0;
  const floor = Math.floor(sharpness);
  if (sharpness - floor <= SHARPNESS_TOLERANCE) return floor;
  if (
    floor + 1 - sharpness <= SHARPNESS_TOLERANCE &&
    floor + 1 <= MAXIMUM_SHARPNESS
  )
    return floor + 1;
  return sharpness;
}

/** Returns the stored sharpness of a smooth edge, or zeros when a value is out of range. */
export function subdSharpness(
  start: number,
  end: number,
): [start: number, end: number] {
  const valid = (x: number) => x >= 0 && x <= MAXIMUM_SHARPNESS;
  return valid(start) && valid(end) ? [sanitize(start), sanitize(end)] : [0, 0];
}

function averageSharpness(start: number, end: number): number {
  return start === end ? start : sanitize(0.5 * (start + end));
}

// --- Sector coefficients -----------------------------------------------------

/** ON_SubDSectorType::SectorCoefficientFromTheta(). */
function coefficientFromTheta(theta: number): number {
  const tolerance = 1e-6;
  let cos = Math.cos(theta);
  const size = Math.abs(cos);
  if (size <= tolerance) cos = 0;
  else if (Math.abs(size - 0.5) <= tolerance) cos = cos < 0 ? -0.5 : 0.5;
  else if (size + tolerance >= 1) cos = cos < 0 ? -1 : 1;
  return Math.min(Math.max(0.5 + cos / 3, 1 / 6), 5 / 6);
}

/** Corner angles are quantized to 5 degree steps. */
const CORNER_STEPS = 72;
const MINIMUM_CORNER_ANGLE = (2 * Math.PI) / CORNER_STEPS;

/** ON_SubDSectorType::AngleRadiansFromCornerAngleIndex() for angles up to pi. */
function cornerAngle(index: number): number {
  switch (index) {
    case 6:
      return Math.PI / 6;
    case 9:
      return 0.25 * Math.PI;
    case 12:
      return Math.PI / 3;
    case 18:
      return 0.5 * Math.PI;
    case 24:
      return (2 * Math.PI) / 3;
    case 30:
      return (5 * Math.PI) / 6;
    case 36:
      return Math.PI;
    default:
      return index * MINIMUM_CORNER_ANGLE;
  }
}

/** ON_SubDSectorType::CornerAngleIndexFromCornerAngleRadians(). */
function cornerAngleIndex(angle: number): number {
  if (angle <= MINIMUM_CORNER_ANGLE) return 1;
  const index = Math.max(1, Math.floor(CORNER_STEPS * (angle / (2 * Math.PI))));
  return Math.abs(cornerAngle(index + 1) - angle) <
    Math.abs(cornerAngle(index) - angle)
    ? index + 1
    : index;
}

/** ON_Length3d(). */
export function length3(x: number, y: number, z: number): number {
  x = Math.abs(x);
  y = Math.abs(y);
  z = Math.abs(z);
  if (y >= x && y >= z) [x, y] = [y, x];
  else if (z >= x && z >= y) [x, z] = [z, x];
  if (x > 2.2250738585072014e-308) {
    y /= x;
    z /= x;
    return x * Math.sqrt(1 + y * y + z * z);
  }
  return x > 0 ? x : 0;
}

/** ON_3dVector::Unitize(). Vectors without a finite length become zero. */
export function unitize(v: Point): void {
  let length = length3(...v);
  if (length > 0 && length <= 2.2250738585072014e-308) {
    const scale = 2 ** 1023;
    for (let i = 0; i < 3; i++) v[i] *= scale;
    length = length3(...v);
  }
  if (length > 2.2250738585072014e-308 && length < Infinity)
    for (let i = 0; i < 3; i++) v[i] /= length;
  else v.fill(0);
}

/** ON_SubDSectorType::CornerSectorAngleRadiansFromEdges(). Returns zero for damaged edges. */
function sectorAngle(level: SubDLevel, from: number, to: number): number {
  if (from < 0 || to < 0) return 0;
  // One crease bounds the sector on both sides. openNURBS picks its largest
  // corner angle here and then folds it into the smallest one.
  if (from >>> 1 === to >>> 1) return MINIMUM_CORNER_ANGLE;
  const { points, edgeVertices } = level;
  const corner = 3 * edgeVertices[from];
  if (corner !== 3 * edgeVertices[to]) return 0;
  const direction = (edge: number): Point => {
    const end = 3 * edgeVertices[edge ^ 1];
    const v: Point = [
      points[end] - points[corner],
      points[end + 1] - points[corner + 1],
      points[end + 2] - points[corner + 2],
    ];
    unitize(v);
    return v;
  };
  const a = direction(from),
    b = direction(to);
  let cos = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  let sin = length3(
    a[1] * b[2] - b[1] * a[2],
    a[2] * b[0] - b[2] * a[0],
    a[0] * b[1] - b[0] * a[1],
  );
  if (Math.abs(cos) <= 0.002) cos = 0;
  if (Math.abs(sin) <= 0.002) sin = 0;
  if (!(Math.abs(cos * cos + sin * sin - 1) <= 0.125)) return 0;
  if (cos === 0 || Math.abs(sin) >= 0.999) return 0.5 * Math.PI;
  if (sin === 0 || Math.abs(cos) >= 0.999)
    return cos < 0 ? Math.PI : MINIMUM_CORNER_ANGLE;
  const angle = Math.atan2(sin, cos);
  // Within a quarter degree of straight counts as straight.
  if (angle >= Math.PI - 0.25 * (Math.PI / 180)) return Math.PI;
  return Math.max(angle, MINIMUM_CORNER_ANGLE);
}

/**
 * ON_SubDEdge::UpdateEdgeSectorCoefficientsForExperts(true): fills in end
 * coefficients that the archive left unset and retags edges between two tagged
 * vertices.
 */
function updateCoefficients(level: SubDLevel): void {
  const { coefficients, edgeTags, edgeVertices, vertexTags } = level;
  const { start: faceStart, items: faces } = level.edgeFaces;
  const known = (x: number) => x >= 0 && x <= 1;
  let walk: SubDSectorWalk | undefined;
  // Results are shared by all edges of a sector, so each sector is walked once.
  let results: Float64Array | undefined;
  // Each sector is walked a few times at most, so all walks together cross
  // each face corner a few times. Only damaged sectors, where a walk turns back
  // on itself, are walked again from every edge. That costs time proportional
  // to the square of their size, so the steps of all walks are limited.
  const stepLimit =
    16 * (coefficients.length + level.faceEdges.items.length) + 4096;
  const checkSteps = () => {
    if (walk && walk.steps > stepLimit) rhinoError("Invalid 3DM SubD sector.");
  };

  const coefficient = (end: number): number => {
    const edge = end >>> 1,
      vertex = edgeVertices[end];
    if (edgeFaceCount(level, edge) === 0) return 0;
    results ??= new Float64Array(coefficients.length).fill(NaN);
    if (!Number.isNaN(results[end])) return results[end];
    walk ??= new SubDSectorWalk(level, corners());
    const face = faces[faceStart[edge]] >>> 1,
      first = level.faceEdges.start[face],
      count = level.faceEdges.start[face + 1] - first;
    let corner = corners()[2 * edge];
    if (corner >= count) return 0;
    if (cornerVertex(level, first + corner) !== vertex)
      corner = (corner + 1) % count;
    const limit =
      level.vertexFaces.start[vertex + 1] - level.vertexFaces.start[vertex];
    if (!walk.begin(face, corner)) return 0;
    if (!walk.rewind()) {
      // No crease ends this ring of faces, so none of its edges has a sector.
      results[end] = 0;
      if (walk.begin(face, corner))
        for (let i = 0; i < limit && walk.step(1); i++)
          results[walk.sides[0]] = 0;
      checkSteps();
      return 0;
    }
    const from = walk.sides[0];
    const passed: number[] = [];
    let value = 0;
    for (let sectorFaces = 1; sectorFaces <= limit; sectorFaces++) {
      if (walk.step(1)) {
        passed.push(walk.sides[0]);
        continue;
      }
      if (vertexTags[vertex] === VERTEX_CREASE)
        value = coefficientFromTheta(Math.PI / sectorFaces);
      else if (vertexTags[vertex] === VERTEX_DART)
        value =
          sectorFaces < 2
            ? 0
            : coefficientFromTheta((2 * Math.PI) / sectorFaces);
      else {
        const angle = sectorAngle(level, from, walk.sides[0]);
        if (angle > 0)
          value = coefficientFromTheta(
            cornerAngle(cornerAngleIndex(angle)) / sectorFaces,
          );
      }
      break;
    }
    for (const side of passed) results[side] = value;
    results[end] = value;
    checkSteps();
    return value;
  };
  let cornerCache: Uint32Array | undefined;
  const corners = () => (cornerCache ??= edgeCorners(level));

  for (let edge = 0; edge < edgeTags.length; edge++) {
    const at = 2 * edge;
    if (known(coefficients[at]) && known(coefficients[at + 1])) continue;
    coefficients[at] = coefficients[at + 1] = 0;
    if (!isSmoothEdge(edgeTags[edge])) continue;
    const tagged = [at, at + 1].filter((end) => {
      const tag = vertexTags[edgeVertices[end]];
      return tag >= VERTEX_CREASE;
    });
    if (tagged.length === 2 && edgeTags[edge] === EDGE_SMOOTH) {
      if (edgeFaceCount(level, edge) !== 2) {
        edgeTags[edge] = EDGE_CREASE;
        continue;
      }
      edgeTags[edge] = EDGE_SMOOTH_X;
    }
    for (const end of tagged) coefficients[end] = coefficient(end);
  }
}

// --- Subdivision points ------------------------------------------------------

/** ON_SubDFace subdivision point: the centroid, summed in the original order. */
function facePoint(level: SubDLevel, face: number, out: Point): void {
  const { points, edgeVertices } = level;
  const { start, items } = level.faceEdges;
  const first = start[face],
    count = start[face + 1] - first;
  const a = 3 * edgeVertices[items[first]],
    b = 3 * edgeVertices[items[first] ^ 1],
    c = 3 * edgeVertices[items[first + 2]],
    d = 3 * edgeVertices[items[first + 2] ^ 1];
  for (let i = 0; i < 3; i++) {
    const triangle = points[a + i] + points[b + i] + points[c + i];
    if (count === 3) {
      out[i] = triangle / 3;
      continue;
    }
    let sum = triangle + points[d + i];
    if (count === 4) {
      out[i] = sum * 0.25;
      continue;
    }
    let at = 4;
    for (; at + 1 < count; at += 2) {
      sum += points[3 * edgeVertices[items[first + at]] + i];
      sum += points[3 * edgeVertices[items[first + at] ^ 1] + i];
    }
    if (at < count) sum += points[3 * edgeVertices[items[first + at]] + i];
    out[i] = sum / count;
  }
}

/** Reads a stored point, or computes it when the archive has none. */
function savedPoint(
  saved: Float64Array | undefined,
  index: number,
  out: Point,
): boolean {
  if (!saved || Number.isNaN(saved[3 * index])) return false;
  for (let i = 0; i < 3; i++) out[i] = saved[3 * index + i];
  return true;
}

/** Writes the saved subdivision point of a face, or else its computed one, to `out`. */
export function faceSubdivisionPoint(
  level: SubDLevel,
  face: number,
  out: Point,
): void {
  if (!savedPoint(level.saved?.faces, face, out)) facePoint(level, face, out);
}

/**
 * ON_SubDEdge::GetFacePointSum(): adds the points of a face that are not on the
 * edge. Returns the edge count of the face, or zero if the edge is not part of it.
 */
function oppositePoints(
  level: SubDLevel,
  sums: FaceSums,
  face: number,
  edge: number,
  out: Point,
): number {
  const { points, edgeVertices } = level;
  const { start, items } = level.faceEdges;
  const first = start[face],
    count = start[face + 1] - first;
  const start0 = edgeVertices[2 * edge],
    end0 = edgeVertices[2 * edge + 1];
  if (count === 3 || count === 4) {
    let at = 0;
    while (at < count && items[first + at] >>> 1 !== edge) at++;
    if (at === count) return 0;
    const other = items[first + ((at + count - 2) % count)];
    const p = 3 * edgeVertices[other],
      q = 3 * edgeVertices[other ^ 1];
    if (count === 4) {
      for (let i = 0; i < 3; i++) out[i] = points[p + i] + points[q + i];
      return count;
    }
    if (edgeVertices[other] !== start0 && edgeVertices[other] !== end0)
      return 0;
    for (let i = 0; i < 3; i++) out[i] = points[q + i];
    return count;
  }
  if (count >= CACHE_FACE_EDGES) {
    let sum = sums.totals.get(face);
    if (sum === undefined) {
      sum = faceSum(level, first, count);
      sums.totals.set(face, sum);
      if (!sum && count >= PREFIX_FACE_EDGES) {
        // Keep at most two faces (the two sides of an edge). An evicted face
        // uses the ordinary loop below without rebuilding the cache.
        const ordered = (sums.ordered ??= new Map<number, OrderedFace>());
        if (ordered.size === 2) ordered.delete(ordered.keys().next().value!);
        ordered.set(face, orderedFace(level, first, count));
      }
    }
    if (sum) {
      for (let i = 0; i < 3; i++)
        out[i] = sum[i] - points[3 * start0 + i] - points[3 * end0 + i];
      return count;
    }
    const cached = sums.ordered?.get(face);
    if (cached && orderedOpposite(cached, start0, end0, out)) return count;
  }
  // Every directed edge ends at the next corner (checked by the reader).
  // Visit each start once in face order, skipping every occurrence of either
  // endpoint. Keep the three ordered sums local until the last addition.
  let x = 0,
    y = 0,
    z = 0;
  for (let at = first; at < first + count; at++) {
    const vertex = edgeVertices[items[at]];
    if (vertex === start0 || vertex === end0) continue;
    const offset = 3 * vertex;
    x += points[offset];
    y += points[offset + 1];
    z += points[offset + 2];
  }
  out[0] = x;
  out[1] = y;
  out[2] = z;
  return count;
}

/** Copy corners in face order and store the sum before each one. */
function orderedFace(
  level: SubDLevel,
  first: number,
  count: number,
): OrderedFace {
  const coordinates = new Float64Array(count * 3);
  const prefix = new Float64Array(count * 3);
  const offsets = new Map<number, number>();
  const sum: Point = [0, 0, 0];
  for (let at = 0; at < count; at++) {
    const vertex = cornerVertex(level, first + at);
    // An edge touching a repeated vertex must skip all of its occurrences.
    offsets.set(vertex, offsets.has(vertex) ? -1 : at * 3);
    for (let i = 0; i < 3; i++) {
      const value = level.points[3 * vertex + i];
      prefix[at * 3 + i] = sum[i];
      coordinates[at * 3 + i] = value;
      sum[i] += value;
    }
  }
  return { coordinates, prefix, offsets };
}

/** Resume the original sum immediately after the first omitted endpoint. */
function orderedOpposite(
  { coordinates, prefix, offsets }: OrderedFace,
  a: number,
  b: number,
  out: Point,
): boolean {
  const p = offsets.get(a) ?? -1,
    q = offsets.get(b) ?? -1;
  if (p < 0 || q < 0) return false;
  const begin = Math.min(p, q),
    end = Math.max(p, q);
  let x = prefix[begin],
    y = prefix[begin + 1],
    z = prefix[begin + 2];
  // Distinct endpoints are adjacent or form the closing edge.
  const closing = begin === 0 && end === coordinates.length - 3;
  if (!closing && end !== begin + 3) return false;
  const stop = closing ? end : coordinates.length;
  for (let i = closing ? 3 : end + 3; i < stop; i += 3) {
    x += coordinates[i];
    y += coordinates[i + 1];
    z += coordinates[i + 2];
  }
  out[0] = x;
  out[1] = y;
  out[2] = z;
  return true;
}

/**
 * Above 1024 sides the existing rule always subtracts the edge from a total.
 * Otherwise use that shortcut only if all possible partial sums are exact.
 * A repeated vertex needs the ordered path too, since it skips every occurrence.
 */
function faceSum(level: SubDLevel, first: number, count: number): Point | null {
  const sum: Point = [0, 0, 0];
  const vertices = count <= ORDERED_FACE_EDGES ? new Set<number>() : undefined;
  const peak: Point = [0, 0, 0];
  for (let at = first; at < first + count; at++) {
    const vertex = cornerVertex(level, at);
    vertices?.add(vertex);
    for (let i = 0; i < 3; i++) {
      const value = level.points[3 * vertex + i];
      sum[i] += value;
      peak[i] = Math.max(peak[i], Math.abs(value));
    }
  }
  if (!vertices) return sum;
  if (vertices.size !== count) return null;
  // The three sums are independent. A large offset on one axis must not
  // set the binary unit for a small displacement on another axis.
  // At most 2^10 terms of at most 2^42 units fit exactly in 53 bits, with
  // a spare bit for log2 rounding. The peak limit prevents overflow.
  const unit: Point = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    if (peak[i] > 2 ** 1012) return null;
    unit[i] = 2 ** Math.max(-1074, Math.ceil(Math.log2(peak[i])) - 42);
  }
  for (const vertex of vertices)
    for (let i = 0; i < 3; i++)
      if (level.points[3 * vertex + i] % unit[i] !== 0) return null;
  return sum;
}

/** Moves a subdivision point toward its sharp position. */
function blend(out: Point, sharp: Point, sharpness: number): void {
  const a = 1 - sharpness;
  for (let i = 0; i < 3; i++) out[i] = a * out[i] + sharpness * sharp[i];
}

const sum0: Point = [0, 0, 0],
  sum1: Point = [0, 0, 0],
  sharpPoint: Point = [0, 0, 0];

function edgePoint(
  level: SubDLevel,
  sums: FaceSums,
  edge: number,
  out: Point,
): void {
  if (savedPoint(level.saved?.edges, edge, out)) return;
  const { points, edgeVertices, edgeTags, vertexTags, coefficients } = level;
  const a = 3 * edgeVertices[2 * edge],
    b = 3 * edgeVertices[2 * edge + 1];
  // Creases, damaged edges and edges with a sharpness of one use the midpoint.
  for (let i = 0; i < 3; i++) out[i] = 0.5 * (points[a + i] + points[b + i]);
  const { start, items } = level.edgeFaces;
  const first = start[edge];
  if (!isSmoothEdge(edgeTags[edge]) || start[edge + 1] - first !== 2) return;
  const sharpness = averageSharpness(
    level.sharpness[2 * edge],
    level.sharpness[2 * edge + 1],
  );
  if (sharpness >= 1) return;
  const count0 = oppositePoints(level, sums, items[first] >>> 1, edge, sum0),
    count1 = oppositePoints(level, sums, items[first + 1] >>> 1, edge, sum1);
  if (count0 === 0 || count1 === 0) return;

  const smooth0 = vertexTags[a / 3] === VERTEX_SMOOTH,
    smooth1 = vertexTags[b / 3] === VERTEX_SMOOTH;
  const tagged = smooth0 ? 1 : 0,
    coefficient = coefficients[2 * edge + tagged];
  const even =
    (smooth0 && smooth1) ||
    coefficient === 0.5 ||
    edgeTags[edge] === EDGE_SMOOTH_X;
  if (!even && !((smooth0 || smooth1) && coefficient > 0 && coefficient < 1))
    return;
  const w0 = tagged === 0 ? coefficient : 1 - coefficient,
    w1 = tagged === 0 ? 1 - coefficient : coefficient;
  if (sharpness > 0) for (let i = 0; i < 3; i++) sharpPoint[i] = out[i];
  const f0 = count0 * 4,
    f1 = count1 * 4,
    x = 1 / f0 + 1 / f1 - 0.125;
  for (let i = 0; i < 3; i++) {
    const p = points[a + i],
      q = points[b + i],
      sum = p + q;
    const own = even ? 0.375 * sum : 0.75 * (w0 * p + w1 * q);
    if (count0 === 4 && count1 === 4)
      out[i] = own + 0.0625 * (sum0[i] + sum1[i]);
    else if (count0 === 3 && count1 === 3)
      out[i] = own + (0.5 * sum + sum0[i] + sum1[i]) / 12;
    else out[i] = own + x * sum + sum0[i] / f0 + sum1[i] / f1;
  }
  if (sharpness > 0) blend(out, sharpPoint, sharpness);
}

/**
 * ON_SubDVertex::GetSharpSubdivisionPoint(): returns the sharpness of a vertex
 * and stores its sharp position in sharpPoint.
 */
function vertexSharpness(level: SubDLevel, vertex: number): number {
  const { points, edgeVertices, edgeTags, sharpness, vertexTags } = level;
  const { start, items } = level.vertexEdges;
  let sharpEdges = 0,
    others = 0,
    maximum = 0,
    a = 0,
    b = 0;
  for (let at = start[vertex]; at < start[vertex + 1]; at++) {
    const edge = items[at],
      end = edgeVertices[2 * edge] === vertex ? 2 * edge : 2 * edge + 1;
    if (edgeTags[edge] !== EDGE_CREASE) {
      const value = sharpness[end];
      if (!(value > 0)) continue;
      sharpEdges++;
      maximum = Math.max(maximum, value);
    }
    if (others === 0) a = 3 * edgeVertices[end ^ 1];
    else if (others === 1) b = 3 * edgeVertices[end ^ 1];
    others++;
  }
  const tag = vertexTags[vertex];
  const creases = tag === VERTEX_CREASE ? 2 : tag === VERTEX_DART ? 1 : 0;
  if (sharpEdges === 0 || sharpEdges + creases < 2) return 0;
  for (let i = 0; i < 3; i++) {
    const p = points[3 * vertex + i];
    sharpPoint[i] =
      others === 2
        ? 0.75 * p + 0.125 * points[a + i] + 0.125 * points[b + i]
        : p;
  }
  return maximum;
}

const cornerSum: Point = [0, 0, 0];

function vertexPoint(
  level: SubDLevel,
  facePoints: Float64Array,
  vertex: number,
  out: Point,
): void {
  if (savedPoint(level.saved?.vertices, vertex, out)) return;
  const { points, edgeVertices, edgeTags, vertexTags } = level;
  const p = 3 * vertex;
  // Corners and damaged vertices keep their position.
  for (let i = 0; i < 3; i++) out[i] = points[p + i];
  const { start: edgeStart, items: edges } = level.vertexEdges;
  const first = edgeStart[vertex],
    n = edgeStart[vertex + 1] - first;
  const tag = vertexTags[vertex];
  if (n < 2 || tag === 0 || tag === VERTEX_CORNER) return;
  const neighbor = (at: number): number => {
    const edge = edges[first + at];
    return edgeVertices[
      edgeVertices[2 * edge] === vertex ? 2 * edge + 1 : 2 * edge
    ];
  };

  if (tag === VERTEX_CREASE) {
    let a = -1,
      b = -1;
    for (let at = 0; at < n; at++) {
      if (edgeTags[edges[first + at]] !== EDGE_CREASE) continue;
      const other = neighbor(at);
      if (a < 0) a = other;
      else if (other === a || other === b) continue;
      else if (b < 0) b = other;
      else return;
    }
    if (a < 0 || b < 0) return;
    const sharpness = vertexSharpness(level, vertex);
    if (sharpness >= 1) {
      for (let i = 0; i < 3; i++) out[i] = sharpPoint[i];
      return;
    }
    for (let i = 0; i < 3; i++)
      out[i] =
        (points[p + i] * 6 + (points[3 * a + i] + points[3 * b + i])) * 0.125;
    if (sharpness > 0) blend(out, sharpPoint, sharpness);
    return;
  }

  const { start: faceStart, items: faces } = level.vertexFaces;
  const firstFace = faceStart[vertex];
  if (faceStart[vertex + 1] - firstFace !== n) return;
  const faceEdges = level.faceEdges;
  const size = (at: number) => {
    const face = faces[firstFace + at];
    return faceEdges.start[face + 1] - faceEdges.start[face];
  };
  // Quads and triangles have their own weights when all faces are alike.
  let sides = size(0);
  if (sides > 4) sides = 0;
  cornerSum.fill(0);
  for (let at = 0; at < n && sides !== 0; at++) {
    if (size(at) !== sides) sides = 0;
    else if (sides === 4) {
      const from = faceEdges.start[faces[firstFace + at]];
      let i = 0;
      while (
        i < 4 &&
        edgeVertices[faceEdges.items[from + i]] !== vertex &&
        edgeVertices[faceEdges.items[from + i] ^ 1] !== vertex
      )
        i++;
      if (i === 4) {
        sides = 0;
        break;
      }
      const skip = cornerVertex(level, from + i) === vertex ? 2 : 3;
      const opposite = 3 * cornerVertex(level, from + ((i + skip) % 4));
      for (let j = 0; j < 3; j++) cornerSum[j] += points[opposite + j];
    }
  }
  const sharpness = vertexSharpness(level, vertex);
  if (sharpness >= 1) {
    for (let i = 0; i < 3; i++) out[i] = sharpPoint[i];
    return;
  }
  if (sides === 0) {
    cornerSum.fill(0);
    for (let at = 0; at < n; at++) {
      const face = 3 * faces[firstFace + at];
      for (let i = 0; i < 3; i++) cornerSum[i] += facePoints[face + i];
    }
  }
  sum0.fill(0);
  for (let at = 0; at < n; at++) {
    const other = 3 * neighbor(at);
    for (let i = 0; i < 3; i++) sum0[i] += points[other + i];
  }
  for (let i = 0; i < 3; i++) {
    const own = points[p + i];
    if (sides === 4)
      out[i] =
        (1 - 1.75 / n) * own +
        (1.5 / (n * n)) * sum0[i] +
        (0.25 / (n * n)) * cornerSum[i];
    else if (sides === 3)
      out[i] = (1 - 5 / (3 * n)) * own + (5 / (3 * n * n)) * sum0[i];
    else out[i] = (1 - 2 / n) * own + (1 / (n * n)) * (sum0[i] + cornerSum[i]);
  }
  if (sharpness > 0) blend(out, sharpPoint, sharpness);
}

// --- Topology ----------------------------------------------------------------

/** Groups list positions by key, keeping their order within each group. */
function group(
  count: number,
  length: number,
  key: (at: number) => number,
  value: (at: number) => number,
): SubDLists {
  const start = new Uint32Array(count + 1);
  for (let at = 0; at < length; at++) start[key(at) + 1]++;
  for (let i = 0; i < count; i++) start[i + 1] += start[i];
  const next = start.slice(0, count),
    items = new Uint32Array(length);
  for (let at = 0; at < length; at++) items[next[key(at)]++] = value(at);
  return { start, items };
}

/** ON_SubDimple::GlobalSubdivide(): applies one Catmull-Clark step to every face. */
export function refineSubD(level: SubDLevel): SubDLevel {
  const { edgeVertices, vertexTags } = level;
  const { start: faceStart, items: faceEdges } = level.faceEdges;
  const vertexCount = vertexTags.length,
    edgeCount = level.edgeTags.length,
    faceCount = faceStart.length - 1,
    corners = faceEdges.length;
  if (edgeCount === 0) rhinoError("Could not refine 3DM SubD.");
  updateCoefficients(level);
  const { coefficients, edgeTags, sharpness } = level;

  // New vertices come from faces, then edges, then vertices.
  const edgeBase = faceCount,
    vertexBase = faceCount + edgeCount;
  const points = new Float64Array(3 * (vertexBase + vertexCount)),
    tags = new Uint8Array(vertexBase + vertexCount).fill(VERTEX_SMOOTH);
  const point: Point = [0, 0, 0];
  for (let i = 0; i < faceCount; i++) {
    faceSubdivisionPoint(level, i, point);
    points.set(point, 3 * i);
  }
  const sums: FaceSums = { totals: new Map() };
  for (let i = 0; i < edgeCount; i++) {
    edgePoint(level, sums, i, point);
    points.set(point, 3 * (edgeBase + i));
    if (edgeTags[i] === EDGE_CREASE) tags[edgeBase + i] = VERTEX_CREASE;
  }
  for (let i = 0; i < vertexCount; i++) {
    vertexPoint(level, points, i, point);
    points.set(point, 3 * (vertexBase + i));
    tags[vertexBase + i] = vertexTags[i];
  }

  // Each edge splits in two. Each face corner adds one edge from the face point.
  const newEdges = 2 * edgeCount + corners;
  const newEdgeVertices = new Uint32Array(2 * newEdges),
    newEdgeTags = new Uint8Array(newEdges).fill(EDGE_SMOOTH),
    newCoefficients = new Float64Array(2 * newEdges),
    newSharpness = new Float32Array(2 * newEdges);
  for (let edge = 0; edge < edgeCount; edge++) {
    const at = 4 * edge;
    newEdgeVertices[at] = vertexBase + edgeVertices[2 * edge];
    newEdgeVertices[at + 1] = newEdgeVertices[at + 2] = edgeBase + edge;
    newEdgeVertices[at + 3] = vertexBase + edgeVertices[2 * edge + 1];
    const tag =
      edgeTags[edge] === EDGE_SMOOTH_X && edgeFaceCount(level, edge) === 2
        ? EDGE_SMOOTH
        : edgeTags[edge];
    newEdgeTags[2 * edge] = newEdgeTags[2 * edge + 1] = tag;
    for (let end = 0; end < 2; end++) {
      const coefficient = coefficients[2 * edge + end];
      if (
        !(coefficient >= 0 && coefficient < 1) &&
        coefficient !== UNSET_COEFFICIENT
      )
        rhinoError("Could not refine 3DM SubD.");
      if (
        tag === 0 ||
        vertexTags[edgeVertices[2 * edge + end]] !== VERTEX_SMOOTH
      )
        newCoefficients[at + 3 * end] = coefficient;
    }
    const s0 = sharpness[2 * edge],
      s1 = sharpness[2 * edge + 1];
    if (s0 > 0 || s1 > 0) {
      const start = sanitize(s0 - 1),
        end = sanitize(s1 - 1),
        middle = averageSharpness(start, end);
      newSharpness.set([start, middle, middle, end], at);
    }
  }

  // The face point edge at offset i of a face goes to the edge before corner i.
  const newFaceStart = new Uint32Array(corners + 1),
    newFaceEdges = new Uint32Array(4 * corners);
  for (let face = 0; face < faceCount; face++) {
    const first = faceStart[face],
      count = faceStart[face + 1] - first;
    for (let i = 0; i < count; i++) {
      const corner = first + i,
        next = first + ((i + 1) % count);
      const before = faceEdges[first + ((i + count - 1) % count)],
        after = faceEdges[corner];
      const spoke = 2 * edgeCount + corner;
      newEdgeVertices[2 * spoke] = face;
      newEdgeVertices[2 * spoke + 1] = edgeBase + (before >>> 1);
      // Two faces meet at a right angle across the crease, which gives one half.
      if (edgeTags[before >>> 1] === EDGE_CREASE)
        newCoefficients[2 * spoke + 1] = 0.5;
      newFaceStart[corner + 1] = 4 * (corner + 1);
      // Edge e becomes edges 2e and 2e + 1. A reversed edge keeps its direction.
      const beforeHalf = 2 * (before >>> 1) + 1 - (before & 1),
        afterHalf = 2 * (after >>> 1) + (after & 1);
      newFaceEdges[4 * corner] = 2 * beforeHalf + (before & 1);
      newFaceEdges[4 * corner + 1] = 2 * afterHalf + (after & 1);
      newFaceEdges[4 * corner + 2] = 2 * (2 * edgeCount + next) + 1;
      newFaceEdges[4 * corner + 3] = 2 * spoke;
    }
  }

  return {
    points,
    vertexTags: tags,
    vertexEdges: group(
      tags.length,
      newEdgeVertices.length,
      (at) => newEdgeVertices[at],
      (at) => at >>> 1,
    ),
    vertexFaces: group(
      tags.length,
      newFaceEdges.length,
      (at) => newEdgeVertices[newFaceEdges[at]],
      (at) => at >>> 2,
    ),
    edgeVertices: newEdgeVertices,
    edgeTags: newEdgeTags,
    coefficients: newCoefficients,
    sharpness: newSharpness,
    edgeFaces: group(
      newEdges,
      newFaceEdges.length,
      (at) => newFaceEdges[at] >>> 1,
      (at) => 2 * (at >>> 2) + (newFaceEdges[at] & 1),
    ),
    faceEdges: { start: newFaceStart, items: newFaceEdges },
  };
}
