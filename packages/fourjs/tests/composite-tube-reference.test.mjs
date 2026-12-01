import { expect, it } from "vitest";
import * as THREE from "three";
import { curvePath } from "../src/three-tube.js";
import { parseThreeObject } from "../src/three-object.js";

function compound() {
  const v = (x, y, z) => new THREE.Vector3(x, y, z);
  const a = v(0, 0, 0),
    b = v(2, 0, 1),
    c = v(3, 2, 4);
  const nested = new THREE.CurvePath();
  const bezier = new THREE.CubicBezierCurve3(b, v(2, 5, 2), v(-1, 3, 4), c);
  bezier.arcLengthDivisions = 23;
  nested.add(bezier);
  nested.add(new THREE.LineCurve3(c, v(5, 3, 6)));
  const outer = new THREE.CurvePath();
  outer.arcLengthDivisions = 47;
  outer.add(new THREE.LineCurve3(a, a));
  outer.add(new THREE.LineCurve3(a, b));
  outer.add(nested);
  return outer;
}
it("rebuilds nested 3D paths with independent child arc-length resolutions", () => {
  const reference = compound(),
    native = curvePath(reference.toJSON());
  for (const t of [0, 0.02, 0.14, 0.311, 0.521, 0.82, 1]) {
    for (const method of ["getPointAt", "getTangentAt"]) {
      const a = native[method](t),
        b = reference[method](t);
      for (const axis of ["x", "y", "z"])
        expect(a[axis]).toBeCloseTo(b[axis], 5);
    }
  }
});
it("reconstructs an r187 tube serialized from heterogeneous composite curves", () => {
  const ref = new THREE.Mesh(
    new THREE.TubeGeometry(compound(), 39, 0.3, 7),
    new THREE.MeshBasicMaterial(),
  );
  const scene = parseThreeObject(JSON.parse(JSON.stringify(ref.toJSON())));
  const mesh = scene.geometries.get(ref.geometry.uuid).geometry;
  for (const [name, data] of [
    ["position", mesh.positions],
    ["normal", mesh.normals],
    ["uv", mesh.uvs],
  ]) {
    const expected = ref.geometry.attributes[name].array;
    expect(data.length).toBe(expected.length);
    expect(
      Math.max(...data.map((v, i) => Math.abs(v - expected[i]))),
    ).toBeLessThan(0.0001);
  }
  expect(Array.from(mesh.indices)).toEqual(
    Array.from(ref.geometry.index.array),
  );
  scene.dispose();
  ref.geometry.dispose();
  ref.material.dispose();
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
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.lineTo(0.2, 0);
  shape.lineTo(0, 0.4);
  shape.closePath();
  const ref = new THREE.Mesh(
    new THREE.ExtrudeGeometry(shape, { steps: 13, extrudePath: compound() }),
    new THREE.MeshBasicMaterial(),
  );
  const scene = parseThreeObject(JSON.parse(JSON.stringify(ref.toJSON())));
  const g = scene.geometries.get(ref.geometry.uuid).geometry;
  const vertices = (array) =>
    new Set(
      Array.from({ length: array.length / 3 }, (_, i) =>
        Array.from(array.slice(i * 3, i * 3 + 3), (v) =>
          Math.round(v * 1e4),
        ).join(","),
      ),
    );
  expect(vertices(g.positions)).toEqual(
    vertices(ref.geometry.attributes.position.array),
  );
  expect(g.groups).toEqual(ref.geometry.groups);
  scene.dispose();
  ref.material.dispose();
  ref.geometry.dispose();
});
