/**
 * Rhino 3DM curves converted to line segments in file coordinates.
 *
 * Follows the `Read` and `Evaluate` methods of the openNURBS curve classes, and
 * keeps their order of operations so that sampled points match to the last bit.
 * See rhino-archive.ts for its notice.
 */
import type { RhinoArchiveReader, RhinoPoint3 } from "./rhino-archive.js";
import { rhinoError } from "./rhino-error.js";

const CLASS_LINE_CURVE = "4ed7d4db-e947-11d3-bfe5-0010830122f0";
const CLASS_POLYLINE_CURVE = "4ed7d4e6-e947-11d3-bfe5-0010830122f0";
const CLASS_ARC_CURVE = "cf33be2a-09b4-11d4-bffb-0010830122f0";
/** ON_NurbsCurve, followed by two identifiers from early toolkits. */
const CLASS_NURBS_CURVE = [
  "4ed7d4dd-e947-11d3-bfe5-0010830122f0",
  "5eaf1119-0b51-11d4-bffe-0010830122f0",
  "76a709d5-1550-11d4-8000-0010830122f0",
];
/** ON_PolyCurve, followed by an identifier from early toolkits. */
const CLASS_POLY_CURVE = [
  "4ed7d4e0-e947-11d3-bfe5-0010830122f0",
  "ef638317-154b-11d4-8000-0010830122f0",
];

const ZERO_TOLERANCE = 2.3283064365386962890625e-10;
const RELATIVE_TOLERANCE = 2.27373675443232059478759765625e-13;
const SQRT_EPSILON = 1.490116119384765625e-8;
/** openNURBS marks a missing number with this value and its negation. */
const UNSET_VALUE = 1.23432101234321e308;
/** Evaluation cost grows with the square of the order. Rhino itself stops at 12. */
const MAXIMUM_ORDER = 128;
/** Points along a curve that has neither authored vertices nor an arc angle. */
const CURVE_SAMPLES = 100;

/** Receives points in model coordinates and index pairs, one pair per line segment. */
export type RhinoSegmentVisitor = (
  positions: Float32Array,
  indices: Uint32Array,
) => void;

/** Charges and emits a chain of points as indexed segments. */
function append(
  reader: RhinoArchiveReader,
  count: number,
  point: (n: number) => RhinoPoint3,
  visit: RhinoSegmentVisitor,
): void {
  if (count < 2) return;
  reader.reserve(count * 12 + (count - 1) * 8);
  const positions = new Float32Array(count * 3);
  const indices = new Uint32Array((count - 1) * 2);
  for (let n = 0; n < count; n++) {
    positions.set(point(n), n * 3);
    if (n > 0) {
      indices[(n - 1) * 2] = n - 1;
      indices[(n - 1) * 2 + 1] = n;
    }
  }
  if (!positions.every(Number.isFinite)) rhinoError("Invalid 3DM curve point.");
  visit(positions, indices);
}

/** Emits `count` points spaced evenly over a parameter domain. */
function appendSamples(
  reader: RhinoArchiveReader,
  count: number,
  [start, end]: readonly [number, number],
  evaluate: (t: number) => RhinoPoint3,
  visit: RhinoSegmentVisitor,
): void {
  if (!(start < end)) rhinoError("Invalid 3DM curve domain.");
  append(
    reader,
    count,
    (n) =>
      evaluate(
        n === count - 1 ? end : start + (n / (count - 1)) * (end - start),
      ),
    visit,
  );
}

function interval(reader: RhinoArchiveReader): [start: number, end: number] {
  return [reader.f64(), reader.f64()];
}

function checkVersion(reader: RhinoArchiveReader): void {
  if (reader.packedVersion().major !== 1)
    rhinoError("Unsupported 3DM curve version.");
}

function readLine(reader: RhinoArchiveReader, visit: RhinoSegmentVisitor) {
  const ends = [reader.point(), reader.point()];
  const [start, end] = interval(reader);
  if (!(start < end)) rhinoError("Invalid 3DM curve domain.");
  if (reader.i32() !== 3) for (const p of ends) p[2] = 0;
  append(reader, 2, (n) => ends[n], visit);
}

function readPolyline(reader: RhinoArchiveReader, visit: RhinoSegmentVisitor) {
  append(reader, reader.count(24), () => reader.point(), visit);
}

