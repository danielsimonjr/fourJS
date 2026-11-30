import { expect, it } from "vitest";
import * as T from "three";
import { createMeshesFromInstancedMesh } from "three/addons/utils/SceneUtils.js";
import { BufferGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { resolveWorldTransforms } from "@fourjs/scene";
import { createMeshesFromInstances } from "../src/instance-mesh-group.js";

it("expands the r187 instance order and transformed child poses while sharing native drawing resources", () => {
  const reference = new T.InstancedMesh(
    new T.BoxGeometry(),
    new T.MeshBasicMaterial(),
    4,
  );
  const q = new T.Quaternion().setFromEuler(new T.Euler(0.25, 0.6, -0.3));
  for (let i = 0; i < 4; i++)
    reference.setMatrixAt(
      i,
      new T.Matrix4().compose(
        new T.Vector3(i, -0.4 * i, 0.6 * i),
        q,
        new T.Vector3(i === 2 ? -1 : 1, 2, 3),
      ),
    );
  reference.count = 3;
  const expected = createMeshesFromInstancedMesh(reference);
  const geometry = new BufferGeometry({ positions: new Float32Array(9) }),
    material = new UnlitMaterial();
  const matrix = reference.instanceMatrix.array.slice(),
    group = createMeshesFromInstances(
      geometry,
      material,
      matrix,
      reference.count,
    );
  expect(group.children).toHaveLength(expected.children.length);
  for (const [i, mesh] of group.children.entries()) {
    expect(mesh.geometry).toBe(geometry);
    expect(mesh.material).toBe(material);
    expect(mesh.transform.matrixAutoUpdate).toBe(true);
    Array.from(mesh.transform.worldMatrix.elements).forEach((v, k) =>
      expect(v).toBeCloseTo(expected.children[i].matrixWorld.elements[k], 5),
    );
  }
  const last = group.children[2];
  last.position.set(5, 4, 3);
  group.position.set(1, 2, 3);
  resolveWorldTransforms(group);
  expect([...last.transform.worldMatrix.elements.slice(12, 15)]).toEqual([
    6, 6, 6,
  ]);
  expect(matrix).toEqual(reference.instanceMatrix.array);
});

it("preserves sheared matrices, skips inactive records and accepts empty batches", () => {
  const g = new BufferGeometry({ positions: new Float32Array(0) }),
    m = [new UnlitMaterial(), new UnlitMaterial()];
  const shear = new T.Matrix4().makeShear(0.3, 0.7, 0, 0.4, 0, 0),
    data = Float32Array.from([...shear.elements, ...Array(16).fill(NaN)]);
  const child = createMeshesFromInstances(g, m, data, 1).children[0];
  expect(child.material).toBe(m);
  expect(child.transform.matrixAutoUpdate).toBe(false);
  expect([...child.transform.localMatrix.elements]).toEqual([
    ...data.slice(0, 16),
  ]);
  expect(createMeshesFromInstances(g, m, []).children).toHaveLength(0);
  for (const [matrices, count] of [
    [data, 2],
    [data, -1],
    [data, 1.5],
    [data, 3],
    [data.slice(0, 15), 0],
  ])
    expect(() => createMeshesFromInstances(g, m, matrices, count)).toThrow(
      RangeError,
    );
});
