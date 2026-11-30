import { expect, it } from "vitest";
import * as T from "three";
import { Projector } from "three/addons/renderers/Projector.js";
import { projectScene } from "../src/index.js";
import { views, sceneOf, triangle, TestGeometry } from "./helpers.js";

function close(actual, expected) {
  actual
    .toArray()
    .forEach((v, i) => expect(v).toBeCloseTo(expected.toArray()[i], 5));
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
  const geometry = new T.BufferGeometry();
  for (const [name, stream, size] of [
    ["position", p, 3],
    ["uv", g.uvs, 2],
    ["normal", g.normals, 3],
    ["color", new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]), 3],
  ])
    geometry.setAttribute(name, new T.BufferAttribute(stream, size));
  geometry.setIndex(new T.BufferAttribute(i, 1));
  const mesh = new T.Mesh(
    geometry,
    new T.MeshBasicMaterial({ side: T.DoubleSide, vertexColors: true }),
  );
  mesh.scale.x = 2;
  const scene = new T.Scene();
  scene.add(mesh);
  const camera = new T.PerspectiveCamera(65, 1, 1, 5),
    view = views()[0];
  view.camera.projectionMatrix.elements.set(camera.projectionMatrix.elements);
  const ref = new Projector().projectScene(scene, camera, true, true);
  const native = projectScene(sceneOf(obj), view).elements[0];
  const tri = new T.Triangle(
    ...Array.from(i, (k) => new T.Vector3().fromArray(p, k * 3)),
  );
  const normalMatrix = new T.Matrix3().getNormalMatrix(mesh.matrixWorld);
  const normals = Array.from(i, (k) =>
    new T.Vector3().fromArray(g.normals, k * 3).applyNormalMatrix(normalMatrix),
  );
  for (const [j, v] of native.vertices.entries()) {
    expect(
      ref.elements.some((f) =>
        [f.v1, f.v2, f.v3].some(
          (c) =>
            Math.hypot(
              c.positionScreen.x - v.x,
              c.positionScreen.y - v.y,
              c.positionScreen.z - v.z,
            ) < 1e-5,
        ),
      ),
    ).toBe(true);
    const local = mesh.worldToLocal(
      new T.Vector3(v.x, v.y, v.z).unproject(camera),
    );
    const weights = tri.getBarycoord(local, new T.Vector3()).toArray();
    const uv = new T.Vector2(),
      normal = new T.Vector3(),
      color = new T.Vector4(0, 0, 0, 0);
    i.forEach((k, c) => {
      uv.addScaledVector(new T.Vector2().fromArray(g.uvs, k * 2), weights[c]);
      normal.addScaledVector(normals[c], weights[c]);
      color.addScaledVector(
        new T.Vector4().fromArray(g.colors, k * 4),
        weights[c],
      );
    });
    close(native.uvs[j], uv);
    close(native.normals[j], normal.normalize());
    close(native.colors[j], color);
    if (native.vertices.length === 3) {
      close(native.uvs[j], ref.elements[0].uvs[j]);
      close(native.normals[j], ref.elements[0].vertexNormalsModel[j]);
    }
  }
  expect(Array.from(ref.elements[0].color.toArray())).toEqual(
    Array.from(g.colors.slice(4 * i[0], 4 * i[0] + 3)),
  );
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
