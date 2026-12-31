import {
  groupPathRings,
  isContourClockwise,
  signedContourArea,
  triangulatePolygon,
} from "@fourjs/geometry";
import { reference, type ResourceTables } from "./json-resources.js";
import { parseObjectGeometry } from "../three-primitive.js";
import { doc, id, records, vector } from "../three-object-data.js";
import { BufferGeometry } from "./geometry.js";
import { MathUtils, Vector2 } from "./math.js";
import { Color } from "./basic.js";
import {
  Curve,
  CurvePath,
  LineCurve,
  QuadraticBezierCurve,
  CubicBezierCurve,
  SplineCurve,
  EllipseCurve,
} from "./curves.js";

type XY = { x: number; y: number };
type RecordData = Record<string, unknown>;
const planar = new Set([
  "LineCurve",
  "QuadraticBezierCurve",
  "CubicBezierCurve",
  "SplineCurve",
  "EllipseCurve",
  "ArcCurve",
]);

/** Draw a planar sequence of editable curves for a shape or extrusion. */
export class Path extends CurvePath<Vector2> {
  override type = "Path";
  readonly currentPoint = new Vector2();
  constructor(points: readonly XY[] = []) {
    super();
    this.setFromPoints(points);
  }
  /** Start at the first vertex and append lines through the rest. */
  setFromPoints(points: readonly XY[]): this {
    if (points.length) {
      this.moveTo(points[0].x, points[0].y);
      for (const p of points.slice(1)) this.lineTo(p.x, p.y);
    }
    return this;
  }
  /** Move the pen without creating a segment. */
  moveTo(x: number, y: number): this {
    this.currentPoint.set(x, y);
    return this;
  }
  /** Draw a line from the current point. */
  lineTo(x: number, y: number): this {
    this.add(new LineCurve(this.currentPoint.clone(), new Vector2(x, y)));
    return this.moveTo(x, y);
  }
  /** Draw a quadratic Bézier segment. */
  quadraticCurveTo(cx: number, cy: number, x: number, y: number): this {
    this.add(
      new QuadraticBezierCurve(
        this.currentPoint.clone(),
        new Vector2(cx, cy),
        new Vector2(x, y),
      ),
    );
    return this.moveTo(x, y);
  }
  /** Draw a cubic Bézier segment. */
  bezierCurveTo(
    ax: number,
    ay: number,
    bx: number,
    by: number,
    x: number,
    y: number,
  ): this {
    this.add(
      new CubicBezierCurve(
        this.currentPoint.clone(),
        new Vector2(ax, ay),
        new Vector2(bx, by),
        new Vector2(x, y),
      ),
    );
    return this.moveTo(x, y);
  }
  /** Interpolate the pen position and the supplied knots. */
  splineThru(points: readonly Vector2[]): this {
    const last = points.at(-1);
    if (!last) throw new RangeError("A spline needs at least one knot.");
    this.add(new SplineCurve([this.currentPoint.clone(), ...points]));
    return this.moveTo(last.x, last.y);
  }
  /** Draw a circular arc with its centre relative to the pen. */
  arc(
    x: number,
    y: number,
    radius: number,
    start: number,
    end: number,
    clockwise = false,
  ): this {
    return this.ellipse(x, y, radius, radius, start, end, clockwise);
  }
  /** Draw a circular arc with an absolute centre. */
  absarc(
    x: number,
    y: number,
    radius: number,
    start: number,
    end: number,
    clockwise = false,
  ): this {
    return this.absellipse(x, y, radius, radius, start, end, clockwise);
  }
  /** Draw an ellipse with its centre relative to the pen. */
  ellipse(
    x: number,
    y: number,
    rx: number,
    ry: number,
    start: number,
    end: number,
    clockwise = false,
    rotation = 0,
  ): this {
    return this.absellipse(
      this.currentPoint.x + x,
      this.currentPoint.y + y,
      rx,
      ry,
      start,
      end,
      clockwise,
      rotation,
    );
  }
  /** Draw an ellipse and join any preceding segment to its starting point. */
  absellipse(
    x: number,
    y: number,
    rx: number,
    ry: number,
    start: number,
    end: number,
    clockwise = false,
    rotation = 0,
  ): this {
    const curve = new EllipseCurve(
      x,
      y,
      rx,
      ry,
      start,
      end,
      clockwise,
      rotation,
    );
    const a = curve.getPoint(0);
    if (this.curves.length && !this.currentPoint.equals(a))
      this.lineTo(a.x, a.y);
    this.add(curve);
    curve.getPoint(1, this.currentPoint);
    return this;
  }
  override copy(source: this): this {
    super.copy(source);
    this.currentPoint.copy(source.currentPoint);
    return this;
  }
  override toJSON(): RecordData {
    return { ...super.toJSON(), currentPoint: this.currentPoint.toArray() };
  }
  override fromJSON(data: RecordData): this {
    if (data.autoClose !== undefined && typeof data.autoClose !== "boolean")
      throw new TypeError("Expected a boolean JSON value.");
    const point = vector(data.currentPoint, 2),
      curves = records(data.curves);
    for (const entry of curves) {
      if (!planar.has(id(doc(entry).type)))
        throw new TypeError("Unsupported shape curve.");
    }
    super.fromJSON({ ...data, curves });
    this.currentPoint.fromArray(point);
    return this;
  }
}

