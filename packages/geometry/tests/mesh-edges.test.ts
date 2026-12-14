import { WireframeGeometry2 } from "three/addons/lines/WireframeGeometry2.js";
import {
  BufferGeometry as ThreeGeometry,
  BufferAttribute as ThreeAttribute,
  EdgesGeometry as ThreeEdges,
  WireframeGeometry as ThreeWireframe,
} from "three";
import { expect, it } from "vitest";
import {
  BufferGeometry,
  boxGeometry,
  edgesGeometry,
  wireframeGeometry,
} from "../src/index.js";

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
    const upstream = new ThreeGeometry();
    upstream.setAttribute("position", new ThreeAttribute(positions, 3));
    if (indexed) upstream.setIndex(new ThreeAttribute(indices, 1));
    for (const geometry of [native, upstream]) {
      geometry.addGroup(6, 3, 1);
      geometry.addGroup(0, 3, 0);
      geometry.addGroup(6, 3, 2);
      geometry.setDrawRange(3, 3);
    }
    const result = wireframeGeometry(native);
    expect(result.positions).toEqual(
      new ThreeWireframe(upstream).getAttribute("position").array,
    );
    expect(result.vertexCount).toBe(indexed ? 12 : 18);
    const lines = new WireframeGeometry2(upstream);
    for (const [index, key] of ["instanceStart", "instanceEnd"].entries()) {
      const endpoint = lines.getAttribute(key);
      expect(endpoint.count).toBe(result.vertexCount / 2);
      for (let i = 0; i < endpoint.count; i++) {
        const offset = 6 * i + 3 * index;
        expect([endpoint.getX(i), endpoint.getY(i), endpoint.getZ(i)]).toEqual(
          Array.from(result.positions.slice(offset, offset + 3)),
        );
      }
    }
    lines.dispose();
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
    const upstream = new ThreeGeometry();
    upstream.setAttribute("position", new ThreeAttribute(positions, 3));
    upstream.setIndex(new ThreeAttribute(indices, 1));
    for (const degrees of [1, 75, 135]) {
      expect(
        edgesGeometry(geometry, (degrees * Math.PI) / 180).positions,
      ).toEqual(
        new ThreeEdges(upstream, degrees).getAttribute("position").array,
      );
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
    const geometry = new BufferGeometry({ positions, indices }),
      ref = new ThreeGeometry();
    ref.setAttribute("position", new ThreeAttribute(positions, 3));
    if (indices) ref.setIndex(new ThreeAttribute(indices, 1));
    try {
      for (const degrees of [0, 45, 90, 135, 180]) {
        const native = edgesGeometry(geometry, (degrees * Math.PI) / 180),
          oracle = new ThreeEdges(ref, degrees);
        try {
          expect(native.positions).toEqual(
            oracle.getAttribute("position").array,
          );
        } finally {
          native.dispose();
          oracle.dispose();
        }
      }
      const wire = wireframeGeometry(geometry),
        upstream = new ThreeWireframe(ref);
      try {
        expect(wire.positions).toEqual(upstream.getAttribute("position").array);
      } finally {
        wire.dispose();
        upstream.dispose();
      }
    } finally {
      geometry.dispose();
      ref.dispose();
    }
  },
);
