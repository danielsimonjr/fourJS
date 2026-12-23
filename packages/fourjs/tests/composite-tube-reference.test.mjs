import { expect, it } from "vitest";
import { curvePath } from "../src/three-tube.js";
import { parseThreeObject } from "../src/three-object.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it("rebuilds nested 3D paths with independent child arc-length resolutions", () => {
  const r187 = recording.inOrder("rebuilds nested 3D paths with independent");

  const native = curvePath(recording("compound path"));
  for (const t of [0, 0.02, 0.14, 0.311, 0.521, 0.82, 1]) {
    for (const method of ["getPointAt", "getTangentAt"]) {
      const a = native[method](t),
        b = r187("method");
      for (const axis of ["x", "y", "z"])
        expect(a[axis]).toBeCloseTo(b[axis], 5);
    }
  }
});
it("reconstructs an r187 tube serialized from heterogeneous composite curves", () => {
  const r187 = recording.inOrder("reconstructs an tube serialized");

  const json = recording("tube");
  const scene = parseThreeObject(json);
  const mesh = scene.geometries.get(json.geometries[0].uuid).geometry;
  for (const data of [mesh.positions, mesh.normals, mesh.uvs]) {
    expect(data.length).toBe(r187("length"));
    expect(
      Math.max(...data.map((v, i) => Math.abs(r187("value")))),
    ).toBeLessThan(0.0001);
  }
  expect(Array.from(mesh.indices)).toEqual(Array.from(r187("array")));
  scene.dispose();
});
it("rejects empty or invalid sections and budgets nested paths as one input", () => {
  const leaf = { type: "LineCurve3", v1: [0, 0, 0], v2: [1, 1, 1] };
  for (const curves of [
    [],
    [null],
    [leaf, { ...leaf, arcLengthDivisions: 1e6 }],
  ]) {
    expect(() => curvePath({ type: "CurvePath", curves })).toThrow();
  }
  let nested = leaf;
  for (let i = 0; i < 70; i++) nested = { type: "CurvePath", curves: [nested] };
  expect(() => curvePath(nested)).toThrow(RangeError);
});

it("uses r187 CurvePath spacing for extruded sections and its arc-length tangents for the frames", () => {
  const r187 = recording.inOrder("uses CurvePath spacing for extruded");

  const json = recording("extrusion");
  const scene = parseThreeObject(json);
  const g = scene.geometries.get(json.geometries[0].uuid).geometry;
  const vertices = (array) =>
    new Set(
      Array.from({ length: array.length / 3 }, (_, i) =>
        Array.from(array.slice(i * 3, i * 3 + 3), (v) =>
          Math.round(v * 1e4),
        ).join(","),
      ),
    );
  expect(vertices(g.positions)).toEqual(
    vertices(recording("extruded positions")),
  );
  expect(g.groups).toEqual(r187("groups"));
  scene.dispose();
});
