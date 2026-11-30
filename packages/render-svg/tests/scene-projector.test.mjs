import { expect, it } from "vitest";
import * as T from "three";
import { Projector } from "three/addons/renderers/Projector.js";
import { projectScene } from "../src/index.js";
import { sceneOf, triangle, TestGeometry, views } from "./helpers.js";

it.each([true, false])(
  "matches r187 Projector geometry and painter order with sort=%s",
  (sort) => {
    const scene = new T.Scene(),
      root = sceneOf();
    const cam = new T.PerspectiveCamera(60, 1, 1, 10),
      view = views()[0];
    view.camera.projectionMatrix.elements.set(cam.projectionMatrix.elements);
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
      const refGeo = new T.BufferGeometry().setAttribute(
        "position",
        new T.Float32BufferAttribute(coords, 3),
      );
      const obj =
        mode === "triangles"
          ? new T.Mesh(refGeo, new T.MeshBasicMaterial({ side: T.DoubleSide }))
          : mode === "lines"
            ? new T.LineSegments(refGeo, new T.LineBasicMaterial())
            : new T.Points(refGeo, new T.PointsMaterial());
      obj.position.z = z;
      scene.add(obj);
    }
    const ref = new Projector().projectScene(scene, cam, sort, sort);
    const native = projectScene(root, view, {
      sortElements: sort,
      sortObjects: sort,
    });
    expect(native.elements).toHaveLength(3);
    for (const [i, actual] of native.elements.entries()) {
      const e = ref.elements[i];
      const verts = e.v3
        ? [e.v1.positionScreen, e.v2.positionScreen, e.v3.positionScreen]
        : e.v2
          ? [e.v1.positionScreen, e.v2.positionScreen]
          : [e];
      expect(actual.depth).toBeCloseTo(e.z, 5);
      expect(actual.vertices).toHaveLength(verts.length);
      actual.vertices.forEach((v, k) => {
        for (const c of ["x", "y", "z"])
          expect(v[c]).toBeCloseTo(verts[k][c], 5);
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
  ["front", T.FrontSide, 1],
  ["double", T.DoubleSide, 2],
])("honors %s winding like r187", (side, threeSide, count) => {
  const p = new Float32Array([-1, -1, -2, 1, -1, -2, 0, 1, -2]),
    idx = new Uint16Array([0, 1, 2, 2, 1, 0]);
  const root = sceneOf(
    triangle({ color: [1, 1, 1, 1], side }, new TestGeometry(p, idx)),
  );
  root.ambientLight = [0.1, 0.2, 0.3];
  const camera = new T.PerspectiveCamera(70, 1, 1, 10),
    refScene = new T.Scene(),
    g = new T.BufferGeometry().setAttribute(
      "position",
      new T.BufferAttribute(p, 3),
    );
  g.setIndex(new T.BufferAttribute(idx, 1));
  refScene.add(new T.Mesh(g, new T.MeshBasicMaterial({ side: threeSide })));
  const reference = new Projector().projectScene(refScene, camera, true, true);
  const view = views()[0];
  view.camera.projectionMatrix.elements.set(camera.projectionMatrix.elements);
  const result = projectScene(root, view, {
    viewportPixels: { width: 100, height: 100 },
  });
  expect(result.elements).toHaveLength(count);
  expect(reference.elements).toHaveLength(count);
  expect(result.lights.ambientColor[1]).toBeCloseTo(0.2);
});
