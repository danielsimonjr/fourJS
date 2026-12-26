import { FourError } from "@fourjs/core";
import { type Ray, Vector3 } from "@fourjs/math";
import {
  exactHullPoints,
  hullCross,
  hullUnitNormal,
  outsideHullPlane,
} from "./hull-predicate.js";
import { BufferGeometry } from "./buffer-geometry.js";
import type { Point3D } from "./primitives-3d.js";

/** Outward-facing triangle and unit normal in the hull's coordinate space. */
export interface ConvexHullFace {
  readonly a: Point3D;
  readonly b: Point3D;
  readonly c: Point3D;
  readonly normal: Point3D;
}

interface WorkingFace {
  a: number;
  b: number;
  c: number;
  normal: Vector3;
  outside: number[];
  exact?: ReturnType<typeof hullCross>;
}

const tolerance = 64 * Number.EPSILON;

function degenerate(): never {
  throw new FourError(
    "INVALID_APPLICATION_STATE",
    "A 3D convex hull needs four noncoplanar finite points.",
  );
}

function distance(p: Point3D, a: Point3D, n: Point3D): number {
  return (p.x - a.x) * n.x + (p.y - a.y) * n.y + (p.z - a.z) * n.z;
}

/** Signed distance in scaled ray coordinates when the plane dot product cancels. */
function preciseOffset(
  { a, b, c, normal }: ConvexHullFace,
  origin: Point3D,
  scale: number,
): number {
  const point = exactHullPoints([a, b, c, origin, { x: scale, y: 0, z: 0 }]);
  const anchor = point(0),
    p = point(3);
  const n = hullCross(anchor, point(1), point(2));
  const dot =
    n[0] * (p[0] - anchor[0]) +
    n[1] * (p[1] - anchor[1]) +
    n[2] * (p[2] - anchor[2]);
  if (dot === 0n) return 0;
  // Divide by the largest normal component and restore its unit-vector
  // magnitude. The integer representing scale converts back to ray units.
  const abs = (x: bigint) => (x < 0n ? -x : x);
  const largest = n.map(abs).reduce((x, y) => (x > y ? x : y));
  const denominator = largest * point(4)[0];
  // Keep about 60 significant bits through the division. Either operand
  // can be too large to convert directly to a finite double.
  const shift = Math.min(
    1074,
    60 + denominator.toString(2).length - abs(dot).toString(2).length,
  );
  const scaled = Number((dot << BigInt(shift)) / denominator);
  return (
    scaled *
    Math.max(Math.abs(normal.x), Math.abs(normal.y), Math.abs(normal.z)) *
    2 ** -shift
  );
}

/** Creates a unit normal without squaring tiny cross products. */
function normalOf(a: Vector3, b: Vector3, c: Vector3): Vector3 {
  const normal = new Vector3()
    .subVectors(b, a)
    .cross(new Vector3().subVectors(c, a));
  const length = Math.hypot(normal.x, normal.y, normal.z);
  return length > 0 ? normal.divideScalar(length) : normal;
}

/** Returns the index which maximizes a nonnegative metric; ties retain input order. */
function farthest(
  points: readonly Vector3[],
  metric: (p: Vector3) => number,
): number {
  let best = 0,
    maximum = -1;
  for (let i = 0; i < points.length; i++) {
    const value = metric(points[i]);
    if (value > maximum) {
      maximum = value;
      best = i;
    }
  }
  return best;
}

