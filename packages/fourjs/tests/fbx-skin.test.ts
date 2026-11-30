import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { createFbxLoader } from "@fourjs/assets";
import { Vector3 } from "@fourjs/math";
import { Bone, resolveWorldTransform } from "@fourjs/scene";
import { instantiateFbx } from "../src/fbx.js";

it("matches the r187 FBXLoader bone deformation of an Assimp binary model at rest and after moving a native joint", async () => {
  const file = new URL(
    "../../assets/tests/fixtures/fbx/animation_with_skeleton.fbx",
    import.meta.url,
  );
  const asset = await createFbxLoader().load(
    new Response(new Uint8Array(readFileSync(file))),
    "rig.fbx",
  );
  const instance = instantiateFbx(asset),
    other = instantiateFbx(asset);
  try {
    const mesh = instance.meshes.find((m) => m.skeleton)!;
    expect(mesh.skeleton!.bones).toHaveLength(14);
    const bone = mesh.skeleton!.bones.find((b) => b.name === "Bone.003")!;
    expect(bone).toBeInstanceOf(Bone);
    expect([...instance.models.values()]).toContain(bone);
    const positions = mesh.bindGeometry.positions;
    const reference = new Vector3(
      -16.669551849365234,
      -1.688017392531549e-9,
      -0.9166667461395264,
    );
    let corner = -1;
    for (let i = 0; i < positions.length; i += 3)
      if (new Vector3().fromArray(positions, i).equalsApprox(reference, 1e-5)) {
        corner = i;
        break;
      }
    expect(corner).toBeGreaterThanOrEqual(0);
    const posed = () =>
      new Vector3()
        .fromArray(mesh.geometry.positions, corner)
        .applyMatrix4(resolveWorldTransform(mesh));
    // Recorded with FBXLoader, SkinnedMesh.applyBoneTransform and localToWorld in three@0.187.0.
    expect(
      posed().equalsApprox(
        new Vector3(
          -2068.7903623179564,
          -166.93586370836542,
          0.001423340361981093,
        ),
        0.0001,
      ),
    ).toBe(true);
    bone.position.set(bone.position.x + 0.75, bone.position.y, bone.position.z);
    expect(
      posed().equalsApprox(
        new Vector3(
          -2068.79036914685,
          -231.83293462022232,
          0.0013754120499396792,
        ),
        0.0001,
      ),
    ).toBe(true);
    expect(other.meshes[0].skeleton!.bones).not.toContain(bone);
  } finally {
    instance.dispose();
    other.dispose();
  }
});

it("updates morph and skin deformation across material ranges and preserves bind poses of unclustered bones", async () => {
  const file = new URL(
    "../../assets/tests/fixtures/fbx/morph_test.fbx",
    import.meta.url,
  );
  const asset = await createFbxLoader().load(
    new Response(new Uint8Array(readFileSync(file))),
    "morph.fbx",
  );
  const g = asset.meshes[0],
    geo = g.renderGeometry!,
    model = asset.models.find((m) => m.meshIds.includes(g.id))!;
  geo.materialIndices![0] = 2;
  const c = asset.morphChannels!.get(g.id)![0];
  const position = geo.positions.map((v, i) => v + (i % 3 === 0 ? 2 : 0));
  const channels = [
    { ...c, percent: 0, targets: [{ ...c.targets[0], positions: position }] },
  ];
  const identity = Float64Array.of(
    1,
    0,
    0,
    0,
    0,
    1,
    0,
    0,
    0,
    0,
    1,
    0,
    0,
    0,
    0,
    1,
  );
  const neutral = { vectors: new Map(), inheritType: 0, rotationOrder: 0 };
  const bone = {
    id: "joint",
    name: "joint",
    kind: "LimbNode",
    transform: neutral,
    meshIds: [],
    materialIds: [],
  };
  const aux = { ...bone, id: "aux", name: "aux", parent: bone.id };
  const pose = identity.slice();
  pose[12] = 5;
  const skin = {
    bones: [bone.id],
    transformLinks: [identity],
    joints: new Uint16Array((g.positions.length / 3) * 4),
    weights: Float32Array.from(
      { length: (g.positions.length / 3) * 4 },
      (_, i) => (i % 4 === 0 ? 1 : 0),
    ),
  };
  const out = instantiateFbx({
    ...asset,
    models: [...asset.models, bone, aux],
    bindPoses: new Map([[aux.id, pose]]),
    skins: new Map([[g.id, skin]]),
    morphChannels: new Map([[g.id, channels]]),
  });
  try {
    expect(resolveWorldTransform(out.models.get(aux.id)!).elements[12]).toBe(5);
    expect(out.meshes.length).toBeGreaterThan(1);
    out.setMorphPercent(model.id, c.id, 50);
    for (const mesh of out.meshes) {
      expect(mesh.geometry.positions[0]).toBeCloseTo(
        mesh.bindGeometry.positions[0] + 1,
        4,
      );
      expect(mesh.bindGeometry.weights?.length).toBe(
        mesh.bindGeometry.vertexCount * 4,
      );
    }
    out.models.get(bone.id)!.position.set(0, 0, 3);
    expect(resolveWorldTransform(out.models.get(aux.id)!).elements[14]).toBe(3);
  } finally {
    out.dispose();
  }
});
