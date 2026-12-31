import { gosperGeometry, hilbertGeometry } from "@fourjs/geometry";
import { Vector3 } from "../../math.js";

/** Generate 2D Hilbert curve points in the XZ plane backed by native {@link hilbertGeometry}. */
export function hilbert2D(
  center: Vector3 = new Vector3(0, 0, 0),
  size = 10,
  iterations = 1,
  v0 = 0,
  v1 = 1,
  v2 = 2,
  v3 = 3,
): Vector3[] {
  const geom = hilbertGeometry(2, {
    order: iterations,
    size,
    center: { x: center.x, y: center.y, z: center.z },
    cornerOrder: [v0, v1, v2, v3],
  });
  try {
    const out: Vector3[] = [];
    const p = geom.positions;
    for (let i = 0; i < p.length; i += 3) {
      out.push(new Vector3(p[i], p[i + 1], p[i + 2]));
    }
    return out;
  } finally {
    geom.dispose();
  }
}

/** Generate 3D Hilbert curve points backed by native {@link hilbertGeometry}. */
export function hilbert3D(
  center: Vector3 = new Vector3(0, 0, 0),
  size = 10,
  iterations = 1,
  v0 = 0,
  v1 = 1,
  v2 = 2,
  v3 = 3,
  v4 = 4,
  v5 = 5,
  v6 = 6,
  v7 = 7,
): Vector3[] {
  const geom = hilbertGeometry(3, {
    order: iterations,
    size,
    center: { x: center.x, y: center.y, z: center.z },
    cornerOrder: [v0, v1, v2, v3, v4, v5, v6, v7],
  });
  try {
    const out: Vector3[] = [];
    const p = geom.positions;
    for (let i = 0; i < p.length; i += 3) {
      out.push(new Vector3(p[i], p[i + 1], p[i + 2]));
    }
    return out;
  } finally {
    geom.dispose();
  }
}

/** Generate XY-plane Gosper fractal island points backed by native {@link gosperGeometry}. */
export function gosper(size = 1, order = 4): Vector3[] {
  const geom = gosperGeometry(size, order);
  try {
    const out: Vector3[] = [];
    const p = geom.positions;
    for (let i = 0; i < p.length; i += 3) {
      out.push(new Vector3(p[i], p[i + 1], p[i + 2]));
    }
    return out;
  } finally {
    geom.dispose();
  }
}
