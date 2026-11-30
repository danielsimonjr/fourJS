import { BufferGeometry } from "./buffer-geometry.js";
import { createIndices } from "./primitive-support.js";
import type { Point3D } from "./primitives-3d.js";

const planar = [
  [0, 3, 2, 1],
  [0, 1, 2, 3],
  [0, 1, 2, 3],
  [2, 1, 0, 3],
];
const spatial = [
  [0, 3, 4, 7, 6, 5, 2, 1],
  [0, 7, 6, 1, 2, 5, 4, 3],
  [0, 7, 6, 1, 2, 5, 4, 3],
  [2, 3, 0, 1, 6, 7, 4, 5],
  [2, 3, 0, 1, 6, 7, 4, 5],
  [4, 3, 2, 5, 6, 1, 0, 7],
  [4, 3, 2, 5, 6, 1, 0, 7],
  [6, 5, 2, 1, 0, 3, 4, 7],
];

function storage(count: number, limit: number) {
  if (
    !Number.isSafeInteger(count) ||
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    count > limit
  )
    throw new RangeError("Curve exceeds its vertex limit.");
  return new Float32Array(3 * count);
}
function line(positions: Float32Array) {
  const n = positions.length / 3;
  const indices = createIndices(2 * (n - 1), n);
  for (let i = 0; i < n - 1; i++) {
    indices[2 * i] = i;
    indices[2 * i + 1] = i + 1;
  }
  return new BufferGeometry({ positions, indices, mode: "lines" });
}

/** Constructs a Hilbert polyline in the XZ plane or in three dimensions. Order one visits the corners once. */
export function hilbertGeometry(
  dimensions: 2 | 3,
  options: {
    order?: number;
    size?: number;
    center?: Point3D;
    cornerOrder?: readonly number[];
    maxVertices?: number;
  } = {},
): BufferGeometry {
  const {
    order = 2,
    size = 10,
    center = { x: 0, y: 0, z: 0 },
    maxVertices = 1_000_000,
  } = options;
  if (
    (dimensions !== 2 && dimensions !== 3) ||
    !Number.isSafeInteger(order) ||
    order < 1 ||
    ![size, center.x, center.y, center.z].every(Number.isFinite)
  )
    throw new RangeError("Invalid Hilbert curve dimensions, order or extent.");
  const rotations = dimensions === 2 ? planar : spatial,
    n = rotations.length;
  const initial = options.cornerOrder ?? Array.from({ length: n }, (_, i) => i);
  if (
    initial.length !== n ||
    new Set(initial).size !== n ||
    initial.some((i) => !Number.isInteger(i) || i < 0 || i >= n)
  )
    throw new RangeError("Expected a permutation of the Hilbert corners.");
  const positions = storage(n ** order, maxVertices);
  let offset = 0;
  function visit(
    x: number,
    y: number,
    z: number,
    step: number,
    depth: number,
    orientation: readonly number[],
  ) {
    for (let j = 0; j < n; j++) {
      const corner = orientation[j],
        nx = x + (corner < n / 2 ? -step : step);
      const ny =
        dimensions === 2
          ? y
          : y + ([0, 1, 6, 7].includes(corner) ? step : -step);
      const nz =
        z +
        ((dimensions === 2 ? [1, 2] : [1, 2, 5, 6]).includes(corner)
          ? step
          : -step);
      if (depth === 1) {
        positions[offset++] = nx;
        positions[offset++] = ny;
        positions[offset++] = nz;
      } else
        visit(
          nx,
          ny,
          nz,
          step / 2,
          depth - 1,
          rotations[j].map((slot) => orientation[slot]),
        );
    }
  }
  visit(center.x, center.y, center.z, size / 2, order, initial);
  return line(positions);
}

/** Constructs the XY-plane Gosper island polyline. Each successive order replaces a path segment with seven steps. */
export function gosperGeometry(
  step = 1,
  order = 4,
  maxVertices = 1_000_000,
): BufferGeometry {
  if (!Number.isFinite(step) || !Number.isSafeInteger(order) || order < 1)
    throw new RangeError("Invalid Gosper step or order.");
  const positions = storage(7 ** order, maxVertices);
  const rules = { A: "A+BF++BF-FA--FAFA-BF+", B: "-FA+BFBF++BF+FA--FA-B" };
  let x = 0,
    y = 0,
    heading = 0,
    offset = 3;
  function walk(symbol: "A" | "B", depth: number) {
    for (const token of rules[symbol]) {
      if (token === "+" || token === "-") heading += token === "+" ? 1 : -1;
      else if (token === "F") {
        const angle = (heading * Math.PI) / 3;
        x += step * Math.cos(angle);
        y -= step * Math.sin(angle);
        positions[offset] = x;
        positions[offset + 1] = y;
        offset += 3;
      } else if (depth > 1) walk(token as "A" | "B", depth - 1);
    }
  }
  walk("A", order);
  return line(positions);
}
