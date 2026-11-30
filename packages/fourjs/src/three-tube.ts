import { Vector3 } from "@fourjs/math";
import {
  ArcLengthPath,
  cardinalSplineTrajectory,
  ParametricTrajectory,
  computePathFrames,
  CubicBezierTrajectory,
  LinearTrajectory,
  type Trajectory,
} from "@fourjs/motion";
import {
  type RecordData,
  scalar,
  segments,
  reserve,
  Surface,
  turn,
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
/** Resolves a serialized 3D path to a native arc-length sampler. */
export function curvePath(record: RecordData) {
  const divisions = segments(record, "arcLengthDivisions", 200);
  if (
    divisions > 1000000 ||
    (Array.isArray(record.points) && record.points.length > 100000)
  )
    throw new RangeError("Tube path exceeds sample limit.");
  const section = curve(record);
  // Nonlinear r187 curves estimate tangent direction with clamped finite differences.
  const sampled =
    record.type === "LineCurve3"
      ? section
      : new ParametricTrajectory({
          duration: 1,
          position: (time, out) =>
            section.samplePosition(Math.min(1, Math.max(0, time)), out),
        });
  return Object.assign(new ArcLengthPath([sampled], divisions), {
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
  const path = curvePath(d.path as RecordData),
    frames = computePathFrames(path, rows, closed),
    out = new Surface();
  for (let row = 0; row <= rows; row++) {
    const index = closed && row === rows ? 0 : row,
      center = path.getPointAt(index / rows),
      normal = frames.normals[index],
      binormal = frames.binormals[index];
    for (let col = 0; col <= cols; col++) {
      const angle = (turn * col) / cols,
        n = normal
          .clone()
          .scale(-Math.cos(angle))
          .addScaled(binormal, Math.sin(angle))
          .normalize();
      out.vertex(
        center.x + radius * n.x,
        center.y + radius * n.y,
        center.z + radius * n.z,
        n.x,
        n.y,
        n.z,
        row / rows,
        col / cols,
      );
      if (row < rows && col < cols) {
        const a = row * (cols + 1) + col,
          b = a + cols + 1;
        out.indices.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
  }
  return out.finish();
}
