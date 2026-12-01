import { curveTubeGeometry } from "@fourjs/geometry";
import { Vector3 } from "@fourjs/math";
import {
  ArcLengthPath,
  cardinalSplineTrajectory,
  ParametricTrajectory,
  CubicBezierTrajectory,
  LinearTrajectory,
  type Trajectory,
} from "@fourjs/motion";
import {
  type RecordData,
  scalar,
  segments,
  reserve,
} from "./three-primitive-surface.js";

function vector(value: unknown) {
  if (
    !Array.isArray(value) ||
    value.length !== 3 ||
    !value.every((v) => typeof v === "number" && Number.isFinite(v))
  )
    throw new TypeError("Invalid tube curve control point.");
  const coordinates = value as number[];
  return new Vector3(coordinates[0], coordinates[1], coordinates[2]);
}
function curve(d: RecordData): Trajectory {
  const duration = 1;
  if (d.type === "LineCurve3")
    return new LinearTrajectory({
      from: vector(d.v1),
      to: vector(d.v2),
      duration,
    });
  if (d.type === "QuadraticBezierCurve3")
    return CubicBezierTrajectory.fromQuadratic({
      p0: vector(d.v0),
      p1: vector(d.v1),
      p2: vector(d.v2),
      duration,
    });
  if (d.type === "CubicBezierCurve3")
    return new CubicBezierTrajectory({
      p0: vector(d.v0),
      p1: vector(d.v1),
      p2: vector(d.v2),
      p3: vector(d.v3),
      duration,
    });
  if (
    d.type !== "CatmullRomCurve3" ||
    !Array.isArray(d.points) ||
    d.points.length < 2
  )
    throw new TypeError("Unsupported tube curve.");
  return cardinalSplineTrajectory({
    points: d.points.map(vector),
    closed: d.closed === true,
    tension: scalar(d, "tension", 0.5),
    mode:
      d.curveType === "catmullrom"
        ? "uniform"
        : d.curveType === "chordal"
          ? "chordal"
          : "centripetal",
  });
}
/** Resolves a serialized 3D curve or composite CurvePath to a native arc-length sampler. */
export function curvePath(
  record: RecordData,
  usage: "tube" | "extrusion" = "tube",
) {
  let samples = 0,
    knots = 0;
  function read(
    d: RecordData,
    depth: number,
  ): { path: ArcLengthPath; length: number; composite?: Trajectory } {
    const divisions = segments(d, "arcLengthDivisions", 200);
    samples += divisions;
    knots += Array.isArray(d.points) ? d.points.length : 0;
    if (depth > 64 || samples > 1_000_000 || knots > 100_000)
      throw new RangeError("Tube path exceeds sample limit.");
    if (d.type === "CurvePath") {
      if (!Array.isArray(d.curves) || !d.curves.length)
        throw new TypeError("A composite tube path requires curve sections.");
      const children = d.curves.map((entry: unknown) => {
        if (!entry || typeof entry !== "object")
          throw new TypeError("Invalid tube path section.");
        return read(entry as RecordData, depth + 1);
      });
      let length = 0;
      const ends = children.map((child) => (length += child.length));
      // CurvePath.getPoint parametrizes children by cumulative distance. The enclosing
      // Curve.getPointAt applies its own sampled chord table to that composite curve.
      const composite = new ParametricTrajectory({
        duration: 1,
        position(time, out) {
          const distance = Math.min(1, Math.max(0, time)) * length;
          let low = 0,
            high = ends.length - 1;
          while (low < high) {
            const mid = Math.floor((low + high) / 2);
            if (ends[mid] < distance) low = mid + 1;
            else high = mid;
          }
          const child = children[low];
          return child.path.getPointAt(
            child.length ? 1 - (ends[low] - distance) / child.length : 0,
            out,
          );
        },
      });
      return {
        path: new ArcLengthPath([composite], divisions),
        length,
        composite,
      };
    }
    const section = curve(d);
    // Nonlinear r187 curves estimate tangent direction with clamped finite differences.
    const sampled =
      d.type === "LineCurve3"
        ? section
        : new ParametricTrajectory({
            duration: 1,
            position: (time, out) =>
              section.samplePosition(Math.min(1, Math.max(0, time)), out),
          });
    const path = new ArcLengthPath([sampled], divisions);
    return { path, length: path.length };
  }
  const { path, composite } = read(record, 0);
  if (usage === "extrusion" && composite) {
    // ExtrudeGeometry takes centers from CurvePath.getSpacedPoints, which
    // dispatches to getPoint. Its transported frames still use getTangentAt.
    return {
      closed: false,
      getPointAt: (t: number, out?: Vector3) =>
        composite.samplePosition(t, out),
      getTangentAt: (t: number, out?: Vector3) => path.getTangentAt(t, out),
    };
  }
  return Object.assign(path, {
    closed: record.type === "CatmullRomCurve3" && record.closed === true,
  });
}
/** Sweeps native transported frames around a serialized r187 3D curve. */
export function tube(d: RecordData) {
  const rows = segments(d, "tubularSegments", 64),
    cols = segments(d, "radialSegments", 8),
    radius = scalar(d, "radius", 1),
    closed = d.closed === true;
  reserve((rows + 1) * (cols + 1));
  if (!d.path || typeof d.path !== "object")
    throw new TypeError("Missing tube path.");
  return curveTubeGeometry(curvePath(d.path as RecordData), {
    tubularSegments: rows,
    radialSegments: cols,
    radius,
    closed,
  });
}
