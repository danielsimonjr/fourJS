import { it, expect } from "vitest";
import { BufferGeometry } from "@fourjs/geometry";
import { Box3, Matrix4, Vector3 } from "@fourjs/math";
import { UnlitMaterial } from "@fourjs/materials";
import { Group, Bone, Skeleton, MorphWeights } from "@fourjs/scene";
import {
  Renderable,
  Mesh,
  BatchedMesh,
  setBoxFromObject,
  expandBoxByObject,
} from "../src/index.js";

const triangle = () =>
  new BufferGeometry({ positions: Float32Array.of(0, 0, 0, 2, 0, 0, 0, 1, 0) });
function expectBox(box: Box3, min: number[], max: number[]) {
  for (let i = 0; i < 3; i++) {
    expect(box.min.toArray()[i]).toBeCloseTo(min[i], 5);
    expect(box.max.toArray()[i]).toBeCloseTo(max[i], 5);
  }
}
it("resolves ancestors of an interior subtree, distinguishes cached and precise bounds, and expands without clearing", () => {
  const parent = new Group(),
    root = new Group(),
    mesh = new Renderable(triangle(), new UnlitMaterial()),
    empty = new Renderable(
      new BufferGeometry({ positions: new Float32Array() }),
      new UnlitMaterial(),
    );
  parent.add(root);
  root.add(mesh, empty);
  parent.transform.position.set(3, -2, 0);
  mesh.transform.rotation.setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 4);
  // Corners come from the r187 transformed (2,1) local box and the three actual vertices.
  const s = Math.SQRT1_2,
    box = new Box3();
  expect(setBoxFromObject(box, root)).toBe(box);
  expectBox(box, [3 - s, -2, 0], [3 + 2 * s, -2 + 3 * s, 0]);
  setBoxFromObject(box, root, true);
  expectBox(box, [3 - s, -2, 0], [3 + 2 * s, -2 + 2 * s, 0]);
  parent.transform.position.set(-3, 4, 0);
  expandBoxByObject(box, root, true);
  expectBox(box, [-3 - s, -2, 0], [3 + 2 * s, 4 + 2 * s, 0]);
  expect(setBoxFromObject(box, new Group()).isEmpty()).toBe(true);
  expect(setBoxFromObject(box, empty, true).isEmpty()).toBe(true);
});
it("reads current GPU morph and skin poses while preserving the authored geometry and renderer mode", () => {
  const base = triangle(),
    data = new BufferGeometry({
      positions: base.positions,
      positions1: Float32Array.of(0, 1, 0, 4, 1, 0, 0, 3, 0),
      joints: new Uint16Array(12),
      weights: Float32Array.of(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0),
    });
  const root = new Group(),
    mesh = new Mesh(data, new UnlitMaterial()),
    bone = new Bone();
  root.add(mesh, bone);
  const weights = mesh.addComponent(new MorphWeights([0.5]));
  const box = new Box3();
  expectBox(setBoxFromObject(box, mesh, true), [0, 0.5, 0], [3, 2, 0]);
  mesh.skeleton = new Skeleton([bone]);
  bone.transform.position.set(3, 0, 0);
  for (const precise of [false, true])
    expectBox(setBoxFromObject(box, mesh, precise), [3, 0.5, 0], [6, 2, 0]);
  weights.weights[0] = 1;
  bone.transform.position.set(-2, 7, 0);
  expectBox(setBoxFromObject(box, mesh), [-2, 8, 0], [2, 10, 0]);
  expect(mesh.geometry).toBe(data);
  expect(mesh.preferredSkinningMode).toBe("gpu");
  mesh.dispose();
});
it("follows batched instance transforms and deletions including geometric bounds for hidden instances", () => {
  const batch = new BatchedMesh(new UnlitMaterial()),
    id = batch.addGeometry(triangle());
  const i = batch.addInstance(id),
    j = batch.addInstance(id);
  batch.setMatrixAt(i, new Matrix4().makeTranslation(-4, 0, 0));
  batch.setMatrixAt(j, new Matrix4().makeTranslation(7, 0, 0));
  batch.setVisibleAt(j, false);
  const box = new Box3();
  expectBox(setBoxFromObject(box, batch), [-4, 0, 0], [9, 1, 0]);
  batch.setMatrixAt(j, new Matrix4().makeTranslation(9, 2, 0));
  expectBox(setBoxFromObject(box, batch, true), [-4, 0, 0], [11, 3, 0]);
  batch.deleteInstance(i);
  expectBox(setBoxFromObject(box, batch), [9, 2, 0], [11, 3, 0]);
  batch.dispose();
});
