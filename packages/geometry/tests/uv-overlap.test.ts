import { expect, it } from "vitest";
import { BufferGeometry, unwrapUVs } from "../src/index.js";
import { hasOverlap } from "../src/uv-charts.js";

function grid(columns: number, rows: number, width: number, diagonal: boolean) {
  const uv: number[][] = [],
    triangles: number[][] = [];
  for (let y = 0; y <= rows; y++)
    for (let x = 0; x <= columns; x++) {
      const u = x * width;
      uv.push(diagonal ? [u - y, u + y] : [u, y]);
      if (x && y) {
        const i = uv.length - 1;
        triangles.push(
          [i - columns - 2, i - columns - 1, i],
          [i - columns - 2, i, i - 1],
        );
      }
    }
  return { uv, triangles };
}

it.each([
  [16, 16, 1, false, 16051, 2821],
  [1, 512, 4096, false, 2555, 2045],
  [1, 128, 4096, true, 635, 635],
] as const)(
  "bounds interval visits and SAT pairs on %i by %i charts",
  (columns, rows, width, diagonal, visits, candidates) => {
    const { uv, triangles } = grid(columns, rows, width, diagonal);
    const original = structuredClone({ uv, triangles });
    const counts = { visits: 0, candidates: 0 };
    expect(hasOverlap(uv, triangles, counts)).toBe(false);
    expect(counts).toEqual({ visits, candidates });
    expect({ uv, triangles }).toEqual(original);
    // A repeat at the end still finds an earlier interior hit.
    expect(hasOverlap(uv, [...triangles, triangles[0]])).toBe(true);
  },
);

it("keeps diagonal sliver work linear on fixtures up to the lightmap chart limit", () => {
  for (const rows of [512, 1024, 2048, 4096]) {
    const { uv, triangles } = grid(1, rows, 4096, true);
    const counts = { visits: 0, candidates: 0 };
    expect(hasOverlap(uv, triangles, counts)).toBe(false);
    expect(counts.visits).toBe(rows * 5 - 5);
    expect(counts.candidates).toBe(counts.visits);
  }
});

// Independent exhaustive check without spatial filtering. Use the same
// strict interior tolerance as the chart solver on every edge normal.
function exhaustive(uv: number[][], triangles: number[][]) {
  const range = (k: number) => {
    const xs = uv.map((p) => p[k]);
    return Math.max(...xs) - Math.min(...xs);
  };
  const epsilon = 1e-10 * Math.max(range(0), range(1));
  return triangles.some((a, i) =>
    triangles.slice(i + 1).some((b) =>
      [a, b].every((tri) =>
        tri.every((id, j) => {
          const p = uv[id],
            q = uv[tri[(j + 1) % 3]];
          const nx = p[1] - q[1],
            ny = q[0] - p[0];
          const project = (v: number) => uv[v][0] * nx + uv[v][1] * ny;
          const u = a.map(project),
            v = b.map(project);
          return (
            Math.min(Math.max(...u), Math.max(...v)) -
              Math.max(Math.min(...u), Math.min(...v)) >
            epsilon * Math.hypot(nx, ny)
          );
        }),
      ),
    ),
  );
}

it("agrees with all pairs on rotated, translated, touching and intersecting narrow triangles", () => {
  for (const [dx, dy] of [
    [1, 0],
    [0, 1],
    [3, 4],
    [-9, 5],
    [-1, -1],
  ]) {
    for (const scale of [1e-7, 1, 1e5]) {
      const { uv, triangles } = grid(1, 8, 512, false);
      const points = uv.map(([x, y]) => [
        scale * (dx * x - dy * y + 1000),
        scale * (dy * x + dx * y - 5000),
      ]);
      triangles.reverse();
      expect(hasOverlap(points, triangles)).toBe(exhaustive(points, triangles));
      // Translate one triangle into an adjacent row without duplicating vertices.
      const offset = points.length;
      for (const i of triangles[0]) {
        const [x, y] = points[i];
        points.push([x + 0.5 * scale * dy, y - 0.5 * scale * dx]);
      }
      triangles[0] = [offset, offset + 1, offset + 2];
      expect(exhaustive(points, triangles)).toBe(true);
      expect(hasOverlap(points, triangles)).toBe(true);
    }
  }
});

it("uses chart-wide tolerance and allows shared endpoints and edges", () => {
  const uv = [
    [0, 0],
    [1, 0],
    [0, 1],
    [1, 1],
    [2, 0],
    [2, 1],
  ];
  const triangles = [
    [0, 1, 2],
    [1, 3, 2],
    [1, 4, 5],
  ];
  expect(hasOverlap(uv, [triangles[0]])).toBe(false);
  expect(hasOverlap(uv, triangles)).toBe(false);
  uv.push([1 - 1e-11, 0]);
  triangles[1][0] = 6;
  expect(hasOverlap(uv, triangles)).toBe(false);
  uv[6][0] = 1 - 1e-6;
  expect(hasOverlap(uv, triangles)).toBe(true);
});

it("preserves the original packed bounds and face and vertex order of a diagonal strip", () => {
  const { uv, triangles } = grid(1, 4, 1024, true);
  const source = new BufferGeometry({
    positions: Float32Array.from(uv.flatMap((p) => [...p, 0])),
    indices: Uint16Array.from(triangles.flat()),
    uvs: Float32Array.from(uv.flat()),
  });
  const atlas = unwrapUVs(source, {
    resolution: 1024,
    padding: 1,
    useInputUVs: true,
  })!;
  const { geometry, sourceVertices, faceCharts } = atlas.meshes[0];
  try {
    // Recorded before replacing the grid at 20fb7c6.
    expect(atlas.charts).toEqual([{ x: 0, y: 0, width: 1024, height: 7 }]);
    expect(faceCharts).toEqual(new Int32Array(8));
    expect(Array.from(sourceVertices)).toEqual([0, 1, 3, 2, 5, 4, 7, 6, 9, 8]);
    expect(Array.from(geometry.indices!)).toEqual([
      0, 1, 2, 0, 2, 3, 3, 2, 4, 3, 4, 5, 5, 4, 6, 5, 6, 7, 7, 6, 8, 7, 8, 9,
    ]);
    const packed = Array.from(sourceVertices).flatMap((i) => [
      (1.5 + (i % 2) * 1021) / 1024,
      (1.5 + (Math.floor(i / 2) * 1021) / 1024) / 1024,
    ]);
    expect(geometry.uvs1).toEqual(Float32Array.from(packed));
  } finally {
    source.dispose();
    geometry.dispose();
  }
});
