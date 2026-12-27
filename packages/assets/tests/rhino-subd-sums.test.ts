import { expect, it } from "vitest";
import { refineSubD } from "../src/rhino-subd-refine.js";
import type { SubDLevel } from "../src/rhino-subd-level.js";

// Two oppositely wound rings exercise both accumulation orders for every edge.
function rings(n: number): SubDLevel {
  const ids = Array.from({ length: n }, (_, i) => i);
  const start = Uint32Array.from({ length: n + 1 }, (_, i) => 2 * i);
  const faces = { start, items: Uint32Array.from(ids.flatMap(() => [0, 1])) };
  return {
    points: Float64Array.from(
      ids.flatMap((i) => [(i - n / 2) / 8, ((i * i) % 131) / 16, -(i % 17)]),
    ),
    vertexTags: new Uint8Array(n).fill(1),
    vertexEdges: {
      start,
      items: Uint32Array.from(ids.flatMap((i) => [(i + n - 1) % n, i])),
    },
    vertexFaces: faces,
    edgeVertices: Uint32Array.from(ids.flatMap((i) => [i, (i + 1) % n])),
    edgeTags: new Uint8Array(n).fill(1),
    coefficients: new Float64Array(2 * n),
    sharpness: new Float32Array(2 * n),
    edgeFaces: { start, items: Uint32Array.from(ids.flatMap(() => [0, 3])) },
    faceEdges: {
      start: Uint32Array.of(0, n, 2 * n),
      items: Uint32Array.from([
        ...ids.map((i) => 2 * i),
        ...ids.reverse().map((i) => 2 * i + 1),
      ]),
    },
  };
}

// Independent ordered reference. The large-face rule above 1024 was already
// total minus endpoints, including its rounding, before the optimization.
function reference(level: SubDLevel) {
  const n = level.edgeTags.length;
  const result = new Float64Array(3 * n);
  for (let edge = 0; edge < n; edge++) {
    const a = level.edgeVertices[2 * edge],
      b = level.edgeVertices[2 * edge + 1];
    for (let axis = 0; axis < 3; axis++) {
      const p = level.points[3 * a + axis],
        q = level.points[3 * b + axis];
      const opposite = (face: number) => {
        let total = 0;
        for (let j = face * n; j < (face + 1) * n; j++) {
          const v = level.edgeVertices[level.faceEdges.items[j]];
          if (n <= 1024 && (v === a || v === b)) continue;
          total += level.points[3 * v + axis];
        }
        return n <= 1024 ? total : total - p - q;
      };
      const weight = 1 / (4 * n);
      result[3 * edge + axis] =
        0.375 * (p + q) +
        (weight + weight - 0.125) * (p + q) +
        opposite(0) / (4 * n) +
        opposite(1) / (4 * n);
    }
  }
  return result;
}

function check(level: SubDLevel) {
  const expected = reference(level);
  const actual = refineSubD(level).points.slice(6, 6 + expected.length);
  expect(new Uint8Array(actual.buffer)).toEqual(
    new Uint8Array(expected.buffer),
  );
}

it.each([5, 31, 32, 33, 127, 255, 256, 257, 1023, 1024, 1025])(
  "matches ordered edge coordinates bit for bit at %i sides",
  (n) => {
    const level = rings(n);
    check(level);
    for (let i = 0; i < n; i++) level.points[3 * i] = Math.sin(i) * 1e8;
    check(level);
  },
);

it("preserves repeated corners, extreme exponents and cancellation", () => {
  const level = rings(64);
  level.edgeVertices[3] = level.edgeVertices[4] = 0;
  check(level);
  for (const v of [2 ** 1013, Number.MIN_VALUE, 2 ** 54]) {
    const extreme = rings(64);
    extreme.points[0] = v;
    extreme.points[6] = -v;
    check(extreme);
  }
});

function coordinateReads(level: SubDLevel): number {
  let reads = 0;
  const points = new Proxy(level.points, {
    get(target, key) {
      reads++;
      return Reflect.get(target, key);
    },
  });
  refineSubD({ ...level, points });
  return reads;
}

it.each(["binary grid", "inexact coordinates"])(
  "reads input coordinates linearly on two wide faces with %s",
  (kind) => {
    const level = rings(1024);
    if (kind === "inexact coordinates") {
      for (let i = 0; i < 1024; i++) level.points[3 * i] = Math.sin(i) * 1e8;
    }
    expect(coordinateReads(level)).toBeLessThan(100 * 1024);
  },
);

it("keeps face order across a repeated corner and a rotated closing edge", () => {
  const n = 1023;
  const level = rings(n);
  // Revisit vertex zero at corner 511 in both directed face loops.
  level.edgeVertices[2 * 511 - 1] = level.edgeVertices[2 * 511] = 0;
  for (let i = 0; i < n; i++) {
    level.points[3 * i] = Math.sin(i) * 1e8;
    level.points[3 * i + 1] = Math.cos(i) / 3;
    level.points[3 * i + 2] = (i % 13) / 7;
  }
  for (const first of [0, n]) {
    const face = level.faceEdges.items.subarray(first, first + n);
    const closing = face[0];
    face.copyWithin(0, 1);
    face[n - 1] = closing;
  }
  check(level);
});

it("resumes ordered sums after interleaved edges evict the first two faces", () => {
  // Two independent double-sided rings. Alternate their edge IDs so the
  // first ring loses its cached prefixes before its second edge is read.
  const n = 257;
  const level = rings(2 * n);
  const items: number[] = [];
  const expected = new Float64Array(6 * n);
  for (const side of [0, 1]) {
    const single = rings(n);
    const order = [];
    for (let i = 0; i < n; i++) {
      const id = 2 * i + side;
      order.push(id);
      const point = [Math.sin(i) + side, Math.cos(i), i / 7];
      single.points.set(point, 3 * i);
      level.points.set(point, 3 * id);
      level.edgeVertices.set([id, (id + 2) % (2 * n)], 2 * id);
      level.vertexEdges.items.set([(id + 2 * n - 2) % (2 * n), id], 2 * id);
      level.vertexFaces.items.set([2 * side, 2 * side + 1], 2 * id);
      level.edgeFaces.items.set([4 * side, 4 * side + 3], 2 * id);
    }
    const edges = reference(single);
    for (const [i, id] of order.entries()) {
      expected.set(edges.subarray(i * 3, i * 3 + 3), id * 3);
      items.push(2 * id);
    }
    for (const id of order.reverse()) items.push(2 * id + 1);
  }
  const faceEdges = {
    start: Uint32Array.of(0, n, 2 * n, 3 * n, 4 * n),
    items: Uint32Array.from(items),
  };
  const actual = refineSubD({ ...level, faceEdges }).points.slice(
    12,
    12 + expected.length,
  );
  expect(new Uint8Array(actual.buffer)).toEqual(
    new Uint8Array(expected.buffer),
  );
});

it("reuses exact sums when the axes have different scales", () => {
  // Below the prefix threshold, coordinate reads distinguish the total
  // shortcut from a fresh walk around each face for every edge.
  const n = 255;
  const level = rings(n);
  for (let i = 0; i < n; i++) {
    level.points[3 * i] += 2 ** 24;
    level.points[3 * i + 1] *= 2 ** -32;
    level.points[3 * i + 2] = 0;
  }
  check(level);
  expect(coordinateReads(level)).toBeLessThan(100 * n);
  // One inexact axis still requires ordered addition for the face.
  level.points[2] = 1;
  level.points[5] = 2 ** -55;
  level.points[8] = -1;
  check(level);
});
