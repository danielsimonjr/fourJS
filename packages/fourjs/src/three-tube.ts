import { Vector3 } from "@fourjs/math";
import {
  ArcLengthPath,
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
function curve(d: RecordData): Trajectory[] {
  const duration = 1;
  if (d.type === "LineCurve3")
    return [
      new LinearTrajectory({ from: vector(d.v1), to: vector(d.v2), duration }),
    ];
  if (d.type === "QuadraticBezierCurve3")
    return [
      CubicBezierTrajectory.fromQuadratic({
        p0: vector(d.v0),
        p1: vector(d.v1),
        p2: vector(d.v2),
        duration,
      }),
    ];
  if (d.type === "CubicBezierCurve3")
    return [
      new CubicBezierTrajectory({
        p0: vector(d.v0),
        p1: vector(d.v1),
        p2: vector(d.v2),
        p3: vector(d.v3),
        duration,
      }),
    ];
  if (
    d.type !== "CatmullRomCurve3" ||
    !Array.isArray(d.points) ||
    d.points.length < 2
  )
    throw new TypeError("Unsupported tube curve.");
  const points = d.points.map(vector),
    closed = d.closed === true,
    count = points.length,
    sections: Trajectory[] = [];
  const tension = scalar(d, "tension", 0.5),
    uniform = d.curveType === "catmullrom",
    exponent = d.curveType === "chordal" ? 1 : 0.5;
  const at = (i: number) => points[(i + count) % count];
  function tangent(
    prev: Vector3,
    center: Vector3,
    next: Vector3,
    a: number,
    b: number,
    span: number,
  ) {
    if (uniform) return next.clone().sub(prev).scale(tension);
    return center
      .clone()
      .sub(prev)
      .scale(1 / a)
      .sub(
        next
          .clone()
          .sub(prev)
          .scale(1 / (a + b)),
      )
      .add(
        next
          .clone()
          .sub(center)
          .scale(1 / b),
      )
      .scale(span);
  }
  for (let i = 0; i < count - (closed ? 0 : 1); i++) {
    const from = at(i),
      to = at(i + 1),
      before = i === 0 && !closed ? from.clone().scale(2).sub(to) : at(i - 1),
      after =
        i === count - 2 && !closed ? to.clone().scale(2).sub(from) : at(i + 2);
    const spacing = (a: Vector3, b: Vector3) => a.distanceTo(b) ** exponent;
    const interval = spacing(from, to),
      b = interval < 1e-4 ? 1 : interval,
      prior = spacing(before, from),
      next = spacing(to, after);
    const t1 = tangent(before, from, to, prior < 1e-4 ? b : prior, b, b),
      t2 = tangent(from, to, after, b, next < 1e-4 ? b : next, b);
    sections.push(
      new CubicBezierTrajectory({
        duration,
        p0: from,
        p1: from.clone().addScaled(t1, 1 / 3),
        p2: to.clone().addScaled(t2, -1 / 3),
        p3: to,
      }),
    );
  }
  return sections;
}
/** Resolves a serialized 3D path to a native arc-length sampler. */
export function curvePath(record: RecordData) {
  const divisions = segments(record, "arcLengthDivisions", 200);
  if (
    divisions > 1000000 ||
    (Array.isArray(record.points) && record.points.length > 100000)
  )
    throw new RangeError("Tube path exceeds sample limit.");
  const sections = curve(record),
    whole = new ParametricTrajectory({
      duration: 1,
      position(time, out) {
        const t = Math.min(1, Math.max(0, time)) * sections.length;
        const section = Math.min(Math.floor(t), sections.length - 1);
        return sections[section].samplePosition(t - section, out);
      },
    }),
    path = new ArcLengthPath(
      record.type === "LineCurve3" ? sections : [whole],
      divisions,
    );
  return path;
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
