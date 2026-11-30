import { computePathFrames, Vector3 } from "@fourjs/math";
import { BufferGeometry } from "./buffer-geometry.js";
import {
  extrusionLayers,
  type ExtrusionProfileOptions,
} from "./extrusion-layers.js";
import { triangulatePolygon, type Point2D } from "./tessellation.js";
type Point = Readonly<{ x: number; y: number; z: number }>;
/** A curve parameterized by fraction of arc length, including both endpoints. */
export interface ExtrusionPath {
  /** Distributes residual frame twist across a closed sweep. */
  readonly closed?: boolean;
  getPointAt(fraction: number): Point;
  getTangentAt(fraction: number): Point;
}

/** Builds a nonindexed extrusion with world-projected UVs from oriented contour rings, including holes. */
export function projectedExtrusionGeometry(
  rings: readonly (readonly Point2D[])[],
  depth: number,
  options: ExtrusionProfileOptions,
  path?: ExtrusionPath,
  capped = true,
): BufferGeometry {
  const layers = extrusionLayers(
      rings,
      depth,
      path ? { steps: options.steps } : options,
    ),
    steps = options.steps ?? 1;
  const frames = path ? computePathFrames(path, steps, path.closed) : undefined;
  const faces = capped
    ? triangulatePolygon(layers[0].rings[0], layers[0].rings.slice(1))
    : [];
  const count =
    2 * faces.length +
    6 * (layers.length - 1) * rings.reduce((n, r) => n + r.length, 0);
  const positions = new Float32Array(count * 3),
    normals = new Float32Array(count * 3),
    uvs = new Float32Array(count * 2);
  let cursor = 0;
  const rows = layers.map((layer, i) => {
    const center = path?.getPointAt(i / steps);
    if (center && ![center.x, center.y, center.z].every(Number.isFinite))
      throw new RangeError("A swept extrusion requires finite path positions.");
    return layer.rings.flatMap((r) =>
      r.map((p) =>
        center && frames
          ? new Vector3(center.x, center.y, center.z)
              .addScaled(frames.normals[i], p.x)
              .addScaled(frames.binormals[i], p.y)
          : new Vector3(p.x, p.y, layer.z + depth / 2),
      ),
    );
  });
  function triangle(a: Vector3, b: Vector3, c: Vector3, axis?: "x" | "y") {
    const n = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
    for (const p of [a, b, c]) {
      p.toArray(positions, cursor * 3);
      n.toArray(normals, cursor * 3);
      uvs[cursor * 2] = axis ? p[axis] : p.x;
      uvs[cursor * 2 + 1] = axis ? 1 - p.z : p.y;
      cursor++;
    }
  }
  const bottom = rows[0],
    top = rows[rows.length - 1];

  for (let i = 0; i < faces.length; i += 3)
    triangle(bottom[faces[i + 2]], bottom[faces[i + 1]], bottom[faces[i]]);
  for (let i = 0; i < faces.length; i += 3)
    triangle(top[faces[i]], top[faces[i + 1]], top[faces[i + 2]]);
  const side = cursor;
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
  const geometry = new BufferGeometry({ positions, normals, uvs });
  if (capped) geometry.addGroup(0, side, 0);
  geometry.addGroup(side, cursor - side, 1);
  return geometry;
}
