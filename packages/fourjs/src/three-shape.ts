import { curvePath } from "./three-tube.js";
import {
  projectedExtrusionGeometry,
  triangulatePolygon,
  type Point2D,
} from "@fourjs/geometry";
import {
  type RecordData,
  reserve,
  scalar,
  segments,
  Surface,
  turn,
} from "./three-primitive-surface.js";

function object(value: unknown): RecordData {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new TypeError("Expected a shape record.");
  return value as RecordData;
}
function point(value: unknown): Point2D {
  if (
    !Array.isArray(value) ||
    value.length !== 2 ||
    !value.every((v) => typeof v === "number" && Number.isFinite(v))
  )
    throw new TypeError("Invalid shape control point.");
  const [x, y] = value as number[];
  return { x, y };
}
/** Samples an r187 shape section in parameter order, before seam removal and triangulation. */
export function sampleCurve(c: RecordData, divisions: number): Point2D[] {
  let count = divisions,
    at: (u: number) => Point2D;
  if (c.type === "LineCurve") {
    return [point(c.v1), point(c.v2)];
  }
  if (c.type === "EllipseCurve" || c.type === "ArcCurve") {
    count *= 2;
    const x = scalar(c, "aX", 0),
      y = scalar(c, "aY", 0),
      rx = scalar(c, "xRadius", 1),
      ry = scalar(c, "yRadius", 1),
      start = scalar(c, "aStartAngle", 0),
      end = scalar(c, "aEndAngle", turn),
      rot = scalar(c, "aRotation", 0);
    const raw = end - start,
      same = Math.abs(raw) < Number.EPSILON;
    // Adding a full turn to a small positive angle can erase the sweep.
    let sweep = raw % turn;
    if (sweep < 0) sweep += turn;
    if (sweep < Number.EPSILON) sweep = same ? 0 : turn;
    if (!same && c.aClockwise === true)
      sweep = sweep === turn ? -turn : sweep - turn;
    at = (t) => {
      const a = start + sweep * t,
        dx = rx * Math.cos(a),
        dy = ry * Math.sin(a);
      return {
        x: x + Math.cos(rot) * dx - Math.sin(rot) * dy,
        y: y + Math.sin(rot) * dx + Math.cos(rot) * dy,
      };
    };
  } else if (c.type === "SplineCurve") {
    if (!Array.isArray(c.points) || c.points.length < 2)
      throw new TypeError("Invalid shape spline.");
    count *= c.points.length;
    reserve(count + 1);
    const points = c.points.map(point);
    at = (t) => {
      const p = t * (points.length - 1),
        i = Math.floor(p),
        u = p - i;
      const value = (key: "x" | "y") => {
        const a = points[Math.max(0, i - 1)][key],
          b = points[i][key],
          c = points[Math.min(i + 1, points.length - 1)][key],
          d = points[Math.min(i + 2, points.length - 1)][key];
        return (
          b +
          0.5 *
            u *
            (c -
              a +
              u * (2 * a - 5 * b + 4 * c - d + u * (3 * b - 3 * c + d - a)))
        );
      };
      return { x: value("x"), y: value("y") };
    };
  } else {
    if (c.type !== "QuadraticBezierCurve" && c.type !== "CubicBezierCurve")
      throw new TypeError("Unsupported shape curve.");
    const p0 = point(c.v0),
      p1 = point(c.v1),
      p2 = point(c.v2),
      p3 = c.type === "CubicBezierCurve" ? point(c.v3) : undefined;
    at = (t) => {
      const s = 1 - t;
      const value = (key: "x" | "y") =>
        p3
          ? s * s * s * p0[key] +
            3 * s * s * t * p1[key] +
            3 * s * t * t * p2[key] +
            t * t * t * p3[key]
          : s * s * p0[key] + 2 * s * t * p1[key] + t * t * p2[key];
      return { x: value("x"), y: value("y") };
    };
  }
  reserve(count + 1);
  return Array.from({ length: count + 1 }, (_, i) => at(i / count));
}
function contour(record: RecordData, divisions: number): Point2D[] {
  if (!Array.isArray(record.curves))
    throw new TypeError("Missing shape curves.");
  const ring: Point2D[] = [];
  for (const data of record.curves) {
    const pts = sampleCurve(object(data), divisions);
    reserve(ring.length + pts.length);
    for (const p of pts) {
      const prev = ring.at(-1);
      if (!prev || prev.x !== p.x || prev.y !== p.y) ring.push(p);
    }
  }
  const first = ring[0],
    last = ring.at(-1);
  if (first && last && Math.hypot(first.x - last.x, first.y - last.y) < 1e-12)
    ring.pop();
  return ring;
}
/** Reconstructs flat or extruded surfaces from scene-local Shape UUID references and their hole contours. */
export function decodeThreeShapeGeometry(
  d: RecordData,
  shapes: ReadonlyMap<string, RecordData>,
) {
  if (!Array.isArray(d.shapes)) throw new TypeError("Missing shape UUIDs.");
  const flat = d.type === "ShapeGeometry",
    options = flat ? d : object(d.options ?? {}),
    divisions = segments(options, "curveSegments", 12),
    out = new Surface();
  for (const [index, id] of d.shapes.entries()) {
    const shape = shapes.get(String(id));
    if (!shape) throw new TypeError("Unknown shape UUID.");
    const outline = contour(shape, divisions),
      holes = shape.holes ?? [];
    if (!Array.isArray(holes)) throw new TypeError("Invalid shape holes.");
    const rings = holes.map((h: unknown) => contour(object(h), divisions));
    const totalVertices = rings.reduce((n, r) => n + r.length, outline.length);
    reserve(out.positions.length / 3 + totalVertices);
    if (totalVertices === 0) {
      if (flat) out.groups.push([out.indices.length, 0, index]);
      else {
        const start = out.positions.length / 3;
        out.groups.push([start, 0, 0], [start, 0, 1]);
      }
      continue;
    }
    if (flat) {
      const start = out.indices.length,
        offset = out.positions.length / 3;
      for (const i of triangulatePolygon(outline, rings))
        out.indices.push(offset + i);
      for (const ring of [outline, ...rings]) {
        reserve(out.positions.length / 3 + ring.length);
        for (const p of ring) out.vertex(p.x, p.y, 0, 0, 0, 1, p.x, p.y);
      }
      out.groups.push([start, out.indices.length - start, index]);
    } else appendExtrusion(out, outline, rings, options);
  }
  return out.finish(flat);
}
function appendExtrusion(
  out: Surface,
  shape: Point2D[],
  holes: Point2D[][],
  options: RecordData,
) {
  const path =
      options.extrudePath === undefined
        ? undefined
        : curvePath(object(options.extrudePath), "extrusion"),
    depth = scalar(options, "depth", 1),
    steps = segments(options, "steps", 1),
    bevelEnabled = !path && options.bevelEnabled !== false,
    bevelSegments = segments(options, "bevelSegments", 3, 0),
    bevelThickness = scalar(options, "bevelThickness", 0.2);
  const vertices = holes.reduce((sum, ring) => sum + ring.length, shape.length);
  reserve(
    out.positions.length / 3 +
      6 *
        (vertices * (steps + 2 + (bevelEnabled ? 2 * bevelSegments : 0)) +
          holes.length * 2),
  );
  const rings = [shape, ...holes].map((r, i) => {
    const area = r.reduce((sum, a, j) => {
      const b = r[(j + 1) % r.length];
      return sum + a.x * b.y - b.x * a.y;
    }, 0);
    return (i === 0) === area > 0 ? r : r.reverse();
  });
  const geometry = projectedExtrusionGeometry(
    rings,
    depth,
    {
      steps,
      bevelEnabled,
      bevelSegments,
      bevelThickness,
      bevelSize: scalar(options, "bevelSize", bevelThickness - 0.1),
      bevelOffset: scalar(options, "bevelOffset", 0),
    },
    path,
  );
  try {
    const start = out.positions.length / 3;
    for (let i = 0; i < geometry.vertexCount; i++) {
      const p = i * 3,
        uv = i * 2;
      out.vertex(
        geometry.positions[p],
        geometry.positions[p + 1],
        geometry.positions[p + 2],
        geometry.normals![p],
        geometry.normals![p + 1],
        geometry.normals![p + 2],
        geometry.uvs![uv],
        geometry.uvs![uv + 1],
      );
    }
    for (const g of geometry.groups)
      out.groups.push([start + g.start, g.count, g.materialIndex]);
  } finally {
    geometry.dispose();
  }
}
