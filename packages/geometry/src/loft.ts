import { Vector3 } from "@fourjs/math";
import { BufferGeometry } from "./buffer-geometry.js";
import { createIndices } from "./primitive-support.js";
import type { Point3D } from "./primitives-3d.js";
import { triangulatePolygon } from "./tessellation.js";

/** A closed section joins its first and last points. End caps have independent vertices for flat shading. */
export interface LoftOptions {
  readonly closed?: boolean;
  readonly capStart?: boolean;
  readonly capEnd?: boolean;
}

function distance(a: Point3D, b: Point3D) {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

/** Skins corresponding points on successive 3D sections, with distance-based UVs in both directions. */
export function loftGeometry(
  sections: readonly (readonly Point3D[])[],
  options: LoftOptions = {},
): BufferGeometry {
  const rows = sections.length,
    columns = sections[0]?.length ?? 0,
    closed = options.closed ?? true;
  if (
    rows < 2 ||
    columns < (closed ? 3 : 2) ||
    sections.some((s) => s.length !== columns)
  )
    throw new RangeError(
      "Lofts require at least two equal-sized sections with enough points for their topology.",
    );
  if ((options.capStart || options.capEnd) && columns < 3)
    throw new RangeError("Loft caps need three or more points.");
  for (const section of sections)
    for (const p of section)
      if (![p.x, p.y, p.z].every((v) => Number.isFinite(Math.fround(v))))
        throw new RangeError(
          "Loft coordinates must fit finite geometry positions.",
        );
  const stride = columns + Number(closed),
    count =
      rows * stride +
      columns * (Number(!!options.capStart) + Number(!!options.capEnd));
  const positions = new Float32Array(count * 3),
    uvs = new Float32Array(count * 2),
    dist = new Float64Array(rows),
    around = new Float64Array(stride);
  const draw: number[] = [];
  for (let i = 1; i < rows; i++) {
    let sum = 0;
    for (let j = 0; j < columns; j++)
      sum += distance(sections[i][j], sections[i - 1][j]);
    dist[i] = dist[i - 1] + sum / columns;
  }
  for (let i = 0; i < rows; i++) {
    const section = sections[i];
    for (let j = 1; j < stride; j++)
      around[j] =
        around[j - 1] + distance(section[j - 1], section[j % columns]);
    for (let j = 0; j < stride; j++) {
      const k = i * stride + j,
        p = section[j % columns];
      positions.set([p.x, p.y, p.z], k * 3);
      uvs[2 * k] = dist[rows - 1] ? dist[i] / dist[rows - 1] : i / (rows - 1);
      uvs[2 * k + 1] = around[stride - 1]
        ? around[j] / around[stride - 1]
        : j / (stride - 1);
      if (i < rows - 1 && j < stride - 1)
        draw.push(k, k + 1, k + stride, k + 1, k + stride + 1, k + stride);
    }
  }
  let next = rows * stride;
  function cap(row: number, neighbor: number) {
    const points = sections[row],
      origin = points[0],
      normal = new Vector3(),
      toward = new Vector3(),
      a = new Vector3(),
      b = new Vector3();
    for (let j = 0; j < columns; j++) {
      const p = points[j],
        q = points[(j + 1) % columns],
        other = sections[neighbor][j];
      a.set(p.x - origin.x, p.y - origin.y, p.z - origin.z);
      b.set(q.x - origin.x, q.y - origin.y, q.z - origin.z);
      normal.add(a.cross(b));
      toward.add(b.set(other.x - p.x, other.y - p.y, other.z - p.z));
    }
    if (!normal.lengthSq())
      throw new RangeError("Loft cap has zero projected area.");
    normal.normalize();
    if (normal.dot(toward) > 0) normal.scale(-1);
    const axis =
        Math.abs(normal.x) > 0.9 ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0),
      v = new Vector3().crossVectors(normal, axis).normalize(),
      u = new Vector3().crossVectors(v, normal);
    let x0 = Infinity,
      y0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity;
    const contour = points.map((p) => {
      a.set(p.x - origin.x, p.y - origin.y, p.z - origin.z);
      const x = a.dot(u),
        y = a.dot(v);
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
      return { x, y };
    });
    const faces = triangulatePolygon(contour);
    for (let j = 0; j < columns; j++) {
      const p = points[j];
      positions.set([p.x, p.y, p.z], (next + j) * 3);
      uvs.set(
        [(contour[j].x - x0) / (x1 - x0), (contour[j].y - y0) / (y1 - y0)],
        (next + j) * 2,
      );
    }
    for (let i = 0; i < faces.length; i += 3) {
      const a = faces[i],
        b = faces[i + 1],
        c = faces[i + 2],
        p = contour[a],
        q = contour[b],
        r = contour[c];
      const ccw = (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x) > 0;
      draw.push(next + a, next + (ccw ? b : c), next + (ccw ? c : b));
    }
    next += columns;
  }
  if (options.capStart) cap(0, 1);
  if (options.capEnd) cap(rows - 1, rows - 2);
  const indices = createIndices(draw.length, count);
  indices.set(draw);
  const g = new BufferGeometry({ positions, uvs, indices });
  g.computeVertexNormals();
  if (closed) {
    const normals = g.normals!,
      a = new Vector3(),
      b = new Vector3();
    for (let i = 0; i < rows; i++) {
      const start = i * stride * 3,
        end = start + (stride - 1) * 3;
      a.fromArray(normals, start).add(b.fromArray(normals, end)).normalize();
      a.toArray(normals, start);
      a.toArray(normals, end);
    }
  }
  return g;
}
