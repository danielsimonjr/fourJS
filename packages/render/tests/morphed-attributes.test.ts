import { BufferGeometry } from "@fourjs/geometry";
import { StandardMaterial, UnlitMaterial } from "@fourjs/materials";
import { Bone, MorphWeights, Skeleton } from "@fourjs/scene";
import { expect, it } from "vitest";
import { Mesh, computeMorphedAttributes } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

interface MorphedStreams {
  positions: Float32Array;
  normals: Float32Array;
}

it("matches recorded r187 active absolute morph and rotated joint poses while rendering on the GPU", () => {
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
  const expected = reference<MorphedStreams>("morphed and rotated joint"),
    snapshot = computeMorphedAttributes(mesh);
  expect(snapshot.positionAttribute).toBe(positions);
  expect(snapshot.normalAttribute).toBe(normals);
  for (let i = 0; i < 9; i++) {
    expect(snapshot.morphedPositionAttribute[i]).toBeCloseTo(
      expected.positions[i],
      5,
    );
    expect(snapshot.morphedNormalAttribute![i]).toBeCloseTo(
      expected.normals[i],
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

it.each([false, true])(
  "matches recorded r187 scoped pose streams with indexed=%s",
  (indexed) => {
    const positions = Float32Array.from({ length: 36 }, (_, i) => i + 1);
    const normals = Float32Array.from(positions, (_, i) => Number(i % 3 === 2));
    const target = Float32Array.from(positions, (x) => x + 4);
    const indices = indexed
      ? Uint16Array.from({ length: 12 }, (_, i) => (i * 5) % 12)
      : undefined;
    const native = new BufferGeometry({
      positions,
      normals,
      positions1: target,
      indices,
    });
    native.setDrawRange(3, 9);
    native.addGroup(0, 6, 0);
    native.addGroup(3, 3, 0);
    native.addGroup(9, 3, 0);
    for (const grouped of [true, false]) {
      const material = new StandardMaterial();
      const mesh = new Mesh(native, grouped ? [material] : material);
      mesh.addComponent(new MorphWeights(1));
      mesh.morphTargetWeights![0] = 0.5;
      const expected = reference<MorphedStreams>(
        `drawn pose, indexed ${indexed}, grouped ${grouped}`,
      );
      const actual = computeMorphedAttributes(mesh, "drawn");
      expect(actual.morphedPositionAttribute).toEqual(expected.positions);
      expect(actual.morphedNormalAttribute).toEqual(expected.normals);
      mesh.dispose();
    }
  },
);

it("skips absent material slots and incomplete primitives without authored normals", () => {
  const geometry = new BufferGeometry({
    positions: new Float32Array(9).fill(1),
  });
  geometry.addGroup(0, 3, 1);
  geometry.addGroup(0, 2, 0);
  const mesh = new Mesh(geometry, [new UnlitMaterial()]);
  expect(
    computeMorphedAttributes(mesh, "drawn").morphedPositionAttribute,
  ).toEqual(new Float32Array(9));
  geometry.addGroup(0, 3);
  const pose = computeMorphedAttributes(mesh, "drawn");
  expect(pose.morphedPositionAttribute).toEqual(geometry.positions);
  expect(pose.morphedNormalAttribute).toBeUndefined();
  mesh.dispose();
});
