import { expect, it } from "vitest";
import { projectScene } from "../src/index.js";
import { sceneOf, triangle, TestGeometry, views } from "./helpers.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

it.each([true, false])(
  "matches recorded r187 Projector geometry and painter order with sort=%s",
  (sort) => {
    const root = sceneOf(),
      view = views()[0];
    view.camera.projectionMatrix.setPerspective(Math.PI / 3, 1, 1, 10);
    for (const [mode, coords, z] of [
      ["triangles", [-0.6, -0.3, 0, 0.6, -0.3, 0, 0, 0.6, 0], -2],
      ["lines", [-0.1, 0, 1, 0.1, 0, -1], -4],
      ["points", [0.2, -0.2, 0], -6],
    ]) {
      const geometry = new TestGeometry(new Float32Array(coords));
      geometry.mode = mode;
      const n = triangle(undefined, geometry);
      n.transform.worldMatrix.elements[14] = z;
      root.add(n);
    }
    const expected = reference(`elements with sort ${sort}`);
    const native = projectScene(root, view, {
      sortElements: sort,
      sortObjects: sort,
    });
    expect(native.elements).toHaveLength(3);
    for (const [i, actual] of native.elements.entries()) {
      const { depth, vertices } = expected[i];
      expect(actual.depth).toBeCloseTo(depth, 5);
      expect(actual.vertices).toHaveLength(vertices.length);
      actual.vertices.forEach((v, k) => {
        for (const c of ["x", "y", "z"])
          expect(v[c]).toBeCloseTo(vertices[k][c], 5);
      });
    }
  },
);

it("clips crossing faces, segments and points, rejects offscreen primitives, and retains previous results", () => {
  const view = views()[0];
  const root = sceneOf();
  function add(mode, coords) {
    const g = new TestGeometry(new Float32Array(coords));
    g.mode = mode;
    root.add(triangle(undefined, g));
  }
  add("triangles", [-1, -1, -2, 1, -1, 0, 0, 1, 0]);
  add("triangles", [-1, -1, 2, 1, -1, 2, 0, 1, 2]);
  add("lines", [0, 0, -2, 0, 0, 2, 0, 0, 2, 0, 0, 3]);
  add("points", [0, 0, 0.5, 3, 0, 0, -3, 0, 0, 0, 3, 0, 0, -3, 0, 0, 0, 2]);
  const result = projectScene(root, view);
  expect(result.elements.map((e) => e.mode)).toEqual([
    "lines",
    "points",
    "triangles",
  ]);
  expect(result.elements[0].vertices.map((v) => v.z)).toEqual([-1, 1]);
  expect(result.elements[2].vertices).toHaveLength(4);
  view.camera.projectionDepthRange = "reversed-zero-to-one";
  const reversed = projectScene(root, view);
  expect(
    reversed.elements.find((e) => e.mode === "lines").vertices.map((v) => v.z),
  ).toEqual([0, 1]);
  expect(result.elements[0].vertices[0].z).toBe(-1);
  root.visible = false;
  expect(projectScene(root, view).elements).toHaveLength(0);
});

it.each([
  // r187 Projector returns one front-side and two double-sided faces.
  ["front", 1],
  ["double", 2],
])("honors %s winding like r187", (side, count) => {
  const p = new Float32Array([-1, -1, -2, 1, -1, -2, 0, 1, -2]),
    idx = new Uint16Array([0, 1, 2, 2, 1, 0]);
  const root = sceneOf(
    triangle({ color: [1, 1, 1, 1], side }, new TestGeometry(p, idx)),
  );
  root.ambientLight = [0.1, 0.2, 0.3];

  const view = views()[0];
  view.camera.projectionMatrix.setPerspective((70 * Math.PI) / 180, 1, 1, 10);
  const result = projectScene(root, view, {
    viewportPixels: { width: 100, height: 100 },
  });
  expect(result.elements).toHaveLength(count);
  expect(result.lights.ambientColor[1]).toBeCloseTo(0.2);
});
