import { expect, it } from "vitest";
import { BufferGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { resolveWorldTransforms } from "@fourjs/scene";
import { createMeshesFromInstances } from "../src/instance-mesh-group.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

it("expands the r187 instance order and transformed child poses while sharing native drawing resources", () => {
  // r187 InstancedMesh storage for four instances with count 3, and the world
  // matrices of the meshes made by SceneUtils.createMeshesFromInstancedMesh.
  const { instances, worldMatrices } = reference("instances");
  const geometry = new BufferGeometry({ positions: new Float32Array(9) }),
    material = new UnlitMaterial();
  const matrix = instances.slice(),
    group = createMeshesFromInstances(geometry, material, matrix, 3);
  expect(group.children).toHaveLength(worldMatrices.length);
  for (const [i, mesh] of group.children.entries()) {
    expect(mesh.geometry).toBe(geometry);
    expect(mesh.material).toBe(material);
    expect(mesh.transform.matrixAutoUpdate).toBe(true);
    Array.from(mesh.transform.worldMatrix.elements).forEach((v, k) =>
      expect(v).toBeCloseTo(worldMatrices[i][k], 5),
    );
  }
  const last = group.children[2];
  last.position.set(5, 4, 3);
  group.position.set(1, 2, 3);
  resolveWorldTransforms(group);
  expect([...last.transform.worldMatrix.elements.slice(12, 15)]).toEqual([
    6, 6, 6,
  ]);
  expect(matrix).toEqual(instances);
});

it("preserves sheared matrices, skips inactive records and accepts empty batches", () => {
  const g = new BufferGeometry({ positions: new Float32Array(0) }),
    m = [new UnlitMaterial(), new UnlitMaterial()];
  const shear = [1, 0.3, 0.7, 0, 0, 1, 0.4, 0, 0, 0, 1, 0, 0, 0, 0, 1],
    data = Float32Array.from([...shear, ...Array(16).fill(NaN)]);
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
