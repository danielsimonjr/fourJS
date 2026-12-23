import { expect, it } from "vitest";
import { parseThreeObject } from "../src/three-object.js";
import { tube } from "../src/three-tube.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);
it.each([
  { type: "LineCurve3", name: "line" },
  { type: "QuadraticBezierCurve3", name: "quadratic" },
  { type: "CubicBezierCurve3", name: "cubic" },
  { type: "CatmullRomCurve3", name: "centripetal" },
  { type: "CatmullRomCurve3", name: "closed catmullrom" },
  { type: "CatmullRomCurve3", name: "chordal" },
])("rebuilds TubeGeometry along $type", ({ name }) => {
  // The r187 document and the geometry its ObjectLoader builds from it.
  const expected = reference(name);
  const scene = parseThreeObject(expected.doc),
    geometry = scene.geometries.get(expected.doc.object.geometry)!.geometry;
  for (const [key, stream] of [
    ["position", geometry.positions],
    ["normal", geometry.normals],
    ["uv", geometry.uvs],
  ] as const) {
    const values = expected[key] as Float32Array;
    expect(stream?.length).toBe(values.length);
    expect(
      Math.max(...Array.from(values, (v, i) => Math.abs(v - stream![i]))),
      key,
    ).toBeLessThan(0.001);
  }
  expect(Array.from(geometry.indices!)).toEqual(Array.from(expected.index));
  scene.dispose();
});
it("rejects invalid paths and excessive resolutions", () => {
  for (const path of [
    null,
    { type: "Custom" },
    { type: "LineCurve3", v1: [0, 1, NaN] },
    { type: "CatmullRomCurve3", points: [] },
    { arcLengthDivisions: 1e9 },
  ])
    expect(() => tube({ path })).toThrow();
});
