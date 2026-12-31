import { expect, it, vi } from "vitest";
import { GLTFExporter } from "../src/compat/addons/exporters/GLTFExporter.js";
import { GLTFLoader } from "../src/compat/addons/loaders/GLTFLoader.js";
import * as F from "../src/compat/three.js";

function model() {
  const geometry = new F.BufferGeometry()
    .setAttribute(
      "position",
      new F.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3),
    )
    .setAttribute(
      "skinIndex",
      new F.Uint16BufferAttribute([0, 1, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4),
    )
    .setAttribute(
      "skinWeight",
      new F.Float32BufferAttribute(
        [0.25, 0.75, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
        4,
      ),
    );
  const mesh = new F.SkinnedMesh(geometry, new F.MeshStandardMaterial());
  mesh.name = "surface";
  mesh.position.set(3, -1, 0);
  mesh.scale.set(2, 3, 1);
  const arm = new F.Bone(),
    tip = new F.Bone();
  arm.name = "arm";
  arm.position.set(1, 3, 0.25);
  tip.name = "tip";
  tip.position.y = 2;
  arm.add(tip);
  const scene = new F.Scene().add(mesh, arm);
  mesh.bind(new F.Skeleton([arm, tip]));
  // Deliberately save away from the rest pose.
  tip.position.z = 0.25;
  const clip = new F.AnimationClip("Bend", 1, [
    new F.VectorKeyframeTrack("tip.position", [0, 1], [0, 2, 0.25, 0, 2, 2.25]),
    new F.QuaternionKeyframeTrack(
      "arm.quaternion",
      [0, 1],
      [0, 0, 0, 1, 0, 0, Math.SQRT1_2, Math.SQRT1_2],
    ),
  ]);
  const dispose = () => {
    mesh.dispose();
    mesh.geometry.dispose();
    mesh.material.dispose();
    mesh.skeleton.dispose();
  };
  return { mesh, scene, clip, dispose };
}

async function exportedSkin() {
  const original = model();
  try {
    return await new GLTFExporter().parseAsync(original.scene);
  } finally {
    original.dispose();
  }
}

function expectPose(actual, source) {
  actual.syncResources();
  source.syncResources();
  const posed = actual.native.geometry.positions;
  source.native.geometry.positions.forEach((value, i) =>
    expect(posed[i]).toBeCloseTo(value, 5),
  );
}

it.each([false, true])(
  "retains posed vertices and animated joints through skinned glTF load and re-export (binary %s)",
  async (binary) => {
    const original = model();
    const loader = new GLTFLoader();
    const exporter = new GLTFExporter();
    const bytes = await exporter.parseAsync(original.scene, {
      binary,
      animations: [original.clip],
    });
    const result = await loader.parseAsync(bytes);
    const mesh = result.scene.getObjectByName("surface");
    const arm = result.scene.getObjectByName("arm");
    const tip = result.scene.getObjectByName("tip");
    expect(arm).toBeInstanceOf(F.Bone);
    expect(tip.parent).toBe(arm);
    expect(mesh).toBeInstanceOf(F.SkinnedMesh);
    expect(mesh.frustumCulled).toBe(false);
    expect(mesh.skeleton.bones).toEqual([arm, tip]);
    expect(mesh.bindMatrix).toEqual(new F.Matrix4());
    expect(mesh.geometry.getAttribute("skinIndex").array).toBeInstanceOf(
      Uint16Array,
    );
    expect(mesh.geometry.getAttribute("skinWeight").getY(0)).toBe(0.75);
    expectPose(mesh, original.mesh);
    expect(mesh.native.geometry.positions[2]).toBe(0.1875);
    expect(result.animations[0].tracks.map((t) => t.name)).toEqual([
      tip.uuid + ".position",
      arm.uuid + ".quaternion",
    ]);
    const mixers = [
      [original.scene, original.clip],
      [result.scene, result.animations[0]],
    ].map(([scene, clip]) => {
      const mixer = new F.AnimationMixer(scene);
      mixer.clipAction(clip).play();
      mixer.update(0.5);
      return mixer;
    });
    expect(tip.position.z).toBeCloseTo(1.25);
    expect(arm.quaternion.z).toBeCloseTo(Math.sin(Math.PI / 8));
    expectPose(mesh, original.mesh);
    const exported = await exporter.parseAsync(result.scene, {
      binary: !binary,
      animations: result.animations,
    });
    const restored = await loader.parseAsync(exported);
    expectPose(restored.scene.getObjectByName("surface"), mesh);
    expect(restored.animations).toHaveLength(1);
    for (const mixer of mixers) mixer.stopAllAction();
    restored.dispose();
    result.dispose();
    original.dispose();
  },
);

it("shares resource streams across scene copies but updates and disposes each palette independently", async () => {
  const input = await exportedSkin();
  input.nodes.push({ ...input.nodes[0], name: "other" });
  input.scenes[0].nodes.push(input.nodes.length - 1);
  input.scenes.push(structuredClone(input.scenes[0]));
  input.scene = 1;
  const result = await new GLTFLoader().parseAsync(input);
  expect(result.scene).toBe(result.scenes[1]);
  const [a, b] = result.scenes.map((group) => group.getObjectByName("surface"));
  const other = result.scene.getObjectByName("other");
  expect(b.skeleton).toBe(other.skeleton);
  expect(a.geometry).toBe(b.geometry);
  expect(b.geometry).toBe(other.geometry);
  expect(a.material).toBe(other.material);
  expect(a.skeleton).not.toBe(b.skeleton);
  expect(a.skeleton.bones[1]).not.toBe(b.skeleton.bones[1]);
  b.skeleton.bones[1].position.z = 3;
  expect(b.native.geometry.positions[2]).toBe(2.25);
  expect(other.native.geometry.positions[2]).toBe(2.25);
  expect(a.native.geometry.positions[2]).toBe(0.1875);
  const texture = b.skeleton.computeBoneTexture().boneTexture;
  const pose = b.native.geometry;
  const dispose = [
    a.geometry,
    b.material,
    a.skeleton,
    b.skeleton,
    a,
    b,
    other,
  ].map((resource) => vi.spyOn(resource, "dispose"));
  result.dispose();
  result.dispose();
  for (const spy of dispose) expect(spy).toHaveBeenCalledOnce();
  expect(texture.native.disposed).toBe(true);
  expect(pose.disposed).toBe(true);
});

it("retains multiple skinned primitives parented to a joint and missing inverse binds as identity", async () => {
  const input = await exportedSkin();
  delete input.skins[0].inverseBindMatrices;
  input.meshes[0].primitives.push(
    structuredClone(input.meshes[0].primitives[0]),
  );
  const joint = input.nodes[input.skins[0].joints[0]];
  joint.mesh = 0;
  joint.skin = 0;
  const result = await new GLTFLoader().parseAsync(input);
  const arm = result.scene.getObjectByName("arm");
  const [a, b] = arm.children;
  expect(arm.isBone).toBe(true);
  expect(a.isSkinnedMesh).toBe(true);
  expect(b.skeleton).toBe(a.skeleton);
  const first = result.scene.getObjectByName("surface").children[0];
  expect(first.skeleton).toBe(a.skeleton);
  expect(first.geometry).toBe(a.geometry);
  for (const inverse of a.skeleton.boneInverses)
    expect(inverse).toEqual(new F.Matrix4());
  result.dispose();
});

it("rejects missing joint streams and out-of-scene joints without exposing partially bound objects", async () => {
  const input = await exportedSkin();
  const loader = new GLTFLoader();
  const incomplete = structuredClone(input);
  const attributes = incomplete.meshes[0].primitives[0].attributes;
  delete attributes.JOINTS_0;
  delete attributes.WEIGHTS_0;
  await expect(loader.parseAsync(incomplete)).rejects.toThrow(/JOINTS_0/);
  input.scenes = [{ nodes: [0] }, { nodes: [1] }];
  const release = vi.spyOn(F.SkinnedMesh.prototype, "dispose");
  try {
    await expect(loader.parseAsync(input)).rejects.toThrow(/outside.*scene/);
    expect(release).toHaveBeenCalledOnce();
  } finally {
    release.mockRestore();
  }
});

it("rejects sharing the same joint nodes with an unrelated scene", async () => {
  const input = await exportedSkin();
  input.nodes.push({ ...input.nodes[0], name: "orphan" });
  input.scenes.push({ nodes: [input.nodes.length - 1] });
  await expect(new GLTFLoader().parseAsync(input)).rejects.toThrow(
    /different scenes/,
  );
});
