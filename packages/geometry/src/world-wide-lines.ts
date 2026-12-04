import { Matrix4, Vector3 } from "@fourjs/math";
import { BufferGeometry } from "./buffer-geometry.js";
import { dashedLineGeometry, type DashedLineOptions } from "./dashed-line.js";
import type { Point3D } from "./primitives-3d.js";
import {
  WIDE_LINE_ROUND_CAP_SEGMENTS,
  defaultWideLineCap,
  type WideLineCap,
} from "./wide-line-caps.js";

/** Physical stroke dimensions and camera-space projection for one view. */
export interface WorldWideLineOptions {
  /** Camera view matrix multiplied by the line's world matrix. */
  readonly viewFromLocal: Matrix4;
  readonly width: number;
  readonly perspective?: boolean;
  /** Camera near plane, used to trim segments before projecting caps. */
  readonly near: number;
  readonly segments?: boolean;
  readonly closed?: boolean;
  /** Defaults to round on solid lines and butt on dashed lines. */
  readonly cap?: WideLineCap;
  readonly dash?: Omit<
    DashedLineOptions,
    "closed" | "segments" | "continuousSegments"
  >;
}

interface ProjectedVertex {
  x: number;
  y: number;
  view: Vector3;
}

// The convex hull of two projected spheres is the silhouette of their capsule.
function convexHull(points: ProjectedVertex[]) {
  points.sort((a, b) => a.x - b.x || a.y - b.y);
  function chain(order: ProjectedVertex[]) {
    const result: ProjectedVertex[] = [];
    for (const p of order) {
      while (result.length >= 2) {
        const a = result[result.length - 2],
          b = result[result.length - 1];
        if ((b.x - a.x) * (p.y - a.y) > (b.y - a.y) * (p.x - a.x)) break;
        result.pop();
      }
      result.push(p);
    }
    result.pop();
    return result;
  }
  return chain(points).concat(chain(points.reverse()));
}

/** World-diameter ribbons with centerline depth. Rebuild when the camera or model
 * transform changes. Viewport dimensions do not affect physical width. */
export function worldWideLineGeometry(
  points: readonly Point3D[],
  options: WorldWideLineOptions,
): BufferGeometry {
  const {
    viewFromLocal,
    width,
    near,
    perspective = true,
    segments = false,
    closed = false,
    dash,
    cap = defaultWideLineCap(!!dash),
  } = options;
  const determinant = viewFromLocal.determinant();
  if (
    !Number.isFinite(determinant) ||
    determinant === 0 ||
    !Number.isFinite(width) ||
    width <= 0 ||
    !Number.isFinite(near) ||
    near <= 0
  )
    throw new RangeError(
      "World lines require finite positive width and near distance and an invertible model-view matrix.",
    );
  // Reuse the path walker for edge grouping, phase, coordinate validation and zero-length edges.
  const spans = dashedLineGeometry(points, {
    ...(dash ?? { dashSize: 1, gapSize: 0 }),
    segments,
    closed,
    continuousSegments: true,
  });
  const inverse = viewFromLocal.clone().invert(),
    radius = width / 2;
  const positions: number[] = [],
    indices: number[] = [];
  const vertex = (v: Vector3): ProjectedVertex => {
    const w = perspective ? -v.z : 1;
    return { x: v.x / w, y: v.y / w, view: v };
  };
  function endpointVertex(point: Vector3, center: Vector3) {
    if (perspective) point.multiplyScalar(center.z / point.z);
    else point.z = center.z;
    return vertex(point);
  }
  function sphere(center: Vector3) {
    const d = center.length();
    const axis =
      perspective && -center.z > radius
        ? center.clone().normalize()
        : new Vector3(0, 0, -1);
    const tangent = new Vector3(0, 1, 0).cross(axis).normalize();
    const bitangent = axis.clone().cross(tangent);
    const ratio = perspective && -center.z > radius ? radius / d : 0;
    const origin = center.clone().multiplyScalar(1 - ratio * ratio);
    const r = radius * Math.sqrt(1 - ratio * ratio);
    const ring: ProjectedVertex[] = [];
    for (let j = 0; j < WIDE_LINE_ROUND_CAP_SEGMENTS; j++) {
      const angle = (j * Math.PI) / (WIDE_LINE_ROUND_CAP_SEGMENTS / 2);
      const p = origin
        .clone()
        .addScaled(tangent, r * Math.cos(angle))
        .addScaled(bitangent, r * Math.sin(angle));
      // Project the tangent circle onto the endpoint depth without changing its screen silhouette.
      ring.push(endpointVertex(p, center));
    }
    return ring;
  }
  const triples = spans.positions;
  for (let i = 0; i < triples.length; i += 6) {
    const a = new Vector3(
      triples[i],
      triples[i + 1],
      triples[i + 2],
    ).applyMatrix4(viewFromLocal);
    const b = new Vector3(
      triples[i + 3],
      triples[i + 4],
      triples[i + 5],
    ).applyMatrix4(viewFromLocal);
    if (a.z > -near && b.z > -near) continue;
    const dir = b.clone().sub(a).normalize();
    const clippedA = a.z > -near,
      clippedB = b.z > -near;
    if (clippedA) a.lerp(b, (-near - a.z) / (b.z - a.z));
    if (clippedB) b.lerp(a, (-near - b.z) / (a.z - b.z));
    const up = dir
      .cross(perspective ? a.clone().add(b) : new Vector3(0, 0, -1))
      .normalize()
      .multiplyScalar(radius);
    const ends = (c: Vector3, clipped: boolean) =>
      cap === "round" && !clipped
        ? sphere(c)
        : [
            endpointVertex(c.clone().add(up), c),
            endpointVertex(c.clone().sub(up), c),
          ];
    const hull = convexHull([...ends(a, clippedA), ...ends(b, clippedB)]);
    const first = positions.length / 3;
    for (const p of hull) {
      p.view.applyMatrix4(inverse);
      positions.push(p.view.x, p.view.y, p.view.z);
    }
    for (let k = 1; k + 1 < hull.length; k++) {
      if (determinant < 0) indices.push(first, first + k + 1, first + k);
      else indices.push(first, first + k, first + k + 1);
    }
  }
  spans.dispose();
  return new BufferGeometry({
    positions: new Float32Array(positions),
    indices:
      positions.length / 3 > 65536
        ? new Uint32Array(indices)
        : new Uint16Array(indices),
  });
}
