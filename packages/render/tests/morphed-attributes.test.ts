import { BufferGeometry } from "@fourjs/geometry";
import { StandardMaterial, UnlitMaterial } from "@fourjs/materials";
import { Bone, MorphWeights, Skeleton } from "@fourjs/scene";
import * as three from "three";
import { computeMorphedAttributes as reference } from "three/addons/utils/BufferGeometryUtils.js";
import { expect, it } from "vitest";
import { Mesh, computeMorphedAttributes } from "../src/index.js";

it("matches r187 active absolute morph and rotated joint poses while rendering on the GPU", () => {
  const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
  const normals = new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]);
  const normals1 = new Float32Array([1, 0, 0, 1, 0, 0, 1, 0, 0]);
  const positions1 = Float32Array.from(
    positions,
    (x, i) => x + (i % 3 === 0 ? 2 : 0),
  );
  const joints = new Uint16Array(12),
    weights = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]);
  const bind = new BufferGeometry({
    positions,
    normals,
    positions1,
    normals1,
    joints,
    weights,
  });
  const mesh = new Mesh(bind, new UnlitMaterial()),
    bone = new Bone();
  mesh.skeleton = new Skeleton([bone]);
  mesh.addComponent(new MorphWeights(1));
  mesh.morphTargetWeights![0] = 1;
  const rotation = Math.PI / 3;
  bone.transform.rotation.z = Math.sin(rotation / 2);
  bone.transform.rotation.w = Math.cos(rotation / 2);
  const geometry = new three.BufferGeometry();
  for (const [name, data, size] of [
    ["position", positions, 3],
    ["normal", normals, 3],
    ["skinIndex", joints, 4],
    ["skinWeight", weights, 4],
  ] as const)
    geometry.setAttribute(name, new three.BufferAttribute(data, size));
  geometry.morphAttributes.position = [
    new three.BufferAttribute(positions1, 3),
  ];
  geometry.morphAttributes.normal = [new three.BufferAttribute(normals1, 3)];
  const oracle = new three.SkinnedMesh(geometry, new three.MeshBasicMaterial()),
    joint = new three.Bone();
  oracle.add(joint);
  oracle.bind(new three.Skeleton([joint]));
  oracle.morphTargetInfluences![0] = 1;
  joint.rotation.z = rotation;
  oracle.updateMatrixWorld(true);
  const expected = reference(oracle) as {
      morphedPositionAttribute: three.BufferAttribute;
      morphedNormalAttribute: three.BufferAttribute;
    },
    snapshot = computeMorphedAttributes(mesh);
  expect(snapshot.positionAttribute).toBe(positions);
  expect(snapshot.normalAttribute).toBe(normals);
  for (let i = 0; i < 9; i++) {
    expect(snapshot.morphedPositionAttribute[i]).toBeCloseTo(
      expected.morphedPositionAttribute.array[i],
      5,
    );
    expect(snapshot.morphedNormalAttribute![i]).toBeCloseTo(
      expected.morphedNormalAttribute.array[i],
      5,
    );
  }
  mesh.morphTargetWeights![0] = 0.5;
  const saved = snapshot.morphedPositionAttribute.slice();
  expect(computeMorphedAttributes(mesh).morphedPositionAttribute).not.toEqual(
    saved,
  );
  expect(snapshot.morphedPositionAttribute).toEqual(saved);
  expect(mesh.geometry).toBe(bind);
  mesh.dispose();
});

it("retains standalone morphs when a skeleton lacks geometry joint streams", () => {
  const bind = new BufferGeometry({
    positions: new Float32Array(9),
    positions1: new Float32Array(9).fill(2),
  });
  const mesh = new Mesh(bind, new StandardMaterial());
  mesh.skeleton = new Skeleton([new Bone()]);
  mesh.addComponent(new MorphWeights(1));
  mesh.morphTargetWeights![0] = 0.5;
  expect(mesh.geometry.positions).toEqual(new Float32Array(9).fill(1));
  const sampled = computeMorphedAttributes(mesh);
  expect(sampled.morphedNormalAttribute).toBeUndefined();
  expect(sampled.morphedPositionAttribute).toEqual(mesh.geometry.positions);
  mesh.dispose();
});