/** A filled contour with optional hole paths. */
export class Shape extends Path {
  override type = "Shape";
  uuid = MathUtils.generateUUID();
  holes: Path[] = [];
  /** Return the sampled boundary of each hole. */
  getPointsHoles(divisions = 12): Vector2[][] {
    return this.holes.map((hole) => hole.getPoints(divisions));
  }
  /** Sample the outline and holes at the same resolution. */
  extractPoints(divisions = 12) {
    return {
      shape: this.getPoints(divisions),
      holes: this.getPointsHoles(divisions),
    };
  }
  override copy(source: this): this {
    super.copy(source);
    this.holes = source.holes.map((hole) => hole.clone());
    return this;
  }
  override toJSON() {
    return {
      ...super.toJSON(),
      uuid: this.uuid,
      holes: this.holes.map((h) => h.toJSON()),
    };
  }
  override fromJSON(data: RecordData): this {
    const uuid = id(data.uuid);
    const holes = records(data.holes).map((hole) =>
      new Path().fromJSON(doc(hole)),
    );
    super.fromJSON(data);
    this.uuid = uuid;
    this.holes = holes;
    return this;
  }
}

/** Signed area, winding and native indexed triangulation of planar contours. */
export class ShapeUtils {
  /** Signed area, positive for counterclockwise winding. */
  static area(points: readonly XY[]): number {
    return signedContourArea(points);
  }
  /** Whether the ordered points wind clockwise. */
  static isClockWise(points: readonly XY[]): boolean {
    return isContourClockwise(points);
  }
  /** Remove repeated closing vertices, then index the concatenated outline and holes. */
  static triangulateShape(contour: XY[], holes: XY[][] = []): number[][] {
    for (const ring of [contour, ...holes]) {
      const last = ring.at(-1);
      if (
        ring.length > 2 &&
        last &&
        ring[0].x === last.x &&
        ring[0].y === last.y
      )
        ring.pop();
    }
    if (contour.length < 3) return [];
    const indices = triangulatePolygon(contour, holes);
    const faces: number[][] = [];
    for (let i = 0; i < indices.length; i += 3)
      faces.push([indices[i], indices[i + 1], indices[i + 2]]);
    return faces;
  }
}