/** ON_ArcCurve::Read() and ON_ArcCurve::Evaluate() */
function readArc(reader: RhinoArchiveReader, visit: RhinoSegmentVisitor) {
  const origin = reader.point(),
    xAxis = reader.vector(),
    yAxis = reader.vector();
  // Normal and plane equation.
  reader.skip(24 + 32);
  const radius = reader.f64();
  // Three obsolete points on the circle.
  reader.skip(72);
  const angles = interval(reader),
    domain = interval(reader);
  const planar = reader.i32() === 2;
  // Multiples of a rounded pi leave these residues where zero is meant.
  const sinOfPi = Math.max(
    Math.abs(Math.sin(4 * Math.PI)),
    Math.abs(Math.sin(Math.PI)),
  );
  const cosOfHalfPi = Math.max(
    Math.abs(Math.cos(4.5 * Math.PI)),
    Math.abs(Math.cos(0.5 * Math.PI)),
  );
  function evaluate(t: number): RhinoPoint3 {
    let x = t === domain[1] ? 1 : (t - domain[0]) / (domain[1] - domain[0]);
    if (angles[0] === angles[1]) x = 0;
    const angle = (1 - x) * angles[0] + x * angles[1];
    let c = Math.cos(angle),
      s = Math.sin(angle);
    if (Math.abs(c) <= cosOfHalfPi) {
      c = 0;
      s = s < 0 ? -1 : 1;
    } else if (Math.abs(s) <= sinOfPi) {
      s = 0;
      c = c < 0 ? -1 : 1;
    }
    c *= radius;
    s *= radius;
    const at = (axis: number) =>
      origin[axis] + c * xAxis[axis] + s * yAxis[axis];
    return [at(0), at(1), planar ? 0 : at(2)];
  }
  const degrees = ((angles[1] - angles[0]) / Math.PI) * 180;
  if (!Number.isFinite(degrees)) rhinoError("Invalid 3DM arc.");
  const count = Math.max(2, Math.floor(degrees / 5));
  appendSamples(reader, count, domain, evaluate, visit);
}

interface NurbsCurve {
  readonly dimension: number;
  readonly rational: boolean;
  readonly order: number;
  readonly count: number;
  readonly knots: readonly number[];
  /** Control vertices with homogeneous coordinates when rational. */
  readonly vertices: readonly number[];
}

/** ON_NurbsSpanIndex(): the span whose knots enclose `t`. */
function spanIndex({ order, count, knots }: NurbsCurve, t: number): number {
  // knots[order - 2] to knots[count - 1] bound the domain.
  let low = order - 2,
    high = count - 1;
  if (t >= knots[high]) {
    // The end of the domain belongs to its last span.
    while (high - 1 > low && knots[high - 1] === knots[high]) high--;
    return Math.min(count - order, high - 1 - (order - 2));
  }
  while (low + 1 < high) {
    const middle = (low + high) >> 1;
    if (t < knots[middle]) high = middle;
    else low = middle;
  }
  return low - (order - 2);
}

/** ON_EvaluateBezier(): de Casteljau's algorithm on the span's vertices. */
function evaluateBezier(
  curve: NurbsCurve,
  span: number,
  t0: number,
  t1: number,
  t: number,
): number[] {
  const { order, vertices } = curve;
  const size = curve.dimension + (curve.rational ? 1 : 0);
  const forward = t0 === t || (t <= 0.5 * (t0 + t1) && t !== t1);
  const cv: number[] = [];
  for (let i = 0; i < order; i++) {
    const at = (span + (forward ? i : order - 1 - i)) * size;
    for (let k = 0; k < size; k++) cv.push(vertices[at + k]);
  }
  const scale = 1 / (t1 - t0);
  const alpha0 = (forward ? t1 - t : t - t0) * scale,
    alpha1 = (forward ? t - t0 : t1 - t) * scale;
  if (alpha1 !== 0)
    for (let j = order - 1; j > 0; j--)
      for (let i = 0; i < j * size; i++)
        cv[i] = cv[i] * alpha0 + cv[i + size] * alpha1;
  return cv.slice(0, size);
}

