import { expect, it } from "vitest";
import { parseThreeObject } from "../src/three-object.js";
import { parseObjectGeometry } from "../src/three-primitive.js";
import { resolveWorldTransform } from "@fourjs/scene";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

/** The r187 geometry examples behind the recordings, by type and constructor arguments */
const examples = [
  { type: "BoxGeometry", args: "4, 2, 3, 2, 3, 4" },
  { type: "PlaneGeometry", args: "3, 5, 4, 3" },
  { type: "CircleGeometry", args: "2, 9, 0.2, 3" },
  { type: "SphereGeometry", args: "2, 10, 6, 0.2, 4, 0.1, 1.9" },
  { type: "SphereGeometry", args: "" },
  { type: "RingGeometry", args: "0.2, 2, 7, 3, 0.2, 3" },
  { type: "CylinderGeometry", args: "0.3, 1, 2, 7, 2, false, 0.2, 4" },
  { type: "CylinderGeometry", args: "1, 0, 2, 7, 2, true" },
  { type: "ConeGeometry", args: "1, 2, 7, 2" },
  { type: "TorusGeometry", args: "2, 0.6, 5, 9, 3, 0.3, 4" },
  { type: "TorusKnotGeometry", args: "2, 0.3, 20, 7, 3, 2" },
  { type: "CapsuleGeometry", args: "1, 2, 3, 7, 2" },
  { type: "LatheGeometry", args: "[(0, -1), (0.6, 0), (0.4, 1)], 9, 0.4, 4" },
  { type: "TetrahedronGeometry", args: "" },
  { type: "OctahedronGeometry", args: "2, 1" },
  { type: "DodecahedronGeometry", args: "" },
  { type: "IcosahedronGeometry", args: "2, 1" },
  {
    type: "PolyhedronGeometry",
    args: "[1, 0, 0, 0, 1, 0, 0, 0, 1], [0, 1, 2], 1, 1",
  },
];
it.each(examples)(
  "imports $type from a transformed ObjectLoader scene",
  ({ type, args }) => {
    // A saved r187 mesh and what its ObjectLoader builds from it
    const expected = reference(`${type}(${args})`),
      asset = parseThreeObject(expected.json);
    const world = resolveWorldTransform(asset.root).elements;
    expected.matrix.forEach((value: number, i: number) =>
      expect(world[i]).toBeCloseTo(value, 6),
    );
    const native = asset.geometries.get(expected.json.object.geometry)!;
    expect(native.name).toBe("part");
    expect(native.userData).toEqual({ part: 3 });
    expect(native.geometry.groups).toEqual(expected.groups);
    for (const [name, stream] of [
      ["position", native.geometry.positions],
      ["normal", native.geometry.normals],
      ["uv", native.geometry.uvs],
    ] as const) {
      const values: Float32Array = expected[name];
      expect(stream?.length).toBe(values.length);
      const error = Math.max(
        ...Array.from(values, (v, i) => Math.abs(v - stream![i])),
      );
      expect(error, name).toBeLessThan(0.00001);
    }
    const actual = native.geometry.indices,
      index: Uint16Array | undefined = expected.index;
    expect(actual?.length).toBe(index?.length);
    if (actual && index)
      for (let i = 0; i < actual.length; i += 3) {
        const tri = Array.from(actual.slice(i, i + 3));
        const first = tri.indexOf(index[i]);
        expect([
          tri[first],
          tri[(first + 1) % 3],
          tri[(first + 2) % 3],
        ]).toEqual(Array.from(index.slice(i, i + 3)));
      }
    asset.dispose();
  },
);
it("rejects invalid primitive data and excessive allocations", () => {
  for (const record of [
    { type: "BoxGeometry", width: NaN },
    { type: "SphereGeometry", widthSegments: 1e9 },
    { type: "LatheGeometry", points: [{}] },
    { type: "LatheGeometry", points: [null, 3] },
    { type: "PolyhedronGeometry" },
    { type: "CircleGeometry", userData: [] },
  ])
    expect(() => parseObjectGeometry(record)).toThrow();
});

it("applies omitted constructor defaults and promotes large grid indices", () => {
  for (const { type } of examples) {
    if (type === "PolyhedronGeometry") continue;
    const native = parseObjectGeometry({ type });
    expect(native.geometry.vertexCount).toBeGreaterThan(0);
    native.geometry.dispose();
  }
  const plane = parseObjectGeometry({
    type: "PlaneGeometry",
    widthSegments: 255,
    heightSegments: 255,
  });
  expect(plane.geometry.indices).toBeInstanceOf(Uint32Array);
  plane.geometry.dispose();
});