/** Group a multi-contour drawing into filled shapes with holes. */
export class ShapePath {
  type = "ShapePath";
  color = new Color();
  subPaths: Path[] = [];
  currentPath: Path | null = null;
  userData: {
    style?: { fillRule?: string; [key: string]: unknown };
    [key: string]: unknown;
  } = {};
  private pen(): Path {
    if (!this.currentPath) throw new Error("Call moveTo before drawing.");
    return this.currentPath;
  }
  /** Begin another contour. */
  moveTo(x: number, y: number): this {
    this.currentPath = new Path().moveTo(x, y);
    this.subPaths.push(this.currentPath);
    return this;
  }
  /** Append a line to the current contour. */
  lineTo(x: number, y: number): this {
    this.pen().lineTo(x, y);
    return this;
  }
  /** Append a quadratic Bézier to the current contour. */
  quadraticCurveTo(cx: number, cy: number, x: number, y: number): this {
    this.pen().quadraticCurveTo(cx, cy, x, y);
    return this;
  }
  /** Append a cubic Bézier to the current contour. */
  bezierCurveTo(
    ax: number,
    ay: number,
    bx: number,
    by: number,
    x: number,
    y: number,
  ): this {
    this.pen().bezierCurveTo(ax, ay, bx, by, x, y);
    return this;
  }
  /** Continue through the given spline knots. */
  splineThru(points: readonly Vector2[]): this {
    this.pen().splineThru(points);
    return this;
  }
  /** Keep original curves for nested rings, using sampled lines only for cuts at crossings. */
  toShapes(
    rule: string | boolean = this.userData.style?.fillRule ?? "nonzero",
  ): Shape[] {
    const paths = new Map<readonly XY[], Path>();
    const entries = this.subPaths
      .map((path) => {
        const points = path.getPoints();
        paths.set(points, path);
        return { points, area: Math.abs(ShapeUtils.area(points)) };
      })
      .sort((a, b) => b.area - a.area);
    const regions = groupPathRings(
      entries,
      rule === "evenodd" || rule === "even-odd" ? "even-odd" : "nonzero",
    );
    const resolve = (points: readonly XY[]) =>
      paths.get(points) ?? new Path(points).closePath();
    return regions.map(({ outline, holes }) => {
      const path = resolve(outline);
      const shape = new Shape();
      shape.curves = path.curves;
      shape.autoClose = path.autoClose;
      shape.currentPoint.copy(path.currentPoint);
      shape.holes = holes.map(resolve);
      return shape;
    });
  }
}
type Source = { uuid: string; toJSON(): RecordData };
type Shapes = Source | readonly Source[];

function fromTable(data: RecordData, table: Record<string, Source>): Source[] {
  if (!Array.isArray(data.shapes))
    throw new TypeError("Missing shape identifiers.");
  return data.shapes.map((id: unknown) => {
    if (typeof id !== "string" || !Object.hasOwn(table, id))
      throw new TypeError("Unknown shape identifier.");
    return table[id];
  });
}

class ShapeSurface extends BufferGeometry {
  private sources: readonly Source[];
  override copy(source: ShapeSurface): this {
    super.copy(source);
    this.sources = source.sources.slice();
    return this;
  }
  override toJSON(meta?: ResourceTables): RecordData {
    const result = super.toJSON();
    result.shapes = this.sources.map((shape) =>
      meta?.shapes ? reference(meta, "shapes", shape) : shape.uuid,
    );
    return result;
  }
  constructor(type: string, input: Shapes, params: RecordData) {
    const shapes: readonly Source[] = "uuid" in input ? [input] : input;
    const parameters = { ...params, shapes: shapes.map((s) => s.uuid) };
    super(
      parseObjectGeometry(
        { type, ...parameters },
        new Map(shapes.map((s) => [s.uuid, s.toJSON()])),
      ).geometry,
    );
    this.type = type;
    this.parameters = parameters;
    this.sources = shapes;
    if (type === "ShapeGeometry" && "uuid" in input) this.clearGroups();
  }
}
/** Triangulate a shape using the native polygon tessellator. */
export class ShapeGeometry extends ShapeSurface {
  constructor(
    shapes: Shapes = new Shape([
      { x: 0, y: 0.5 },
      { x: -0.5, y: -0.5 },
      { x: 0.5, y: -0.5 },
    ]),
    curveSegments = 12,
  ) {
    super("ShapeGeometry", shapes, { curveSegments });
  }
  static fromJSON(data: RecordData, shapes: Record<string, Source>) {
    return new ShapeGeometry(
      fromTable(data, shapes),
      data.curveSegments as number,
    );
  }
}
/** Sweep one or more filled contours, retaining shape references for Object JSON. */
export class ExtrudeGeometry extends ShapeSurface {
  constructor(
    shapes: Shapes = new Shape([
      { x: 0.5, y: 0.5 },
      { x: -0.5, y: 0.5 },
      { x: -0.5, y: -0.5 },
      { x: 0.5, y: -0.5 },
    ]),
    options: RecordData = {},
  ) {
    const path = options.extrudePath;
    super("ExtrudeGeometry", shapes, {
      options:
        path instanceof Curve
          ? { ...options, extrudePath: path.toJSON() }
          : options,
    });
  }
  static fromJSON(data: RecordData, shapes: Record<string, Source>) {
    return new ExtrudeGeometry(
      fromTable(data, shapes),
      data.options as RecordData,
    );
  }
}