/** ON_EvaluateNurbsBasis(), reduced to the values of the highest degree. */
function basis(
  knots: readonly number[],
  span: number,
  order: number,
  t: number,
): number[] {
  const degree = order - 1;
  const left: number[] = [],
    right: number[] = [];
  let values = [1];
  for (let j = 0; j < degree; j++) {
    left.push(t - knots[span + degree - 1 - j]);
    right.push(knots[span + degree + j] - t);
    const next: number[] = [];
    let x = 0;
    for (let r = 0; r <= j; r++) {
      const a0 = left[j - r],
        a1 = right[r];
      const y = values[r] / (a0 + a1);
      next.push(x + a1 * y);
      x = a0 * y;
    }
    next.push(x);
    values = next;
  }
  // The basis function of an end knot can miss one by a bit or two.
  const one = 1 - SQRT_EPSILON;
  const end = values[0] >= one ? 0 : values[degree] >= one ? degree : -1;
  if (
    end >= 0 &&
    values[end] <= 1 + SQRT_EPSILON &&
    values.every((value, i) => i === end || value === 0)
  )
    values[end] = 1;
  return values;
}

/** ON_NurbsCurve::Evaluate() */
function evaluateNurbs(curve: NurbsCurve, t: number): RhinoPoint3 {
  const { dimension, rational, order, knots, vertices } = curve;
  const size = dimension + (rational ? 1 : 0);
  const span = spanIndex(curve, t);
  const t0 = knots[span + order - 2],
    t1 = knots[span + order - 1];
  let value: number[];
  if (knots[span] === t0 && t1 === knots[span + 2 * order - 3])
    value = evaluateBezier(curve, span, t0, t1, t);
  else {
    const weights = basis(knots, span, order, t);
    value = Array.from({ length: size }, () => 0);
    for (let j = 0; j < order; j++)
      for (let k = 0; k < size; k++)
        value[k] += weights[j] * vertices[(span + j) * size + k];
  }
  if (order === 2)
    for (let k = 0; k < size; k++) {
      const a = vertices[span * size + k];
      if (a === vertices[(span + 1) * size + k]) value[k] = a;
    }
  if (rational) {
    if (value[dimension] === 0) rhinoError("Invalid 3DM curve weight.");
    const w = 1 / value[dimension];
    for (let k = 0; k < dimension; k++) value[k] *= w;
  }
  return [value[0], dimension > 1 ? value[1] : 0, dimension > 2 ? value[2] : 0];
}

/** ON_PointsAreCoincident() */
function coincident(a: RhinoPoint3, b: RhinoPoint3): boolean {
  return a.every((value, i) => {
    const difference = Math.abs(value - b[i]);
    return (
      difference <= ZERO_TOLERANCE ||
      difference <= (Math.abs(value) + Math.abs(b[i])) * RELATIVE_TOLERANCE
    );
  });
}

/** ON_NurbsCurve::IsValid() for a curve of degree one. */
function isPolyline(curve: NurbsCurve): boolean {
  const { dimension, rational, count, knots, vertices } = curve;
  const valid = (x: number) => Math.abs(x) < UNSET_VALUE;
  if (!knots.every((k, i) => valid(k) && (i === 0 || k > knots[i - 1])))
    return false;
  if (!vertices.every(valid)) return false;
  if (!rational) return true;
  const size = dimension + 1;
  const sign = Math.sign(vertices[dimension]);
  for (let i = 0; i < count; i++)
    if (!(vertices[i * size + dimension] * sign > 0)) return false;
  if (dimension > 3 || count > 2) return true;
  const start = evaluateNurbs(curve, knots[0]),
    end = evaluateNurbs(curve, knots[1]);
  return start.some((value, i) => value !== end[i]);
}

/** ON_Curve::IsClosed() */
function isClosed(curve: NurbsCurve): boolean {
  const { dimension, knots, count } = curve;
  if (dimension < 2) return false;
  const at = (x: number) =>
    evaluateNurbs(curve, (1 - x) * knots[0] + x * knots[count - 1]);
  const start = at(0),
    end = at(1);
  if (!coincident(start, end)) return false;
  return [at(1 / 3), at(2 / 3)].every(
    (inner) => !coincident(start, inner) && !coincident(end, inner),
  );
}

