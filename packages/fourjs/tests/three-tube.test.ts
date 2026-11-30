import * as THREE from "three";
import { expect, it } from "vitest";
import { parseThreeObject } from "../src/three-object.js";
import { tube } from "../src/three-tube.js";
const points = [
  new THREE.Vector3(1, 0.5, 0),
  new THREE.Vector3(2, 3, -1),
  new THREE.Vector3(-1, 1, 3),
  new THREE.Vector3(1, 0, 4),
];
const cases = [
  new THREE.LineCurve3(points[0], points[1]),
  new THREE.QuadraticBezierCurve3(points[0], points[1], points[2]),
  new THREE.CubicBezierCurve3(
    ...(points as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3]),
  ),
  new THREE.CatmullRomCurve3(points, false, "centripetal"),
  new THREE.CatmullRomCurve3(points, true, "catmullrom", 0.3),
  new THREE.CatmullRomCurve3(points, false, "chordal"),
];
it.each(cases)("rebuilds TubeGeometry along $type", (path) => {
  const closed = path instanceof THREE.CatmullRomCurve3 && path.closed;
  const source = new THREE.Mesh(
      new THREE.TubeGeometry(path, 31, 0.4, 9, closed),
      new THREE.MeshBasicMaterial(),
    ),
    doc = JSON.parse(JSON.stringify(source.toJSON())),
    ref = new THREE.ObjectLoader().parse(doc) as THREE.Mesh;
  const scene = parseThreeObject(doc),
    geometry = scene.geometries.get(source.geometry.uuid)!.geometry;
  for (const [key, stream] of [
    ["position", geometry.positions],
    ["normal", geometry.normals],
    ["uv", geometry.uvs],
  ] as const) {
    const values = ref.geometry.getAttribute(key).array;
    expect(stream?.length).toBe(values.length);
    expect(
      Math.max(...Array.from(values, (v, i) => Math.abs(v - stream![i]))),
      key,
    ).toBeLessThan(0.001);
  }
  expect(Array.from(geometry.indices!)).toEqual(
    Array.from(ref.geometry.index!.array),
  );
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
