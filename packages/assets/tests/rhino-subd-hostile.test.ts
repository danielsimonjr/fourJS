import { FourError } from "@fourjs/core";
import { expect, it } from "vitest";
import { rhinoCrc32, RhinoArchiveReader } from "../src/rhino-archive.js";
import { decodeRhinoSubD } from "../src/rhino-subd.js";
import { SubDSectorWalk } from "../src/rhino-subd-level.js";
import { bytes, chunk, f64, u32 } from "./rhino-writer.js";

/** SubD class data written by hand, with every link stored in both directions. */
interface Cage {
  /** Vertex tags: 1 smooth, 2 crease, 3 corner, 4 dart. */
  tags: number[];
  point?: (vertex: number) => [number, number, number];
  /** Start vertex, end vertex, tag and the coefficient stored at both ends. */
  edges: [from: number, to: number, tag: number, coefficient: number][];
  /** Twice the edge index, plus one when the face uses the edge backwards. */
  faces: number[][];
}
const u16 = (value: number) => [value & 255, value >> 8];
const reference = (id: number, flags = 0) => bytes(u32(id), [flags]);
const list = (ids: [id: number, flags: number][]) =>
  bytes(u16(ids.length), ...ids.map(([id, flags]) => reference(id, flags)));
/** A versioned anonymous chunk of a version 8 archive, whose CRC leaves out `nested`. */
function anonymous(minor: number, own: Uint8Array, nested?: Uint8Array) {
  const head = bytes(u32(1, minor), own);
  return chunk(
    0x40008000,
    nested ? bytes(head, nested) : head,
    true,
    rhinoCrc32(head),
  );
}
function classData({ tags, edges, faces, point }: Cage): Uint8Array {
  const firstEdge = 1 + tags.length,
    firstFace = firstEdge + edges.length,
    end = firstFace + faces.length;
  const vertexEdges = tags.map((): [number, number][] => []),
    vertexFaces = tags.map((): [number, number][] => []),
    edgeFaces = edges.map((): [number, number][] => []);
  edges.forEach(([from, to], edge) => {
    vertexEdges[from].push([firstEdge + edge, 0]);
    vertexEdges[to].push([firstEdge + edge, 1]);
  });
  faces.forEach((items, face) =>
    items.forEach((item) => {
      edgeFaces[item >> 1].push([firstFace + face, item & 1]);
      vertexFaces[edges[item >> 1][item & 1]].push([firstFace + face, 0]);
    }),
  );
  const base = (id: number) => bytes(u32(id, id), u16(0), [255]);
  const parts: Uint8Array[] = [
    bytes(u16(0), new Uint8Array(51), u32(1, firstEdge, firstFace, end)),
  ];
  tags.forEach((tag, vertex) =>
    parts.push(
      base(1 + vertex),
      bytes(
        [tag],
        point
          ? f64(...point(vertex))
          : f64(vertex % 97, (vertex * 7) % 89, (vertex * 13) % 83),
        u16(vertexEdges[vertex].length),
        u16(vertexFaces[vertex].length),
        [0],
      ),
      list(vertexEdges[vertex]),
      list(vertexFaces[vertex]),
      Uint8Array.of(255),
    ),
  );
  edges.forEach(([from, to, tag, coefficient], edge) =>
    parts.push(
      base(firstEdge + edge),
      bytes(
        [tag],
        u16(edgeFaces[edge].length),
        f64(coefficient, coefficient, 0),
        u16(2),
        reference(1 + from),
        reference(1 + to),
      ),
      list(edgeFaces[edge]),
      Uint8Array.of(255),
    ),
  );
  faces.forEach((items, face) =>
    parts.push(
      base(firstFace + face),
      bytes(new Uint8Array(8), u16(items.length)),
      list(items.map((item) => [firstEdge + (item >> 1), item & 1])),
      Uint8Array.of(255),
    ),
  );
  parts.push(Uint8Array.of(0));
  const body = new Uint8Array(
    parts.reduce((sum, part) => sum + part.length, 0),
  );
  let at = 0;
  for (const part of parts) {
    body.set(part, at);
    at += part.length;
  }
  const level = anonymous(1, body);
  return bytes([1], anonymous(0, bytes(u32(1), new Uint8Array(60)), level));
}
function decode(cage: Cage, level: number, budget = 64 * 2 ** 20) {
  const data = classData(cage);
  const reader = new RhinoArchiveReader(data, { archiveVersion: 80 });
  let used = 0;
  return decodeRhinoSubD(
    reader,
    level,
    (count) => {
      used += count;
      if (used > budget) throw new Error("over budget");
    },
    () => budget - used,
  );
}

/**
 * A fan of triangles around a tagged vertex, whose spokes have no stored
 * coefficient. With `doubled`, the first spoke leads into a face that uses one
 * edge twice, where a walk around the vertex turns back on itself.
 */
