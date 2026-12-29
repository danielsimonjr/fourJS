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
  nx: number;
  ny: number;
  nz: number;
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

/** Builds the hull in coordinates whose longest bounding-box extent is one. */
function build(
  px: Float64Array,
  py: Float64Array,
  pz: Float64Array,
  a: number,
  b: number,
  original: readonly Point3D[],
): WorkingFace[] {
  const count = px.length;
  const ax = px[a],
    ay = py[a],
    az = pz[a];
  const abx = px[b] - ax,
    aby = py[b] - ay,
    abz = pz[b] - az;

  let c = 0;
  let maxCrossSq = -1;
  for (let i = 0; i < count; i++) {
    const ox = px[i] - ax;
    const oy = py[i] - ay;
    const oz = pz[i] - az;
    const cx = oy * abz - oz * aby;
    const cy = oz * abx - ox * abz;
    const cz = ox * aby - oy * abx;
    const lenSq = cx * cx + cy * cy + cz * cz;
    if (lenSq > maxCrossSq) {
      maxCrossSq = lenSq;
      c = i;
    }
  }

  const acx = px[c] - ax,
    acy = py[c] - ay,
    acz = pz[c] - az;
  let snx = aby * acz - abz * acy;
  let sny = abz * acx - abx * acz;
  let snz = abx * acy - aby * acx;
  const sLenSq = snx * snx + sny * sny + snz * snz;
  const sLen =
    sLenSq > 1e-300 && sLenSq < 1e300
      ? Math.sqrt(sLenSq)
      : Math.hypot(snx, sny, snz);
  if (sLen > 0) {
    snx /= sLen;
    sny /= sLen;
    snz /= sLen;
  }

  let d = 0;
  let maxDist = -1;
  for (let i = 0; i < count; i++) {
    const val = Math.abs(
      (px[i] - ax) * snx + (py[i] - ay) * sny + (pz[i] - az) * snz,
    );
    if (val > maxDist) {
      maxDist = val;
      d = i;
    }
  }
  const height = (px[d] - ax) * snx + (py[d] - ay) * sny + (pz[d] - az) * snz;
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

  function createFace(fa: number, fb: number, fc: number): WorkingFace {
    const fax = px[fa],
      fay = py[fa],
      faz = pz[fa];
    const e1x = px[fb] - fax,
      e1y = py[fb] - fay,
      e1z = pz[fb] - faz;
    const e2x = px[fc] - fax,
      e2y = py[fc] - fay,
      e2z = pz[fc] - faz;
    const edgeSum =
      Math.sqrt(e1x * e1x + e1y * e1y + e1z * e1z) +
      Math.sqrt(e2x * e2x + e2y * e2y + e2z * e2z);
    let nx = e1y * e2z - e1z * e2y;
    let ny = e1z * e2x - e1x * e2z;
    let nz = e1x * e2y - e1y * e2x;
    const areaSq = nx * nx + ny * ny + nz * nz;
    const area =
      areaSq > 1e-300 && areaSq < 1e300
        ? Math.sqrt(areaSq)
        : Math.hypot(nx, ny, nz);
    if (area > 0) {
      nx /= area;
      ny /= area;
      nz /= area;
    }
    const f: WorkingFace = { a: fa, b: fb, c: fc, nx, ny, nz, outside: [] };
    // In normalized coordinates, endpoint roundoff perturbs the cross product
    // in proportion to the edge lengths. A skinny triangle amplifies that
    // error when its cross product is divided by its area to form a unit normal.
    if (8 * Number.EPSILON * edgeSum >= tolerance * area) {
      const exactN = hullUnitNormal(exactNormal(f));
      f.nx = exactN.x;
      f.ny = exactN.y;
      f.nz = exactN.z;
    }
    return f;
  }

  // The tetrahedron establishes one outward winding. Newly added triangles
  // inherit it from the directed horizon edges, including very skinny faces.
  const seedFace = (fa: number, fb: number, fc: number) =>
    height > 0 ? createFace(fa, fc, fb) : createFace(fa, fb, fc);
  let faces: WorkingFace[] = [
    seedFace(a, b, c),
    seedFace(a, d, b),
    seedFace(b, d, c),
    seedFace(c, d, a),
  ];

  const outsideTol = 4 * tolerance;
  function outside(f: WorkingFace, index: number, signed: number): boolean {
    if (Math.abs(signed) > outsideTol) return signed > 0;
    if (index === f.a || index === f.b || index === f.c) return false;
    return outsideHullPlane(exactNormal(f), exactPoint(f.a), exactPoint(index));
  }

  function assign(index: number, options: WorkingFace[]): void {
    const x = px[index],
      y = py[index],
      z = pz[index];
    let best: WorkingFace | undefined;
    let maximum = -Infinity;
    for (let j = 0; j < options.length; j++) {
      const f = options[j];
      const fa = f.a;
      const s = (x - px[fa]) * f.nx + (y - py[fa]) * f.ny + (z - pz[fa]) * f.nz;
      if (s > maximum && outside(f, index, s)) {
        maximum = s;
        best = f;
      }
    }
    if (best !== undefined) best.outside.push(index);
  }

  for (let i = 0; i < count; i++) assign(i, faces);

  const horizon = new Map<number, number>();
  const stride = count;
  while (true) {
    let seed: WorkingFace | undefined;
    for (let i = 0; i < faces.length; i++) {
      if (faces[i].outside.length > 0) {
        seed = faces[i];
        break;
      }
    }
    if (seed === undefined) break;

    const seedOut = seed.outside;
    const sa = seed.a;
    const sax = px[sa],
      say = py[sa],
      saz = pz[sa];
    const snx2 = seed.nx,
      sny2 = seed.ny,
      snz2 = seed.nz;
    let tip = seedOut[0];
    let maximum = -Infinity;
    for (let i = 0; i < seedOut.length; i++) {
      const index = seedOut[i];
      const s =
        (px[index] - sax) * snx2 +
        (py[index] - say) * sny2 +
        (pz[index] - saz) * snz2;
      if (s > maximum) {
        maximum = s;
        tip = index;
      }
    }

    horizon.clear();
    const tx = px[tip],
      ty = py[tip],
      tz = pz[tip];
    const remaining: WorkingFace[] = [];
    const removed: WorkingFace[] = [];
    for (let i = 0; i < faces.length; i++) {
      const f = faces[i];
      const fa = f.a;
      const s =
        (tx - px[fa]) * f.nx + (ty - py[fa]) * f.ny + (tz - pz[fa]) * f.nz;
      if (outside(f, tip, s)) {
        const fb = f.b;
        const fc = f.c;
        // Interior edges occur twice with opposite winding. The unpaired edges
        // bound the hole left by removing the visible faces.
        if (!horizon.delete(fb * stride + fa))
          horizon.set(fa * stride + fb, fa);
        if (!horizon.delete(fc * stride + fb))
          horizon.set(fb * stride + fc, fb);
        if (!horizon.delete(fa * stride + fc))
          horizon.set(fc * stride + fa, fc);
        removed.push(f);
      } else {
        remaining.push(f);
      }
    }

    const added: WorkingFace[] = [];
    for (const [key, ea] of horizon) {
      const eb = key - ea * stride;
      added.push(createFace(ea, eb, tip));
    }
    for (let i = 0; i < removed.length; i++) {
      const out = removed[i].outside;
      for (let j = 0; j < out.length; j++) {
        const index = out[j];
        if (index !== tip) assign(index, added);
      }
    }
    for (let i = 0; i < added.length; i++) remaining.push(added[i]);
    faces = remaining;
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
  readonly #anchors: Float64Array;

  constructor(source: readonly Point3D[]) {
    const count = source.length;
    if (count < 4) degenerate();
    // When a complete facet ties for an extreme, choose a vertex of that
    // facet. A face-interior point chosen as a seed would add redundant seams.
    const points = [...source].sort(
      (a, b) => a.x - b.x || a.y - b.y || a.z - b.z,
    );
    let minXIdx = 0,
      minYIdx = 0,
      minZIdx = 0;
    let maxXIdx = 0,
      maxYIdx = 0,
      maxZIdx = 0;
    let minX = points[0].x,
      minY = points[0].y,
      minZ = points[0].z;
    let maxX = minX,
      maxY = minY,
      maxZ = minZ;
    let scale = 0;
    for (let i = 0; i < count; i++) {
      const p = points[i];
      const x = p.x,
        y = p.y,
        z = p.z;
      if (x - x !== 0 || y - y !== 0 || z - z !== 0) degenerate();
      const ax = Math.abs(x);
      const ay = Math.abs(y);
      const az = Math.abs(z);
      if (ax > scale) scale = ax;
      if (ay > scale) scale = ay;
      if (az > scale) scale = az;
      if (x < minX) {
        minX = x;
        minXIdx = i;
      }
      if (x > maxX) {
        maxX = x;
        maxXIdx = i;
      }
      if (y < minY) {
        minY = y;
        minYIdx = i;
      }
      if (y > maxY) {
        maxY = y;
        maxYIdx = i;
      }
      if (z < minZ) {
        minZ = z;
        minZIdx = i;
      }
      if (z > maxZ) {
        maxZ = z;
        maxZIdx = i;
      }
    }
    if (scale === 0) degenerate();
    // A power of two preserves the significand when rescaling translated clouds.
    scale = 2 ** Math.min(1023, Math.floor(Math.log2(scale)));
    this.#scale = scale;
    const lx = minX / scale;
    const ly = minY / scale;
    const lz = minZ / scale;
    this.#lower = new Vector3(lx, ly, lz);
    const rx = maxX / scale - lx;
    const ry = maxY / scale - ly;
    const rz = maxZ / scale - lz;
    const extent = Math.max(rx, ry, rz);
    this.#extent = extent;
    if (extent === 0) degenerate();
    const minSeed = rx === extent ? minXIdx : ry === extent ? minYIdx : minZIdx;
    const maxSeed = rx === extent ? maxXIdx : ry === extent ? maxYIdx : maxZIdx;

    const px = new Float64Array(count);
    const py = new Float64Array(count);
    const pz = new Float64Array(count);
    for (let i = 0; i < count; i++) {
      const p = points[i];
      px[i] = (p.x / scale - lx) / extent;
      py[i] = (p.y / scale - ly) / extent;
      pz[i] = (p.z / scale - lz) / extent;
    }

    const faces = build(px, py, pz, minSeed, maxSeed, points);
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
    const anchors = new Float64Array(faces.length * 3);
    const frozenFaces = new Array<ConvexHullFace>(faces.length);
    for (let i = 0; i < faces.length; i++) {
      const f = faces[i];
      const o = i * 3;
      anchors[o] = px[f.a];
      anchors[o + 1] = py[f.a];
      anchors[o + 2] = pz[f.a];
      frozenFaces[i] = Object.freeze({
        a: vertex(f.a),
        b: vertex(f.b),
        c: vertex(f.c),
        normal: Object.freeze({ x: f.nx, y: f.ny, z: f.nz }),
      });
    }
    this.#anchors = anchors;
    this.faces = Object.freeze(frozenFaces);
  }

  /** Tests whether a point lies inside or on the hull boundary. */
  containsPoint(point: Point3D): boolean {
    const x = (point.x / this.#scale - this.#lower.x) / this.#extent;
    const y = (point.y / this.#scale - this.#lower.y) / this.#extent;
    const z = (point.z / this.#scale - this.#lower.z) / this.#extent;
    const anchors = this.#anchors;
    const faces = this.faces;
    for (let i = 0, o = 0; i < faces.length; i++, o += 3) {
      const n = faces[i].normal;
      if (
        !(
          (x - anchors[o]) * n.x +
            (y - anchors[o + 1]) * n.y +
            (z - anchors[o + 2]) * n.z <=
          tolerance
        )
      )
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
  const faces = hull.faces;
  const positions = new Float32Array(faces.length * 9);
  const normals = new Float32Array(positions.length);
  let i = 0;
  for (let fIdx = 0; fIdx < faces.length; fIdx++) {
    const f = faces[fIdx];
    const n = f.normal;
    const nx = n.x,
      ny = n.y,
      nz = n.z;
    const a = f.a,
      b = f.b,
      c = f.c;
    positions[i] = a.x;
    normals[i++] = nx;
    positions[i] = a.y;
    normals[i++] = ny;
    positions[i] = a.z;
    normals[i++] = nz;
    positions[i] = b.x;
    normals[i++] = nx;
    positions[i] = b.y;
    normals[i++] = ny;
    positions[i] = b.z;
    normals[i++] = nz;
    positions[i] = c.x;
    normals[i++] = nx;
    positions[i] = c.y;
    normals[i++] = ny;
    positions[i] = c.z;
    normals[i++] = nz;
  }
  return new BufferGeometry({ positions, normals });
}
