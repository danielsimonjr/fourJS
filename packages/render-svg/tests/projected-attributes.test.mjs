import { expect, it } from "vitest";
import { projectScene } from "../src/index.js";
import { views, sceneOf, triangle, TestGeometry } from "./helpers.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

function close(actual, expected) {
  actual.toArray().forEach((v, i) => expect(v).toBeCloseTo(expected[i], 5));
}

it.each([
  [-3, -3, -3],
  [-0.5, -3, -3],
  [-3, -7, -3],
])("projects indexed attributes at triangle depths %s %s %s", (za, zb, zc) => {
  const p = new Float32Array([-0.3, -0.4, za, 0.4, -0.3, zb, 0, 0.7, zc]);
  const i = new Uint16Array([1, 2, 0]),
    g = new TestGeometry(p, i);
  g.uvs = new Float32Array([0, 0, 1, 0, 0.5, 1]);
  g.normals = new Float32Array([1, 1, 0, 0, 1, 1, 1, 0, 1]);
  g.colors = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0.5, 0, 0, 1, 1]);
  const mat = { color: [1, 1, 1, 1], side: "double", vertexColors: true },
    obj = triangle(mat, g);
  obj.transform.worldMatrix.elements[0] = 2;

  const view = views()[0];
  view.camera.projectionMatrix.setPerspective((65 * Math.PI) / 180, 1, 1, 5);
  const native = projectScene(sceneOf(obj), view).elements[0];
  // r187 Projector vertices, with attributes interpolated by r187 Triangle at each one.
  const expected = reference(`triangle depths ${[za, zb, zc]}`);
  for (const [j, v] of native.vertices.entries()) {
    const match = expected.vertices.find(
      ({ position: [x, y, z] }) => Math.hypot(x - v.x, y - v.y, z - v.z) < 1e-5,
    );
    expect(match).toBeDefined();
    close(native.uvs[j], match.uv);
    close(native.normals[j], match.normal);
    close(native.colors[j], match.color);
    if (native.vertices.length === 3) {
      close(native.uvs[j], expected.face.uvs[j]);
      close(native.normals[j], expected.face.normals[j]);
    }
  }
});

it("interpolates both ends of a clipped line and copies point attributes", () => {
  const g = new TestGeometry(new Float32Array([0, 0, -2, 0, 0, 2]));
  g.mode = "lines";
  g.colors = new Float32Array([0, 0, 0, 0, 1, 0.5, 0.25, 1]);
  g.uvs = new Float32Array([0, 0, 1, 1]);
  const root = sceneOf(triangle(undefined, g)),
    view = views()[0];
  const line = projectScene(root, view).elements[0];
  expect(line.uvs.map((v) => v.x)).toEqual([0.25, 0.75]);
  expect(line.colors.map((v) => v.w)).toEqual([0.25, 0.75]);
  expect(line.normals).toBeUndefined();
  g.mode = "points";
  g.positions.fill(0);
  const pts = projectScene(root, view).elements;
  expect(pts.map((e) => e.colors[0].w)).toEqual([0, 1]);
  expect(line.colors.map((v) => v.w)).toEqual([0.25, 0.75]);
});