/** Keeps the first three coordinates of each control vertex, and its weight. */
function withoutHigherDimensions(curve: NurbsCurve): NurbsCurve {
  const { dimension, rational, count, vertices } = curve;
  const size = dimension + (rational ? 1 : 0),
    kept = rational ? 4 : 3;
  const compact: number[] = [];
  for (let i = 0; i < count; i++) {
    for (let k = 0; k < 3; k++) compact.push(vertices[i * size + k]);
    if (rational) compact.push(vertices[i * size + dimension]);
  }
  if (compact.length !== count * kept) rhinoError("Invalid 3DM NURBS curve.");
  return { ...curve, dimension: 3, vertices: compact };
}

/** ON_NurbsCurve::Read() */
function readNurbs(reader: RhinoArchiveReader, visit: RhinoSegmentVisitor) {
  const dimension = reader.i32(),
    rational = reader.i32() !== 0,
    order = reader.i32(),
    count = reader.i32();
  // Reserved flags and bounding box.
  reader.skip(8 + 48);
  if (dimension < 1 || order < 2 || count < order)
    rhinoError("Invalid 3DM NURBS curve.");
  if (order > MAXIMUM_ORDER) rhinoError("3DM NURBS curve order is too large.");
  if (reader.count(8) !== order + count - 2)
    rhinoError("Invalid 3DM NURBS knots.");
  const knots = reader.f64Array(order + count - 2);
  if (reader.i32() <= 0) rhinoError("Invalid 3DM NURBS vertices.");
  const size = dimension + (rational ? 1 : 0);
  const vertices = reader.f64Array(count * size);
  const curve = { dimension, rational, order, count, knots, vertices };
  if (order > 2) {
    if (!knots.every((k, i) => i === 0 || k >= knots[i - 1]))
      rhinoError("Invalid 3DM NURBS knots.");
    const domain = [knots[order - 2], knots[count - 1]] as const;
    // A sample only reads three coordinates and the weight, and each is
    // evaluated on its own, so the others are left out of the work.
    const sampled = dimension > 3 ? withoutHigherDimensions(curve) : curve;
    const evaluate = (t: number) => evaluateNurbs(sampled, t);
    appendSamples(reader, CURVE_SAMPLES, domain, evaluate, visit);
    return;
  }
  // ON_NurbsCurve::IsPolyline() returns the vertices of a valid curve.
  if (!isPolyline(curve)) return;
  const last = count >= 4 && isClosed(curve) ? count - 1 : -1;
  const vertex = (n: number): RhinoPoint3 => {
    const at = (n === last ? 0 : n) * size;
    const w = rational ? 1 / vertices[at + dimension] : 1;
    return [0, 1, 2].map((axis) =>
      axis < dimension ? vertices[at + axis] * w : 0,
    ) as RhinoPoint3;
  };
  append(reader, count, vertex, visit);
}

/** ON_PolyCurve::Read(): the segments of a composite curve in order. */
function readPolyCurve(
  reader: RhinoArchiveReader,
  visit: RhinoSegmentVisitor,
): boolean {
  const count = reader.i32();
  // Reserved numbers and bounding box.
  reader.skip(8 + 48);
  // Segment parameters.
  reader.skip(8 * reader.count(8));
  for (let i = 0; i < count; i++)
    if (!reader.object((classId) => readRhinoCurve(reader, classId, visit)))
      return false;
  return true;
}

/**
 * Visits the segments of the curve whose class data starts at the reader.
 * Returns false for a class without its own geometry: curve proxies and curves
 * on a surface only occur inside a running modeler.
 */
export function readRhinoCurve(
  reader: RhinoArchiveReader,
  classId: string,
  visit: RhinoSegmentVisitor,
): boolean {
  const poly = CLASS_POLY_CURVE.includes(classId);
  const read =
    classId === CLASS_LINE_CURVE
      ? readLine
      : classId === CLASS_POLYLINE_CURVE
        ? readPolyline
        : classId === CLASS_ARC_CURVE
          ? readArc
          : CLASS_NURBS_CURVE.includes(classId)
            ? readNurbs
            : undefined;
  if (!read && !poly) return false;
  checkVersion(reader);
  if (!read) return readPolyCurve(reader, visit);
  read(reader, visit);
  return true;
}
