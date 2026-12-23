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
