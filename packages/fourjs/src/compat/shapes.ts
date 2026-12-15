import { reference, type ResourceTables } from "./json-resources.js";
import { parseObjectGeometry } from "../three-primitive.js";
import { BufferGeometry } from "./geometry.js";
import { MathUtils, Vector2 } from "./math.js";

type XY = { x: number; y: number };
type RecordData = Record<string, unknown>;
/** Two-dimensional authoring path for the native Shape and Extrude readers. */
export class Path {
  type = "Path";
  readonly currentPoint = new Vector2();
  readonly curves: RecordData[] = [];
  autoClose = false;
  constructor(points: readonly XY[] = []) {
    if (points.length) {
      this.moveTo(points[0].x, points[0].y);
      for (const p of points.slice(1)) this.lineTo(p.x, p.y);
    }
  }
  moveTo(x: number, y: number) {
    this.currentPoint.set(x, y);
    return this;
  }
  lineTo(x: number, y: number) {
    this.curves.push({
      type: "LineCurve",
      v1: this.currentPoint.toArray(),
      v2: [x, y],
    });
    return this.moveTo(x, y);
  }
  quadraticCurveTo(cx: number, cy: number, x: number, y: number) {
    this.curves.push({
      type: "QuadraticBezierCurve",
      v0: this.currentPoint.toArray(),
      v1: [cx, cy],
      v2: [x, y],
    });
    return this.moveTo(x, y);
  }
  bezierCurveTo(
    ax: number,
    ay: number,
    bx: number,
    by: number,
    x: number,
    y: number,
  ) {
    this.curves.push({
      type: "CubicBezierCurve",
      v0: this.currentPoint.toArray(),
      v1: [ax, ay],
      v2: [bx, by],
      v3: [x, y],
    });
    return this.moveTo(x, y);
  }
  closePath() {
    const first = this.curves[0];
    if (!first) return this;
    const last = this.curves[this.curves.length - 1];
    const start = (first.v0 ?? first.v1) as number[];
    const end = (last.v3 ?? last.v2) as number[];
    // Closing adds a segment without changing the drawing cursor.
    if (start[0] !== end[0] || start[1] !== end[1])
      this.curves.push({
        type: "LineCurve",
        v1: end.slice(),
        v2: start.slice(),
      });
    return this;
  }
  toJSON(): RecordData {
    const metadata = { version: 4.7, type: "Curve", generator: "Curve.toJSON" };
    return {
      metadata,
      type: this.type,
      autoClose: this.autoClose,
      arcLengthDivisions: 200,
      currentPoint: this.currentPoint.toArray(),
      curves: this.curves.map((curve) => ({
        metadata: { ...metadata },
        arcLengthDivisions: 200,
        ...curve,
      })),
    };
  }
}
/** A filled contour with optional hole paths. */
export class Shape extends Path {
  override type = "Shape";
  uuid = MathUtils.generateUUID();
  holes: Path[] = [];
  override toJSON() {
    return {
      ...super.toJSON(),
      uuid: this.uuid,
      holes: this.holes.map((h) => h.toJSON()),
    };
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
    super("ExtrudeGeometry", shapes, { options });
  }
  static fromJSON(data: RecordData, shapes: Record<string, Source>) {
    return new ExtrudeGeometry(
      fromTable(data, shapes),
      data.options as RecordData,
    );
  }
}
