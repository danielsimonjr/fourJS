import { expect, it } from "vitest";
import { parseThreeObject } from "../src/three-object.js";
import { decodeThreeShapeGeometry } from "../src/three-shape.js";
import { recorded } from "../../../tools/reference/recorded.mjs";
import { Vector3 } from "@fourjs/math";

const reference = recorded(import.meta.url);
it("preserves a narrow r187 ArcCurve sweep during shape import", () => {
  // ArcCurve(-radius, 0, radius, 0, Number.EPSILON) with a radius of 2 ** 53.
  // Scaling the angle by this radius makes the tiny arc span two world units.
  const { doc, positions } = reference("narrow arc");
  const asset = parseThreeObject(doc);
  try {
    const imported = asset.geometries.get(doc.object.geometry)!.geometry;
    // Native triangulation skips collinear points when indexing the sampled contour.
    expect(imported.positions).toEqual(positions);
  } finally {
    asset.dispose();
  }
});
const cases = [
  { type: "ShapeGeometry", name: "no shapes" },
  { type: "ExtrudeGeometry", name: "nothing to extrude" },
  { type: "ShapeGeometry", name: "empty shapes around an outline" },
  { type: "ExtrudeGeometry", name: "empty extrusions around an outline" },
  { type: "ShapeGeometry", name: "outline with a hole and a curved shape" },
  { type: "ExtrudeGeometry", name: "stepped extrusion" },
  { type: "ExtrudeGeometry", name: "beveled extrusion" },
  { type: "ExtrudeGeometry", name: "extrusion along a cubic path" },
  { type: "ExtrudeGeometry", name: "extrusion along a closed spline" },
];
/** Distinct position, normal and uv tuples, rounded to 0.001 */
function keys(
  position: ArrayLike<number>,
  normal: ArrayLike<number>,
  uv: ArrayLike<number>,
) {
  const tuples = new Set<string>();
  for (let i = 0; i < uv.length / 2; i++) {
    const v = [
      position[3 * i],
      position[3 * i + 1],
      position[3 * i + 2],
      normal[3 * i],
      normal[3 * i + 1],
      normal[3 * i + 2],
      uv[2 * i],
      uv[2 * i + 1],
    ];
    tuples.add(v.map((x) => Math.round(x * 1000)).join(","));
  }
  return [...tuples].sort();
}
/** Total triangle area */
function area(
  p: ArrayLike<number>,
  indices: ArrayLike<number> | undefined,
  count: number,
) {
  let sum = 0;
  for (let i = 0; i < count; i += 3) {
    const vertex = (j: number) => {
      const at = (indices?.[j] ?? j) * 3;
      return new Vector3(p[at], p[at + 1], p[at + 2]);
    };
    const a = vertex(i),
      b = vertex(i + 1),
      c = vertex(i + 2);
    sum += b.sub(a).cross(c.sub(a)).length() / 2;
  }
  return sum;
}
it.each(cases)(
  "reconstructs $type with real serialized Shape references",
  ({ name }) => {
    // The r187 document and measurements of the geometry its ObjectLoader builds
    const expected = reference(name),
      native = parseThreeObject(expected.doc),
      g = native.geometries.get(expected.doc.object.geometry)!.geometry;
    expect(g.groups).toEqual(expected.groups);
    expect(Boolean(g.indices)).toBe(expected.indexed);
    expect(keys(g.positions, g.normals!, g.uvs!)).toEqual(expected.keys);
    expect(area(g.positions, g.indices, g.drawCount)).toBeCloseTo(
      expected.area,
      3,
    );
    native.dispose();
  },
);
it("rejects absent identifiers, invalid paths, profile arrays and excessive shape samples", () => {
  const make = (shape: Record<string, unknown>, segments = 2) =>
    decodeThreeShapeGeometry(
      { type: "ShapeGeometry", shapes: ["p"], curveSegments: segments },
      new Map([["p", shape]]),
    );
  for (const shape of [
    {},
    { curves: [null] },
    { curves: [{ type: "Other" }] },
    { curves: [{ type: "LineCurve", v1: [0, NaN] }] },
    { curves: [{ type: "SplineCurve", points: [] }] },
    { curves: [], holes: "bad" },
  ])
    expect(() => make(shape)).toThrow();
  expect(() => make({ curves: [{ type: "EllipseCurve" }] }, 1e8)).toThrow();
  expect(() =>
    decodeThreeShapeGeometry(
      { type: "ShapeGeometry", shapes: ["absent"] },
      new Map(),
    ),
  ).toThrow();
  expect(() =>
    decodeThreeShapeGeometry({ type: "ShapeGeometry" }, new Map()),
  ).toThrow();
});