/** Builds the hull in coordinates whose longest bounding-box extent is one. */
function build(
  points: Vector3[],
  a: number,
  b: number,
  original: readonly Point3D[],
): WorkingFace[] {
  const ab = new Vector3().subVectors(points[b], points[a]);
  const offset = new Vector3();
  const c = farthest(points, (p) =>
    offset.subVectors(p, points[a]).cross(ab).lengthSq(),
  );
  const n = normalOf(points[a], points[b], points[c]);
  const d = farthest(points, (p) => Math.abs(distance(p, points[a], n)));
  const height = distance(points[d], points[a], n);
  if (Math.abs(height) <= tolerance) degenerate();
  let integers: ReturnType<typeof exactHullPoints> | undefined;
  function exactPoint(i: number) {
    return (integers ??= exactHullPoints(original))(i);
  }
  function exactNormal(f: WorkingFace) {
    return (f.exact ??= hullCross(
      exactPoint(f.a),
      exactPoint(f.b),
      exactPoint(f.c),
    ));
  }
  const face = (a: number, b: number, c: number): WorkingFace => {
    const ab = points[b].clone().sub(points[a]),
      ac = points[c].clone().sub(points[a]);
    const edgeSum = ab.length() + ac.length();
    const normal = ab.cross(ac),
      area = Math.hypot(normal.x, normal.y, normal.z);
    if (area > 0) normal.divideScalar(area);
    const f: WorkingFace = { a, b, c, normal, outside: [] };
    // In normalized coordinates, endpoint roundoff perturbs the cross product
    // in proportion to the edge lengths. A skinny triangle amplifies that
    // error when its cross product is divided by its area to form a unit normal.
    if (8 * Number.EPSILON * edgeSum >= tolerance * area)
      f.normal = hullUnitNormal(exactNormal(f));
    return f;
  };
  // The tetrahedron establishes one outward winding. Newly added triangles
  // inherit it from the directed horizon edges, including very skinny faces.
  const seedFace = (a: number, b: number, c: number) =>
    height > 0 ? face(a, c, b) : face(a, b, c);
  let faces = [
    seedFace(a, b, c),
    seedFace(a, d, b),
    seedFace(b, d, c),
    seedFace(c, d, a),
  ];
  function outside(f: WorkingFace, index: number, signed: number) {
    if (Math.abs(signed) > 4 * tolerance) return signed > 0;
    if (index === f.a || index === f.b || index === f.c) return false;
    return outsideHullPlane(exactNormal(f), exactPoint(f.a), exactPoint(index));
  }
  const assign = (index: number, options: WorkingFace[]) => {
    let best: WorkingFace | undefined,
      maximum = -Infinity;
    for (const f of options) {
      const s = distance(points[index], points[f.a], f.normal);
      if (s > maximum && outside(f, index, s)) {
        maximum = s;
        best = f;
      }
    }
    best?.outside.push(index);
  };
  for (let i = 0; i < points.length; i++) assign(i, faces);
  let seed: WorkingFace | undefined;
  while ((seed = faces.find((f) => f.outside.length > 0))) {
    let tip = seed.outside[0],
      maximum = -Infinity;
    for (const index of seed.outside) {
      const s = distance(points[index], points[seed.a], seed.normal);
      if (s > maximum) {
        maximum = s;
        tip = index;
      }
    }
    const horizon = new Map<string, [number, number]>();
    // Interior edges occur twice with opposite winding. The unpaired edges
    // bound the hole left by removing the visible faces.
    const edge = (a: number, b: number) => {
      if (!horizon.delete(b + "," + a)) horizon.set(a + "," + b, [a, b]);
    };
    const remaining: WorkingFace[] = [],
      removed: WorkingFace[] = [];
    for (const f of faces) {
      if (outside(f, tip, distance(points[tip], points[f.a], f.normal))) {
        edge(f.a, f.b);
        edge(f.b, f.c);
        edge(f.c, f.a);
        removed.push(f);
      } else remaining.push(f);
    }
    const added: WorkingFace[] = [];
    for (const [a, b] of horizon.values()) added.push(face(a, b, tip));
    for (const f of removed)
      for (const index of f.outside) if (index !== tip) assign(index, added);
    faces = remaining.concat(added);
  }
  return faces;
}

/**
 * Triangulated three-dimensional convex hull computed from finite local-space
 * points. The result snapshots its vertices and rejects lower-dimensional inputs.
 */
export class ConvexHull {
  /** Hull boundary triangles with shared vertex snapshots and flat outward normals. */
  readonly faces: readonly ConvexHullFace[];
  readonly #scale: number;
  readonly #extent: number;
  readonly #lower: Vector3;
  readonly #anchors: Vector3[];

