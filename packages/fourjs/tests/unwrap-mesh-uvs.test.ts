import { BufferGeometry } from "@fourjs/geometry";
import { StandardMaterial } from "@fourjs/materials";
import { Mesh } from "@fourjs/render";
import { Bone, Group, MorphWeights, Skeleton } from "@fourjs/scene";
import { expect, it } from "vitest";
import { unwrapMeshUVs } from "../src/unwrap-mesh-uvs.js";

it("unwraps current skin and morph poses in world space while retaining bind positions", () => {
  const positions = new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]);
  const posed = positions.map((v, i) => (i % 3 === 0 ? 2 * v : v));
  const geometry = new BufferGeometry({
    positions,
    positions1: posed,
    joints: new Uint16Array(16),
    weights: Float32Array.from({ length: 16 }, (_, i) => (i % 4 === 0 ? 1 : 0)),
    indices: new Uint16Array([0, 1, 2, 0, 2, 3]),
  });
  const root = new Group(),
    bone = new Bone(),
    material = new StandardMaterial();
  const skinned = new Mesh(geometry, material),
    morphed = new Mesh(geometry, material);
  root.transform.scale.set(2, 2, 2);
  bone.transform.scale.set(3, 1, 1);
  skinned.skeleton = new Skeleton([bone]);
  skinned.addComponent(new MorphWeights([1]));
  morphed.addComponent(new MorphWeights([1]));
  root.add(skinned, bone, morphed);
  const atlas = unwrapMeshUVs(root, {
    resolution: 128,
    padding: 1,
    texelsPerUnit: 5,
  })!;
  function area(mesh: { bindGeometry: BufferGeometry }) {
    const g = mesh.bindGeometry,
      uv = g.uvs1!,
      indices = g.indices!;
    let sum = 0;
    for (let i = 0; i < indices.length; i += 3) {
      const [a, b, c] = [indices[i], indices[i + 1], indices[i + 2]].map(
        (k) => 2 * k,
      );
      sum +=
        Math.abs(
          (uv[b] - uv[a]) * (uv[c + 1] - uv[a + 1]) -
            (uv[b + 1] - uv[a + 1]) * (uv[c] - uv[a]),
        ) / 2;
    }
    return (sum * atlas.resolution ** 2) / atlas.texelsPerUnit ** 2;
  }
  expect(atlas.meshes.map((entry) => entry.mesh)).toEqual([skinned, morphed]);
  expect(area(skinned)).toBeCloseTo(24, 5);
  expect(area(morphed)).toBeCloseTo(8, 5);
  expect(skinned.bindGeometry.positions).toEqual(positions);
  expect(skinned.bindGeometry.positions1).toEqual(posed);
  expect(skinned.bindGeometry.joints).toEqual(geometry.joints);
  expect(geometry.uvs1).toBeUndefined();
  const before = skinned.bindGeometry;
  expect(unwrapMeshUVs(root, { resolution: 8, padding: 3 })).toBeNull();
  expect(skinned.bindGeometry).toBe(before);
});
