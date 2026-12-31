import {
  catmullRom,
  computePathFrames,
  cubicBezier,
  quadraticBezier,
} from "@fourjs/math";
import { cardinalSplineTrajectory } from "@fourjs/motion";
import { Vector2, Vector3 } from "./math.js";

type Point = Vector2 | Vector3;
type Data = Record<string, unknown>;
const maxSamples = 1_000_000;
const maxKnots = 100_000;
const turn = 2 * Math.PI;

function count(n: unknown): number {
  if (
    typeof n !== "number" ||
    !Number.isSafeInteger(n) ||
    n < 1 ||
    n > maxSamples
  )
    throw new RangeError("Invalid curve sampling resolution.");
  return n;
}
function scalar(value: unknown) {
  if (typeof value !== "number" || !Number.isFinite(value))
    throw new TypeError("Expected a finite curve coordinate.");
  return value;
}
function read<T extends Point>(target: T, values: unknown): T {
  if (
    !Array.isArray(values) ||
    values.length !== ("isVector3" in target ? 3 : 2)
  )
    throw new TypeError("Invalid curve control point.");
  target.fromArray(values.map(scalar));
  return target;
}
// Native vector clone preserves the concrete compatibility subclass.
function duplicate<T extends Point>(point: T): T {
  return point.clone() as T;
}
function components<T extends Point>(
  out: T,
  component: (i: number) => number,
): T {
  const x = component(0),
    y = component(1);
  if ("isVector3" in out) out.set(x, y, component(2));
  else out.set(x, y);
  return out;
}
function distance(a: Point, b: Point) {
  return Math.hypot(
    a.x - b.x,
    a.y - b.y,
    "isVector3" in a && "isVector3" in b ? a.z - b.z : 0,
  );
}
function direction<T extends Point>(a: T, b: T, target?: T): T {
  const out = target ?? duplicate(a);
  components(out, (i) => b.getComponent(i) - a.getComponent(i));
  out.normalize();
  return out;
}
function lowerBound(lengths: number[], distance: number) {
  let lo = 0,
    hi = lengths.length - 1;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (lengths[mid] < distance) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** A parametric path with a cached chord table for distance-based sampling.
 * Subclasses supply getPoint; updateArcLengths refreshes the table after edits. */
export abstract class Curve<T extends Point = Point> {
  readonly isCurve = true;
  type = "Curve";
  arcLengthDivisions = 200;
  needsUpdate = false;
  cacheArcLengths?: number[];

  /** Evaluate a normalized parameter, optionally writing to an existing vector. */
  abstract getPoint(t: number, target?: T): T;
  /** Evaluate a fraction of the total path length. */
  getPointAt(u: number, target?: T): T {
    return this.getPoint(this.getUtoTmapping(u), target);
  }
  /** Include both endpoints at equal parameter intervals. */
  getPoints(divisions = 5): T[] {
    return Array.from({ length: count(divisions) + 1 }, (_, i) =>
      this.getPoint(i / divisions),
    );
  }
  /** Include both endpoints at approximately equal distances. */
  getSpacedPoints(divisions = 5): T[] {
    return Array.from({ length: count(divisions) + 1 }, (_, i) =>
      this.getPointAt(i / divisions),
    );
  }
  /** Length in scene units at the current sampling resolution. */
  getLength(): number {
    return this.getLengths().at(-1)!;
  }
  /** Cumulative chord distances from the beginning, starting with zero. */
  getLengths(divisions = this.arcLengthDivisions): number[] {
    count(divisions);
    if (!this.needsUpdate && this.cacheArcLengths?.length === divisions + 1)
      return this.cacheArcLengths;
    let previous = this.getPoint(0),
      total = 0;
    const lengths = [0];
    for (let i = 1; i <= divisions; i++) {
      const current = this.getPoint(i / divisions);
      total += distance(previous, current);
      lengths.push(scalar(total));
      previous = current;
    }
    this.needsUpdate = false;
    return (this.cacheArcLengths = lengths);
  }
  /** Refresh cached distances after mutating control points. */
  updateArcLengths(): void {
    this.needsUpdate = true;
    this.getLengths();
  }
  /** Map normalized or explicit distance back to the local parameter. */
  getUtoTmapping(u: number, absolute?: number): number {
    const lengths = this.getLengths(),
      length = lengths.at(-1)!;
    const at = Math.max(0, Math.min(length, scalar(absolute ?? u * length)));
    const i = lowerBound(lengths, at);
    const fraction =
      lengths[i] === at ? 0 : (lengths[i] - at) / (lengths[i] - lengths[i - 1]);
    return (i - fraction) / (lengths.length - 1);
  }
  /** A unit vector from nearby samples, with one-sided endpoint differences. */
  getTangent(t: number, target?: T): T {
    return direction(
      this.getPoint(Math.max(0, t - 1e-4)),
      this.getPoint(Math.min(1, t + 1e-4)),
      target,
    );
  }
  /** Evaluate a tangent at a distance fraction. */
  getTangentAt(u: number, target?: T): T {
    return this.getTangent(this.getUtoTmapping(u), target);
  }
  /** Transport normal and binormal vectors along the sampled trajectory. */
  computeFrenetFrames(segments: number, closed = false) {
    const frames = computePathFrames(
      {
        getTangentAt: (u) => {
          const p = this.getTangentAt(u);
          return "isVector3" in p ? p : new Vector3(p.x, p.y, 0);
        },
      },
      count(segments),
      closed,
    );
    const vectors = (values: typeof frames.tangents) =>
      values.map((p) => new Vector3().copy(p));
    return {
      tangents: vectors(frames.tangents),
      normals: vectors(frames.normals),
      binormals: vectors(frames.binormals),
    };
  }
  /** Duplicate editable control data, leaving the sampling cache independent. */
  clone(): this {
    const Constructor = this.constructor as new () => this;
    return new Constructor().copy(this);
  }
  /** Copy the sampling resolution and discard any previous distance table. */
  copy(source: this): this {
    this.arcLengthDivisions = source.arcLengthDivisions;
    this.cacheArcLengths = undefined;
    return this;
  }
  /** A curve record consumable by the native shape and tube readers. */
  toJSON(): Data {
    return {
      metadata: { version: 4.7, type: "Curve", generator: "Curve.toJSON" },
      arcLengthDivisions: this.arcLengthDivisions,
      type: this.type,
    };
  }
  /** Restore a curve header, validating the sampling budget before use. */
  fromJSON(data: Data): this {
    this.arcLengthDivisions = count(data.arcLengthDivisions ?? 200);
    this.cacheArcLengths = undefined;
    return this;
  }
}

abstract class ControlCurve<T extends Point> extends Curve<T> {
  protected abstract controls(): Record<string, T>;
  override copy(source: this): this {
    super.copy(source);
    const points = source.controls();
    for (const [name, p] of Object.entries(this.controls()))
      components(p, (i) => points[name].getComponent(i));
    return this;
  }
  override toJSON(): Data {
    const data = super.toJSON();
    for (const [name, p] of Object.entries(this.controls()))
      data[name] = p.toArray();
    return data;
  }
  override fromJSON(data: Data): this {
    super.fromJSON(data);
    for (const [name, p] of Object.entries(this.controls()))
      read(p, data[name]);
    return this;
  }
}

class Line<T extends Point> extends ControlCurve<T> {
  constructor(
    public v1: T,
    public v2: T,
  ) {
    super();
  }
  protected controls() {
    return { v1: this.v1, v2: this.v2 };
  }
  override getLength(): number {
    return scalar(distance(this.v1, this.v2));
  }
  override updateArcLengths(): void {
    // A line needs no chord table unless getLengths is explicitly requested.
    this.cacheArcLengths = undefined;
  }
  getPoint(t: number, target: T = duplicate(this.v1)): T {
    return components(target, (i) => {
      const a = this.v1.getComponent(i),
        b = this.v2.getComponent(i);
      return t === 1 ? b : a + (b - a) * t;
    });
  }
  override getPointAt(u: number, target?: T): T {
    return this.getPoint(u, target);
  }
  override getTangent(_t: number, target?: T): T {
    return direction(this.v1, this.v2, target);
  }
  override getTangentAt(u: number, target?: T): T {
    return this.getTangent(u, target);
  }
}

/** Straight section in the drawing plane. */
export class LineCurve extends Line<Vector2> {
  readonly isLineCurve = true;
  override type = "LineCurve";
  constructor(v1 = new Vector2(), v2 = new Vector2()) {
    super(v1, v2);
  }
}
/** Straight section in three dimensions. */
export class LineCurve3 extends Line<Vector3> {
  readonly isLineCurve3 = true;
  override type = "LineCurve3";
  constructor(v1 = new Vector3(), v2 = new Vector3()) {
    super(v1, v2);
  }
}

class Quadratic<T extends Point> extends ControlCurve<T> {
  constructor(
    public v0: T,
    public v1: T,
    public v2: T,
  ) {
    super();
  }
  protected controls() {
    return { v0: this.v0, v1: this.v1, v2: this.v2 };
  }
  getPoint(t: number, target: T = duplicate(this.v0)): T {
    return components(target, (i) =>
      quadraticBezier(
        t,
        this.v0.getComponent(i),
        this.v1.getComponent(i),
        this.v2.getComponent(i),
      ),
    );
  }
}
/** Quadratic Bézier with one editable interior control. */
export class QuadraticBezierCurve extends Quadratic<Vector2> {
  readonly isQuadraticBezierCurve = true;
  override type = "QuadraticBezierCurve";
  constructor(v0 = new Vector2(), v1 = new Vector2(), v2 = new Vector2()) {
    super(v0, v1, v2);
  }
}
/** Spatial quadratic Bézier. */
export class QuadraticBezierCurve3 extends Quadratic<Vector3> {
  readonly isQuadraticBezierCurve3 = true;
  override type = "QuadraticBezierCurve3";
  constructor(v0 = new Vector3(), v1 = new Vector3(), v2 = new Vector3()) {
    super(v0, v1, v2);
  }
}

class Cubic<T extends Point> extends ControlCurve<T> {
  constructor(
    public v0: T,
    public v1: T,
    public v2: T,
    public v3: T,
  ) {
    super();
  }
  protected controls() {
    return { v0: this.v0, v1: this.v1, v2: this.v2, v3: this.v3 };
  }
  getPoint(t: number, target: T = duplicate(this.v0)): T {
    return components(target, (i) =>
      cubicBezier(
        t,
        this.v0.getComponent(i),
        this.v1.getComponent(i),
        this.v2.getComponent(i),
        this.v3.getComponent(i),
      ),
    );
  }
}
/** Cubic Bézier with two editable interior controls. */
export class CubicBezierCurve extends Cubic<Vector2> {
  readonly isCubicBezierCurve = true;
  override type = "CubicBezierCurve";
  constructor(
    v0 = new Vector2(),
    v1 = new Vector2(),
    v2 = new Vector2(),
    v3 = new Vector2(),
  ) {
    super(v0, v1, v2, v3);
  }
}
/** Spatial cubic Bézier. */
export class CubicBezierCurve3 extends Cubic<Vector3> {
  readonly isCubicBezierCurve3 = true;
  override type = "CubicBezierCurve3";
  constructor(
    v0 = new Vector3(),
    v1 = new Vector3(),
    v2 = new Vector3(),
    v3 = new Vector3(),
  ) {
    super(v0, v1, v2, v3);
  }
}

const ellipseKeys = [
  "aX",
  "aY",
  "xRadius",
  "yRadius",
  "aStartAngle",
  "aEndAngle",
  "aRotation",
] as const;
/** A directed elliptical arc around a center, with angles and rotation in radians. */
export class EllipseCurve extends Curve<Vector2> {
  readonly isEllipseCurve = true;
  override type = "EllipseCurve";
  constructor(
    public aX = 0,
    public aY = 0,
    public xRadius = 1,
    public yRadius = 1,
    public aStartAngle = 0,
    public aEndAngle = turn,
    public aClockwise = false,
    public aRotation = 0,
  ) {
    super();
  }
  getPoint(t: number, target = new Vector2()) {
    // Retain very small positive sweeps and distinguish a full turn from a zero arc.
    const raw = this.aEndAngle - this.aStartAngle;
    let sweep = raw % turn;
    if (sweep < 0) sweep += turn;
    if (sweep < Number.EPSILON)
      sweep = Math.abs(raw) < Number.EPSILON ? 0 : turn;
    if (this.aClockwise && Math.abs(raw) >= Number.EPSILON)
      sweep = sweep === turn ? -turn : sweep - turn;
    const angle = this.aStartAngle + sweep * t;
    const x = this.xRadius * Math.cos(angle),
      y = this.yRadius * Math.sin(angle);
    const c = Math.cos(this.aRotation),
      s = Math.sin(this.aRotation);
    return target.set(this.aX + c * x - s * y, this.aY + s * x + c * y);
  }
  override copy(source: this): this {
    super.copy(source);
    for (const k of ellipseKeys) this[k] = source[k];
    this.aClockwise = source.aClockwise;
    return this;
  }
  override toJSON(): Data {
    const data = super.toJSON();
    for (const k of ellipseKeys) data[k] = this[k];
    data.aClockwise = this.aClockwise;
    return data;
  }
  override fromJSON(data: Data): this {
    super.fromJSON(data);
    const defaults = new EllipseCurve();
    for (const k of ellipseKeys) this[k] = scalar(data[k] ?? defaults[k]);
    this.aClockwise = data.aClockwise === true;
    return this;
  }
}
/** A circle or circular section. */
export class ArcCurve extends EllipseCurve {
  readonly isArcCurve = true;
  override type = "ArcCurve";
  constructor(
    x = 0,
    y = 0,
    radius = 1,
    start = 0,
    end = turn,
    clockwise = false,
  ) {
    super(x, y, radius, radius, start, end, clockwise);
  }
}

abstract class Spline<T extends Point> extends Curve<T> {
  constructor(
    public points: T[],
    private readonly PointType: new () => T,
  ) {
    super();
  }
  override copy(source: this): this {
    super.copy(source);
    this.points = source.points.map(duplicate);
    return this;
  }
  override toJSON(): Data {
    return {
      ...super.toJSON(),
      points: this.points.map((point) => point.toArray()),
    };
  }
  override fromJSON(data: Data): this {
    super.fromJSON(data);
    if (!Array.isArray(data.points) || data.points.length > maxKnots)
      throw new RangeError("Invalid spline controls.");
    this.points = data.points.map((p: unknown) =>
      read(new this.PointType(), p),
    );
    return this;
  }
}

/** Uniform Catmull–Rom in the drawing plane, with repeated end controls. */
export class SplineCurve extends Spline<Vector2> {
  readonly isSplineCurve = true;
  override type = "SplineCurve";
  constructor(points: Vector2[] = []) {
    super(points, Vector2);
  }
  getPoint(t: number, target = new Vector2()) {
    const points = this.points,
      last = points.length - 1;
    if (last < 0) throw new RangeError("Cannot sample an empty spline.");
    const x = Math.max(0, Math.min(1, t)) * last,
      i = Math.floor(x);
    const a = points[Math.max(0, i - 1)],
      b = points[i],
      c = points[Math.min(i + 1, last)],
      d = points[Math.min(i + 2, last)];
    return target.set(
      catmullRom(x - i, a.x, b.x, c.x, d.x),
      catmullRom(x - i, a.y, b.y, c.y, d.y),
    );
  }
}

type Mode = "centripetal" | "chordal" | "catmullrom";
/** Equal-time spline spans backed by fourJS's native cardinal trajectory. */
export class CatmullRomCurve3 extends Spline<Vector3> {
  readonly isCatmullRomCurve3 = true;
  override type = "CatmullRomCurve3";
  constructor(
    points: Vector3[] = [],
    public closed = false,
    public curveType: Mode = "centripetal",
    public tension = 0.5,
  ) {
    super(points, Vector3);
  }
  getPoint(t: number, target = new Vector3()) {
    const n = this.points.length;
    if (n < 2)
      throw new RangeError("A spatial spline needs at least two controls.");
    const spans = this.closed ? n : n - 1;
    const x = Math.max(0, Math.min(1, t)) * spans;
    const i = Math.min(Math.floor(x), spans - 1);
    // Only the adjacent four knots determine the current span. A live edit
    // is reflected immediately without rebuilding every span in a long path.
    const first = this.closed ? i - 1 : Math.max(0, i - 1);
    const last = this.closed ? i + 2 : Math.min(i + 2, n - 1);
    const points = [];
    for (let k = first; k <= last; k++) points.push(this.points[(k + n) % n]);
    const trajectory = cardinalSplineTrajectory({
      points,
      duration: last - first,
      mode: this.curveType === "catmullrom" ? "uniform" : this.curveType,
      tension: this.tension,
    });
    trajectory.samplePosition(x - first, target);
    return target;
  }
  override copy(source: this): this {
    super.copy(source);
    this.closed = source.closed;
    this.curveType = source.curveType;
    this.tension = source.tension;
    return this;
  }
  override toJSON(): Data {
    return {
      ...super.toJSON(),
      closed: this.closed,
      curveType: this.curveType,
      tension: this.tension,
    };
  }
  override fromJSON(data: Data): this {
    super.fromJSON(data);
    const mode = data.curveType ?? "centripetal";
    if (mode !== "centripetal" && mode !== "chordal" && mode !== "catmullrom")
      throw new TypeError("Invalid Catmull–Rom parameterization.");
    this.curveType = mode;
    this.closed = data.closed === true;
    this.tension = scalar(data.tension ?? 0.5);
    return this;
  }
}

/** A continuous chain of sections traversed by their cumulative lengths. */
export class CurvePath<T extends Point = Point> extends Curve<T> {
  override type = "CurvePath";
  readonly isCurvePath = true;
  curves: Curve<T>[] = [];
  autoClose = false;
  cacheLengths?: number[];

  /** Append a curve without changing its endpoints. */
  add(curve: Curve<T>): this {
    this.curves.push(curve);
    this.cacheLengths = this.cacheArcLengths = undefined;
    return this;
  }
  /** Insert the closing line once when the two endpoints differ. */
  closePath(): this {
    if (!this.curves.length) return this;
    const a = this.curves[0].getPoint(0),
      b = this.curves.at(-1)!.getPoint(1);
    if (distance(a, b) !== 0) {
      const line: Curve =
        "isVector3" in a && "isVector3" in b
          ? new LineCurve3(b, a)
          : new LineCurve(b as Vector2, a as Vector2);
      this.add(line as Curve<T>);
    }
    return this;
  }
  /** Length to the end of each section. */
  getCurveLengths(): number[] {
    if (this.cacheLengths?.length === this.curves.length)
      return this.cacheLengths;
    let total = 0;
    return (this.cacheLengths = this.curves.map((curve) =>
      scalar((total += curve.getLength())),
    ));
  }
  override getLength() {
    return this.getCurveLengths().at(-1) ?? 0;
  }
  override updateArcLengths(): void {
    this.cacheLengths = this.cacheArcLengths = undefined;
    for (const curve of this.curves) curve.updateArcLengths();
    this.getCurveLengths();
  }
  getPoint(t: number, target?: T): T {
    const ends = this.getCurveLengths();
    if (!ends.length) throw new RangeError("Cannot sample an empty path.");
    const at = Math.max(0, Math.min(1, t)) * ends.at(-1)!;
    const i = lowerBound(ends, at),
      curve = this.curves[i],
      length = curve.getLength();
    return curve.getPointAt(length ? 1 - (ends[i] - at) / length : 0, target);
  }
  override getPoints(divisions = 12): T[] {
    return this.sampleSections(count(divisions), { remaining: maxSamples });
  }
  private sampleSections(
    divisions: number,
    budget: { remaining: number },
  ): T[] {
    const points: T[] = [];
    for (const curve of this.curves) {
      const resolution =
        curve instanceof Line
          ? 1
          : curve instanceof EllipseCurve
            ? 2 * divisions
            : curve instanceof SplineCurve
              ? divisions * curve.points.length
              : divisions;
      let section: T[];
      if (curve instanceof CurvePath)
        section = (curve as CurvePath<T>).sampleSections(resolution, budget);
      else {
        budget.remaining -= resolution;
        if (budget.remaining < 0)
          throw new RangeError("Too many path samples.");
        section = curve.getPoints(resolution);
      }
      for (const p of section) {
        if (!points.length || distance(points.at(-1)!, p) !== 0) points.push(p);
      }
    }
    if (
      this.autoClose &&
      points.length > 1 &&
      distance(points[0], points.at(-1)!) !== 0
    )
      points.push(points[0]);
    return points;
  }
  override getSpacedPoints(divisions = 40): T[] {
    if (!this.curves.length) return [];
    const points = Array.from({ length: count(divisions) + 1 }, (_, i) =>
      this.getPoint(i / divisions),
    );
    if (this.autoClose) points.push(points[0]);
    return points;
  }
  override copy(source: this): this {
    super.copy(source);
    this.cacheLengths = undefined;
    this.autoClose = source.autoClose;
    this.curves = source.curves.map((c) => c.clone());
    return this;
  }
  override toJSON(): Data {
    return {
      ...super.toJSON(),
      autoClose: this.autoClose,
      curves: this.curves.map((c) => c.toJSON()),
    };
  }
  override fromJSON(data: Data): this {
    super.fromJSON(data);
    this.cacheLengths = undefined;
    this.autoClose = data.autoClose === true;
    this.curves = sections(data, 0, { knots: 0, samples: 0 }) as Curve<T>[];
    return this;
  }
}

const constructors = {
  LineCurve,
  LineCurve3,
  QuadraticBezierCurve,
  QuadraticBezierCurve3,
  CubicBezierCurve,
  CubicBezierCurve3,
  EllipseCurve,
  ArcCurve,
  SplineCurve,
  CatmullRomCurve3,
};
function sections(
  data: Data,
  depth: number,
  budget: { knots: number; samples: number },
): Curve[] {
  if (
    depth > 64 ||
    !Array.isArray(data.curves) ||
    data.curves.length > maxKnots
  )
    throw new RangeError("Invalid curve path.");
  return data.curves.map((entry: unknown) => {
    if (!entry || typeof entry !== "object")
      throw new TypeError("Invalid curve record.");
    const record = entry as Data;
    budget.knots += Array.isArray(record.points)
      ? Math.max(1, record.points.length)
      : 1;
    const divisions = count(record.arcLengthDivisions ?? 200);
    budget.samples +=
      record.type === "LineCurve" || record.type === "LineCurve3"
        ? 1
        : divisions;
    if (budget.knots > maxKnots || budget.samples > maxSamples)
      throw new RangeError("Curve path exceeds sampling budget.");
    if (record.type === "CurvePath") {
      const path = new CurvePath();
      path.arcLengthDivisions = count(record.arcLengthDivisions ?? 200);
      path.autoClose = record.autoClose === true;
      path.curves = sections(record, depth + 1, budget);
      return path;
    }
    const type = record.type;
    if (typeof type !== "string" || !Object.hasOwn(constructors, type))
      throw new TypeError("Unsupported curve type.");
    return new constructors[type as keyof typeof constructors]().fromJSON(
      record,
    );
  });
}