  constructor(source: readonly Point3D[]) {
    if (source.length < 4) degenerate();
    // When a complete facet ties for an extreme, choose a vertex of that
    // facet. A face-interior point chosen as a seed would add redundant seams.
    const points = [...source].sort(
      (a, b) => a.x - b.x || a.y - b.y || a.z - b.z,
    );
    const min = [0, 0, 0],
      max = [0, 0, 0],
      axes = ["x", "y", "z"] as const;
    let scale = 0;
    for (let i = 0; i < points.length; i++) {
      for (let k = 0; k < 3; k++) {
        const axis = axes[k],
          value = points[i][axis];
        if (!Number.isFinite(value)) degenerate();
        scale = Math.max(scale, Math.abs(value));
        if (value < points[min[k]][axis]) min[k] = i;
        if (value > points[max[k]][axis]) max[k] = i;
      }
    }
    if (scale === 0) degenerate();
    // A power of two preserves the significand when rescaling translated clouds.
    scale = 2 ** Math.min(1023, Math.floor(Math.log2(scale)));
    this.#scale = scale;
    this.#lower = new Vector3(
      points[min[0]].x / scale,
      points[min[1]].y / scale,
      points[min[2]].z / scale,
    );
    const ranges = axes.map(
      (axis, k) => points[max[k]][axis] / scale - this.#lower[axis],
    );
    this.#extent = Math.max(...ranges);
    if (this.#extent === 0) degenerate();
    const axis = ranges.indexOf(this.#extent);
    const normalized = points.map(
      (p) =>
        new Vector3(
          (p.x / scale - this.#lower.x) / this.#extent,
          (p.y / scale - this.#lower.y) / this.#extent,
          (p.z / scale - this.#lower.z) / this.#extent,
        ),
    );
    const faces = build(normalized, min[axis], max[axis], points);
    const vertices = new Map<number, Point3D>();
    const vertex = (i: number): Point3D => {
      let v = vertices.get(i);
      if (!v) {
        const { x, y, z } = points[i];
        v = Object.freeze({ x, y, z });
        vertices.set(i, v);
      }
      return v;
    };
    this.#anchors = faces.map((f) => normalized[f.a]);
    this.faces = Object.freeze(
      faces.map((f) =>
        Object.freeze({
          a: vertex(f.a),
          b: vertex(f.b),
          c: vertex(f.c),
          normal: Object.freeze({
            x: f.normal.x,
            y: f.normal.y,
            z: f.normal.z,
          }),
        }),
      ),
    );
  }

  /** Tests whether a point lies inside or on the hull boundary. */
  containsPoint(point: Point3D): boolean {
    const x = (point.x / this.#scale - this.#lower.x) / this.#extent;
    const y = (point.y / this.#scale - this.#lower.y) / this.#extent;
    const z = (point.z / this.#scale - this.#lower.z) / this.#extent;
    for (let i = 0; i < this.faces.length; i++) {
      const n = this.faces[i].normal,
        a = this.#anchors[i];
      if (!((x - a.x) * n.x + (y - a.y) * n.y + (z - a.z) * n.z <= tolerance))
        return false;
    }
    return true;
  }
  /** First forward surface hit, including the origin when it lies on the boundary. */
  intersectRay(ray: Ray, target: Vector3): Vector3 | null {
    return this.#clipRay(ray, target) ? target : null;
  }

  /** Tests the ray against the hull's face planes without allocating a hit point. */
  intersectsRay(ray: Ray): boolean {
    return this.#clipRay(ray);
  }

  #clipRay({ origin, direction }: Ray, target?: Vector3): boolean {
    // Scale positions and directions independently. The hit may be finite even
    // when its parameter or the displacement between two coordinates overflows.
    const extent = Math.max(
      this.#scale,
      Math.abs(origin.x),
      Math.abs(origin.y),
      Math.abs(origin.z),
    );
    const magnitude = Math.max(
      Math.abs(direction.x),
      Math.abs(direction.y),
      Math.abs(direction.z),
    );
    if (
      !Number.isFinite(extent) ||
      !Number.isFinite(magnitude) ||
      magnitude === 0
    )
      return false;
    const scale =
      extent === this.#scale
        ? extent
        : 2 ** Math.min(1023, Math.floor(Math.log2(extent)));
    const x = origin.x / scale,
      y = origin.y / scale,
      z = origin.z / scale;
    const dx = direction.x / magnitude,
      dy = direction.y / magnitude,
      dz = direction.z / magnitude;
    let enter = -Infinity;
    let exit = Infinity;
    let onBoundary = false;
    for (const face of this.faces) {
      const { a, normal } = face;
      const ox = (x - a.x / scale) * normal.x,
        oy = (y - a.y / scale) * normal.y,
        oz = (z - a.z / scale) * normal.z;
      let offset = ox + oy + oz;
      // Cancellation on a slanted face can round the offset to zero or
      // change its sign. Exact zeros without cancellation need no fallback.
      if (
        Math.abs(offset) <= 4 * tolerance &&
        Math.min(ox, oy, oz) < 0 &&
        Math.max(ox, oy, oz) > 0
      )
        offset = preciseOffset(face, origin, scale);
      const slope = dx * normal.x + dy * normal.y + dz * normal.z;
      if (slope === 0) {
        if (offset > 0) return false;
        if (offset === 0) onBoundary = true;
        continue;
      }
      const t = -offset / slope;
      if (slope < 0) enter = Math.max(enter, t);
      else exit = Math.min(exit, t);
      if (enter > exit || exit < 0) return false;
    }
    const hit =
      enter >= 0 ? enter : onBoundary && Number.isFinite(exit) ? 0 : exit;
    if (!Number.isFinite(hit)) return false;
    if (target) {
      if (hit === 0) target.copy(origin);
      else
        target.set(
          (x + hit * dx) * scale,
          (y + hit * dy) * scale,
          (z + hit * dz) * scale,
        );
    }
    return true;
  }
}

/** Builds a flat-shaded native triangle mesh from a point cloud or an existing hull. */
export function convexGeometry(
  source: readonly Point3D[] | Pick<ConvexHull, "faces">,
): BufferGeometry {
  const hull = "faces" in source ? source : new ConvexHull(source);
  const positions = new Float32Array(hull.faces.length * 9);
  const normals = new Float32Array(positions.length);
  let i = 0;
  for (const f of hull.faces)
    for (const p of [f.a, f.b, f.c]) {
      positions[i] = p.x;
      normals[i++] = f.normal.x;
      positions[i] = p.y;
      normals[i++] = f.normal.y;
      positions[i] = p.z;
      normals[i++] = f.normal.z;
    }
  return new BufferGeometry({ positions, normals });
}
