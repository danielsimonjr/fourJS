import { expect, it } from "vitest";
import { BatchedMesh, Mesh } from "@fourjs/render";
import { planeGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Group, OrthographicCamera, PerspectiveCamera } from "@fourjs/scene";
import { Matrix4, Vector3 } from "@fourjs/math";
import { SelectionBox } from "../src/selection-box.js";
import { parseThreeObject } from "../src/three-object.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

const corners = () => [new Vector3(0.6, -0.6, 0), new Vector3(-0.6, 0.6, 0)];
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
  const authored = reference("scene");
  const asset = parseThreeObject(authored.json);
  try {
    for (const cam of [
      orthographic(),
      new PerspectiveCamera({
        fieldOfView: Math.PI / 3,
        aspect: 1,
        near: 0.1,
        far: 10,
      }),
    ]) {
      const native = new SelectionBox(cam, asset.root);
      // The r187 SelectionBox returns these names and instances for both cameras.
      const expected = ["inside", "line", "points"];
      for (const range of [
        "negative-one-to-one",
        "zero-to-one",
        "reversed-zero-to-one",
      ]) {
        cam.updateProjectionMatrix(range);
        expect(native.select(...corners()).map((n) => n.name)).toEqual(
          expected,
        );
        expect(
          native.instances.get(asset.nodes.get(authored.instances)),
        ).toEqual([0, 2]);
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
  // An r187 batch with a hidden third instance also reports both handles, [0, 2].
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
