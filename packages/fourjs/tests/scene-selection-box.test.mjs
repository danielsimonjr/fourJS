import { expect, it } from "vitest";
import * as T from "three";
import { SelectionBox as Reference } from "three/addons/interactive/SelectionBox.js";
import { BatchedMesh, Mesh } from "@fourjs/render";
import { planeGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Group, OrthographicCamera, PerspectiveCamera } from "@fourjs/scene";
import { Matrix4 } from "@fourjs/math";
import { SelectionBox } from "../src/selection-box.js";
import { parseThreeObject } from "../src/three-object.js";
const corners = () => [
  new T.Vector3(0.6, -0.6, 0),
  new T.Vector3(-0.6, 0.6, 0),
];
function orthographic() {
  return new OrthographicCamera({
    left: -2,
    right: 2,
    bottom: -2,
    top: 2,
    near: 0.1,
    far: 10,
  });
}
it("matches r187 mesh and instance IDs through a transformed hierarchy with reversed corners", () => {
  const geometry = new T.BufferGeometry().copy(new T.PlaneGeometry(0.2, 0.2)),
    mat = new T.MeshBasicMaterial({ color: 0xffffff });
  const scene = new T.Scene(),
    group = new T.Group();
  group.position.set(0.1, 0, -3);
  scene.add(group);
  const inside = new T.Mesh(geometry, mat),
    outside = new T.Mesh(geometry, mat),
    lines = new T.LineSegments(geometry, new T.LineBasicMaterial()),
    points = new T.Points(geometry, new T.PointsMaterial());
  inside.name = "inside";
  outside.name = "outside";
  outside.position.x = 3;
  lines.name = "line";
  points.name = "points";
  group.add(inside, outside, lines, points);
  const inst = new T.InstancedMesh(geometry, mat, 3);
  group.add(inst);
  inst.setMatrixAt(0, new T.Matrix4().makeTranslation(0.5, 0, 0));
  inst.setMatrixAt(1, new T.Matrix4().makeTranslation(4, 0, 0));
  inst.setMatrixAt(2, new T.Matrix4().makeTranslation(-0.25, 0, 0));
  scene.updateMatrixWorld();
  const asset = parseThreeObject(scene.toJSON());
  try {
    for (const [cam, rc] of [
      [orthographic(), new T.OrthographicCamera(-2, 2, 2, -2, 0.1, 10)],
      [
        new PerspectiveCamera({
          fieldOfView: Math.PI / 3,
          aspect: 1,
          near: 0.1,
          far: 10,
        }),
        new T.PerspectiveCamera(60, 1, 0.1, 10),
      ],
    ]) {
      const native = new SelectionBox(cam, asset.root),
        ref = new Reference(rc, scene);
      const expected = ref.select(...corners()).map((n) => n.name);
      expect(expected).toEqual(["inside", "line", "points"]);
      for (const range of [
        "negative-one-to-one",
        "zero-to-one",
        "reversed-zero-to-one",
      ]) {
        cam.updateProjectionMatrix(range);
        expect(native.select(...corners()).map((n) => n.name)).toEqual(
          expected,
        );
        expect(native.instances.get(asset.nodes.get(inst.uuid))).toEqual(
          ref.instances[inst.uuid],
        );
        expect(
          native.select(native.endPoint, native.startPoint).map((n) => n.name),
        ).toEqual(expected);
      }
    }
  } finally {
    asset.dispose();
  }
});
it("retains sparse batch handles across deletion, local transforms and hidden instances", () => {
  const root = new Group(),
    batch = new BatchedMesh(new UnlitMaterial()),
    g = planeGeometry();
  root.add(batch);
  const shape = batch.addGeometry(g);
  const a = batch.addInstance(shape),
    b = batch.addInstance(shape),
    c = batch.addInstance(shape);
  const oracleRoot = new T.Scene(),
    oracleBatch = new T.BatchedMesh(3, 4, 6, new T.MeshBasicMaterial()),
    refGeometry = new T.PlaneGeometry();
  oracleRoot.add(oracleBatch);
  const refShape = oracleBatch.addGeometry(refGeometry);
  for (const x of [0, 8, 0]) {
    const id = oracleBatch.addInstance(refShape);
    oracleBatch.setMatrixAt(id, new T.Matrix4().makeTranslation(x, 0, -3));
  }
  oracleBatch.setVisibleAt(2, false);
  oracleRoot.updateMatrixWorld();
  const refBox = new Reference(
    new T.OrthographicCamera(-2, 2, 2, -2, 0.1, 10),
    oracleRoot,
  );
  refBox.select(...corners());
  expect(refBox.batches[oracleBatch.uuid]).toEqual([0, 2]);
  batch.deleteInstance(b);
  batch.setVisibleAt(c, false);
  const tx = new Matrix4().makeTranslation(0, 0, -3);
  batch.setMatrixAt(a, tx);
  batch.setMatrixAt(c, tx);
  const selector = new SelectionBox(orthographic(), root);
  expect(selector.select(...corners())).toEqual([]);
  expect(selector.batches.get(batch)).toEqual([a, c]);
  batch.deleteInstance(a);
  batch.setMatrixAt(c, new Matrix4().makeTranslation(9, 0, -3));
  selector.select();
  expect(selector.batches.get(batch)).toEqual([]);
  root.remove(batch);
  selector.select();
  expect(selector.batches.size).toBe(0);
  oracleBatch.dispose();
  refGeometry.dispose();
  batch.dispose();
  g.dispose();
});
it("honors camera far clipping and a finite perspective depth in view coordinates", () => {
  const root = new Group(),
    mat = new UnlitMaterial(),
    g = planeGeometry(),
    near = new Mesh(g, mat),
    deep = new Mesh(g, mat),
    far = new Mesh(g, mat);
  near.transform.position.set(0, 0, -1);
  deep.transform.position.set(0, 0, -6);
  far.transform.position.set(0, 0, -11);
  root.add(near, deep, far);
  const perspective = new PerspectiveCamera({
      fieldOfView: Math.PI / 3,
      aspect: 1,
      near: 0.1,
      far: 10,
    }),
    box = new SelectionBox(perspective, root, 2);
  expect(box.select(...corners())).toEqual([near]);
  box.deep = Infinity;
  expect(box.select()).toEqual([near, deep]);
  box.camera = orthographic();
  box.deep = 2;
  expect(box.select()).toEqual([near, deep]);
});