function fan(
  triangles: number,
  shape: { doubled: boolean; farFirst: boolean; flipped: boolean },
): Cage {
  // Vertex 0 is the center and vertex 1 the far end of the doubled edge.
  const tags = [2, 1, ...Array.from({ length: triangles + 1 }, () => 1)];
  const rim = (i: number) => 2 + i;
  const edges: Cage["edges"] = [];
  // Numbered from the far end, each spoke is asked about before the ones
  // between it and the doubled edge.
  const spoke = (i: number) => (shape.farFirst ? triangles - i : i),
    arc = (i: number) => triangles + 1 + i;
  for (let k = 0; k <= triangles; k++)
    edges.push([0, rim(shape.farFirst ? triangles - k : k), 1, -1]);
  for (let i = 0; i < triangles; i++) edges.push([rim(i), rim(i + 1), 1, 0]);
  const faces = Array.from({ length: triangles }, (_, i) => [
    2 * spoke(i),
    2 * arc(i),
    2 * spoke(i + 1) + 1,
  ]);
  if (shape.doubled) {
    const doubled = edges.push([0, 1, 1, -1]) - 1,
      parallel = edges.push([0, rim(0), 1, -1]) - 1;
    faces.push(
      shape.flipped
        ? [2 * parallel + 1, 2 * doubled, 2 * doubled + 1, 2 * spoke(0)]
        : [2 * spoke(0) + 1, 2 * doubled, 2 * doubled + 1, 2 * parallel],
    );
  }
  return { tags, edges, faces };
}

/** Each case is refused or read in well under this; the old code needed far longer. */
const SOON = 180_000;

it(
  "refines a clean fan of many faces around one vertex",
  () => {
    const triangles = 12000;
    for (const farFirst of [false, true]) {
      const mesh = decode(
        fan(triangles, { doubled: false, farFirst, flipped: false }),
        1,
      );
      // Each triangle becomes three quads, of two triangles each.
      expect(mesh!.indices.length).toBe(3 * 6 * triangles);
    }
  },
  SOON,
);

it.each([
  { farFirst: true, flipped: false },
  { farFirst: false, flipped: true },
  { farFirst: true, flipped: true },
])(
  "refuses a fan whose walks turn back at a doubled edge without walking it from every spoke (%o)",
  (shape) => {
    // Count calls without retaining each walk, its arguments and its result.
    const prototype = SubDSectorWalk.prototype;
    // eslint-disable-next-line @typescript-eslint/unbound-method -- invoked with the original receiver below
    const step = prototype.step;
    let calls = 0;
    prototype.step = function (side) {
      calls++;
      return step.call(this, side);
    };
    const triangles = 12000;
    try {
      expect(() =>
        decode(fan(triangles, { doubled: true, ...shape }), 1),
      ).toThrow(FourError);
      // The old code took about 1.5 steps per pair of spokes.
      expect(calls).toBeLessThan(400 * triangles);
    } finally {
      prototype.step = step;
    }
  },
  SOON,
);

it("still reads a small cage with a doubled edge", () => {
  const mesh = decode(
    fan(8, { doubled: true, farFirst: true, flipped: true }),
    2,
  );
  expect(mesh!.indices.length).toBeGreaterThan(0);
});

// A closed pyramid with a single large base and two creases meeting at
// the apex. Quantized rim points lie on the same binary grid.
function pyramid(n: number): Cage {
  const tags = new Array<number>(n + 1).fill(1);
  tags[n] = 2;
  tags[0] = tags[n / 2] = 4;
  const edges: Cage["edges"] = [];
  const faces: number[][] = [Array.from({ length: n }, (_, i) => 2 * i)];
  for (let i = 0; i < n; i++) edges.push([i, (i + 1) % n, 1, -1]);
  for (let i = 0; i < n; i++) {
    edges.push([i, n, tags[i] === 4 ? 2 : 1, -1]);
    faces.push([2 * i + 1, 2 * (n + i), 2 * (n + ((i + 1) % n)) + 1]);
  }
  return {
    tags,
    edges,
    faces,
    point(i) {
      const angle = (2 * Math.PI * i) / n;
      return i === n
        ? [0, 0, 1e7]
        : [
            Math.round(1e7 * Math.cos(angle)),
            Math.round(1e7 * Math.sin(angle)),
            0,
          ];
    },
  };
}

it(
  "accepts a closed 1024-sided pyramid at the default SubD level and byte limit",
  () => {
    const mesh = decode(pyramid(1024), 3);
    // Four corners per rim edge, then two additional rounds of quad splitting.
    expect(mesh?.indices.length).toBe(1024 * 4 * 16 * 6);
    expect(mesh?.positions.every(Number.isFinite)).toBe(true);
    expect(mesh?.normals.every(Number.isFinite)).toBe(true);
  },
  SOON,
);
