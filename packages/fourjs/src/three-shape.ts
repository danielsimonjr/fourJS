import { Vector3 } from "@fourjs/math";
import { computePathFrames } from "@fourjs/motion";
import { curvePath } from "./three-tube.js";
import {
  extrusionLayers,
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
function sampleCurve(c: RecordData, divisions: number): Point2D[] {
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
    let sweep = ((raw % turn) + turn) % turn;
    if (!same && sweep < Number.EPSILON) sweep = turn;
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
  if (!Array.isArray(d.shapes) || !d.shapes.length)
    throw new TypeError("Missing shape UUIDs.");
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
        : curvePath(object(options.extrudePath)),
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
  const layers = extrusionLayers(rings, depth, {
      steps,
      bevelEnabled,
      bevelSegments,
      bevelThickness,
      bevelSize: scalar(options, "bevelSize", bevelThickness - 0.1),
      bevelOffset: scalar(options, "bevelOffset", 0),
    }),
    frames = path ? computePathFrames(path, steps) : undefined;
  const rows = layers.map((layer, i) => {
    const center = path?.getPointAt(i / steps);
    return layer.rings.flatMap((r) =>
      r.map((p) =>
        center && frames
          ? center
              .clone()
              .addScaled(frames.normals[i], p.x)
              .addScaled(frames.binormals[i], p.y)
          : new Vector3(p.x, p.y, layer.z + depth / 2),
      ),
    );
  });
  function triangle(a: Vector3, b: Vector3, c: Vector3, axis?: "x" | "y") {
    const n = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
    for (const p of [a, b, c]) {
      out.indices.push(out.positions.length / 3);
      out.vertex(
        p.x,
        p.y,
        p.z,
        n.x,
        n.y,
        n.z,
        axis ? p[axis] : p.x,
        axis ? 1 - p.z : p.y,
      );
    }
  }
  const faces = triangulatePolygon(
      layers[0].rings[0],
      layers[0].rings.slice(1),
    ),
    bottom = rows[0],
    top = rows[rows.length - 1];
  const start = out.indices.length;
  for (let i = 0; i < faces.length; i += 3)
    triangle(bottom[faces[i + 2]], bottom[faces[i + 1]], bottom[faces[i]]);
  for (let i = 0; i < faces.length; i += 3)
    triangle(top[faces[i]], top[faces[i + 1]], top[faces[i + 2]]);
  out.groups.push([start, out.indices.length - start, 0]);
  const side = out.indices.length;
  let offset = 0;
  for (const ring of rings) {
    for (let j = 0; j < ring.length; j++) {
      const ia = offset + j,
        ib = offset + ((j + 1) % ring.length);
      for (let i = 0; i < rows.length - 1; i++) {
        const a = rows[i][ia],
          b = rows[i][ib],
          c = rows[i + 1][ib],
          d = rows[i + 1][ia],
          axis = Math.abs(a.y - b.y) < Math.abs(a.x - b.x) ? "x" : "y";
        triangle(a, b, d, axis);
        triangle(b, c, d, axis);
      }
    }
    offset += ring.length;
  }
  out.groups.push([side, out.indices.length - side, 1]);
}
