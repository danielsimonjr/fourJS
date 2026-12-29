import { expect, it } from "vitest";
import {
  BufferGeometry,
  boxGeometry,
  edgesGeometry,
  wireframeGeometry,
} from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

it("welds duplicated cube corners and distinguishes creases from face diagonals", () => {
  const cube = boxGeometry();
  const wire = wireframeGeometry(cube);
  expect(wire.mode).toBe("lines");
  expect(wire.vertexCount).toBe(36);
  expect(edgesGeometry(cube).vertexCount).toBe(24);
  expect(edgesGeometry(cube, Math.PI).vertexCount).toBe(0);
  expect(() => edgesGeometry(cube, Infinity)).toThrow(RangeError);
  expect(() => edgesGeometry(wire)).toThrow(RangeError);
});

it("preserves the boundary of an unindexed patch and skips degenerate faces", () => {
  const patch = new BufferGeometry({
    positions: new Float32Array([
      0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0,
      0, 0,
    ]),
  });
  expect(wireframeGeometry(patch).vertexCount).toBe(10);
  expect(edgesGeometry(patch).vertexCount).toBe(8);
});

it.each([true, false])(
  "matches r187 wireframe order for sparse, overlapping and reordered groups (indexed=%s)",
  (indexed) => {
    const positions = new Float32Array([
      0, 0, 0, 1, 0, 0, 0, 1, 0, 2, 0, 0, 3, 0, 0, 2, 1, 0, 4, 0, 0, 5, 0, 0, 4,
      1, 0,
    ]);
    const indices = Uint16Array.from({ length: 9 }, (_, i) => i);
    const native = new BufferGeometry({
      positions,
      indices: indexed ? indices : undefined,
    });
    native.addGroup(6, 3, 1);
    native.addGroup(0, 3, 0);
    native.addGroup(6, 3, 2);
    native.setDrawRange(3, 3);
    const result = wireframeGeometry(native);
    const upstream = reference(`wireframe indexed=${indexed}`);
    expect(result.positions).toEqual(upstream.positions);
    expect(result.vertexCount).toBe(indexed ? 12 : 18);
    // Instance endpoints of r187 WireframeGeometry2.
    const { start, end } = upstream.segments;
    for (const [index, endpoints] of [start, end].entries()) {
      expect(result.vertexCount / 2).toBe(endpoints.length);
      for (let i = 0; i < endpoints.length; i++) {
        const offset = 6 * i + 3 * index;
        expect(Array.from(result.positions.slice(offset, offset + 3))).toEqual(
          endpoints[i],
        );
      }
    }
  },
);

it.each([
  [0, 1, 2, 0, 1, 2],
  [0, 1, 2, 1, 0, 3, 0, 1, 4],
  [0, 1, 2, 1, 5, 3, 0, 5, 4],
])(
  "matches r187 directed boundary and crease pairing for faces %j",
  (...faces) => {
    const positions = new Float32Array([
      0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, -1, 0, 0.00001, 0, 0,
    ]);
    const indices = new Uint16Array(faces);
    const geometry = new BufferGeometry({ positions, indices });
    for (const degrees of [1, 75, 135]) {
      expect(
        edgesGeometry(geometry, (degrees * Math.PI) / 180).positions,
      ).toEqual(reference(`faces ${faces.join(",")} at ${degrees}`));
    }
  },
);

it.each([true, false])(
  "matches r187 collinear boundaries and near-coincident seam keys (indexed=%s)",
  (indexed) => {
    const coords = [
      [0, 0, 0],
      [1, 0, 0],
      [2, 0, 0],
      [1.000049, 0, 0],
      [0.000049, 0, 0],
      [0.2, 1, 0],
      [2, 0, 0],
      [1.000051, 0, 0],
      [3, 1, 0],
    ];
    const positions = new Float32Array(coords.flat()),
      indices = indexed ? new Uint16Array(coords.map((_, i) => i)) : undefined;
    const geometry = new BufferGeometry({ positions, indices });
    try {
      for (const degrees of [0, 45, 90, 135, 180]) {
        const native = edgesGeometry(geometry, (degrees * Math.PI) / 180);
        try {
          expect(native.positions).toEqual(
            reference(`seams indexed=${indexed} at ${degrees}`),
          );
        } finally {
          native.dispose();
        }
      }
      const wire = wireframeGeometry(geometry);
      try {
        expect(wire.positions).toEqual(
          reference(`seams indexed=${indexed} wireframe`),
        );
      } finally {
        wire.dispose();
      }
    } finally {
      geometry.dispose();
    }
  },
);

it("welds translated seams with coordinates outside the signed 32-bit grid", () => {
  const base = 1e6;
  const positions = Float32Array.of(
    base,
    base,
    base,
    base + 1,
    base,
    base,
    base,
    base + 1,
    base,
    base,
    base + 1,
    base,
    base + 1,
    base,
    base,
    base + 1,
    base + 1,
    base,
  );
  const patch = new BufferGeometry({ positions });
  const edges = edgesGeometry(patch);
  expect(edges.vertexCount).toBe(8);
  expect(edges.positions.slice(0, 6)).toEqual(positions.slice(0, 6));
  edges.dispose();
  patch.dispose();
});

it("preserves every distinct edge across growing output buffers", () => {
  const count = 1400;
  const positions = new Float32Array(count * 9);
  for (let i = 0; i < count; i++)
    positions.set([2 * i, 0, 0, 2 * i + 1, 0, 0, 2 * i, 1, 0], i * 9);
  const mesh = new BufferGeometry({ positions });
  const wire = wireframeGeometry(mesh);
  const edges = edgesGeometry(mesh);
  expect(wire.vertexCount).toBe(count * 6);
  expect(edges.positions).toEqual(wire.positions);
  expect(wire.positions.slice(-6)).toEqual(
    Float32Array.of(2798, 1, 0, 2798, 0, 0),
  );
  wire.dispose();
  edges.dispose();
  mesh.dispose();
});

it("welds signed zeros in every component and respects the shared overlapping-group work limit", () => {
  const geometry = new BufferGeometry({
    positions: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0, -0, -0, -0),
    indices: Uint16Array.of(0, 1, 2, 3, 1, 2),
  });
  geometry.addGroup(8, 1);
  for (let i = 0; i < 8; i++) geometry.addGroup(0, 6);
  const wire = wireframeGeometry(geometry);
  expect(wire.vertexCount).toBe(6);
  wire.dispose();
  geometry.clearGroups();
  geometry.indices = new Uint16Array(3 * 8192);
  for (let i = 0; i < 3000; i++) geometry.addGroup(0, geometry.indices.length);
  expect(() => wireframeGeometry(geometry)).toThrow(/too many groups overlap/);
  geometry.dispose();
});
