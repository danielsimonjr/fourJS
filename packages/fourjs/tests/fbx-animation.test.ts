import { Vector3 } from "@fourjs/math";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { AnimationMixer } from "@fourjs/animation";
import { createFbxLoader } from "@fourjs/assets";
import { resolveWorldTransform } from "@fourjs/scene";
import { instantiateFbx } from "../src/fbx.js";
const fixture = new URL("../../assets/tests/fixtures/fbx/", import.meta.url);
it("plays the original compressed binary rotation take against r187 world matrices", async () => {
  const bytes = new Uint8Array(
    readFileSync(new URL("RotationTest.fbx", fixture)),
  );
  const asset = await createFbxLoader().load(
    new Response(bytes),
    "RotationTest.fbx",
  );
  const instance = instantiateFbx(asset);
  expect(instance.clips[0].name).toBe("Cube|CubeAction");
  const mixer = new AnimationMixer(instance.animationTarget).play(
    instance.clips[0],
  );
  const rows = JSON.parse(
    readFileSync(new URL("animated-world.json", fixture), "utf8"),
  ) as { time: number; id: string; world: number[] }[];
  for (const { time, id, world } of rows) {
    mixer.seek(time);
    const actual = resolveWorldTransform(instance.models.get(id)!).elements;
    world.forEach((v, i) => expect(actual[i]).toBeCloseTo(v, 4));
  }
  instance.dispose();
});

it("animates sparse axes, full Euler turns and instance-local blend shape percentages", async () => {
  const bytes = new Uint8Array(
    readFileSync(new URL("morph_test.fbx", fixture)),
  );
  const asset = await createFbxLoader().load(new Response(bytes), "morph.fbx");
  const mesh = asset.meshes[0],
    channel = asset.morphChannels!.get(mesh.id)![0],
    model = asset.models.find((m) => m.meshIds.includes(mesh.id))!;
  const curve = (times: number[], values: number[]) => ({
    times: Float64Array.from(times),
    values: Float32Array.from(values),
  });
  const instance = instantiateFbx({
    ...asset,
    animations: [
      {
        id: "take",
        name: "",
        tracks: [
          {
            kind: "morph",
            target: channel.id,
            axes: [curve([0, 1], [0, 100])],
          },
          {
            kind: "position",
            target: model.id,
            axes: [curve([0, 1], [4, 8]), curve([0.5, 1], [9, 8])],
          },
          {
            kind: "rotation",
            target: model.id,
            axes: [curve([0, 1], [0, 360]), curve([0.5, 1], [0, 0])],
          },
          { kind: "scale", target: "missing", axes: [] },
          { kind: "morph", target: "missing", axes: [] },
        ],
      },
    ],
  });
  const m = new AnimationMixer(instance.animationTarget).play(
    instance.clips[0],
  );
  m.seek(0.5);
  expect(instance.meshes[0].morphTargetWeights![0]).toBeCloseTo(0.5);
  expect(instance.animationTarget.morphs[0].value).toBeCloseTo(0.5);
  const node = instance.models.get(model.id)!;
  expect(node.transform.position.x).toBe(4);
  expect(node.transform.position.y).toBe(9);
  expect(Math.abs(node.transform.rotation.x)).toBeCloseTo(1);
  m.seek(0.75);
  expect(instance.meshes[0].morphTargetWeights![0]).toBeCloseTo(0.75);
  instance.dispose();
  expect(() =>
    instantiateFbx({
      ...asset,
      animations: [
        {
          id: "over",
          name: "over",
          tracks: [
            {
              kind: "rotation",
              target: model.id,
              axes: [curve([0, 1], [0, 1e8])],
            },
          ],
        },
      ],
    }),
  ).toThrow(/subdivision/);
});

it("deforms a real binary skinned vertex as the 45-track take advances", async () => {
  const file = new URL("animation_with_skeleton.fbx", fixture);
  const asset = await createFbxLoader().load(
    new Response(new Uint8Array(readFileSync(file))),
    "rig.fbx",
  );
  const instance = instantiateFbx(asset),
    mesh = instance.meshes.find((m) => m.skeleton)!;
  expect(instance.clips[0].tracks).toHaveLength(45);
  const mixer = new AnimationMixer(instance.animationTarget).play(
    instance.clips[0],
  );
  const rest = new Vector3(-16.669551849365234, 0, -0.9166667461395264);
  const vertices = mesh.bindGeometry.positions,
    point = new Vector3();
  let offset = 0;
  for (; offset < vertices.length; offset += 3)
    if (point.fromArray(vertices, offset).equalsApprox(rest, 1e-5)) break;
  expect(offset).toBeLessThan(vertices.length);
  // World-space positions sampled from r187 FBXLoader, AnimationMixer and SkinnedMesh.applyBoneTransform.
  for (const [t, x, y, z] of [
    [0, -2104.557446, -91.66688, 0.001516],
    [0.208333328, -2097.118793, -122.538726, 0.001511],
    [0.416666657, -2073.017944, -162.406059, 0.001514],
    [0.624999985, -2068.790321, -166.935926, 0.00153],
  ]) {
    mixer.seek(t);
    point
      .fromArray(mesh.geometry.positions, offset)
      .applyMatrix4(resolveWorldTransform(mesh));
    expect(point.equalsApprox(new Vector3(x, y, z), 0.0002)).toBe(true);
  }
  instance.dispose();
});

it("binds shared morph channels once per model and drives every geometry occurrence", async () => {
  const bytes = new Uint8Array(
    readFileSync(new URL("morph_test.fbx", fixture)),
  );
  const asset = await createFbxLoader().load(new Response(bytes), "shapes.fbx");
  const mesh = asset.meshes[0],
    channel = asset.morphChannels!.get(mesh.id)![0],
    model = asset.models.find((m) => m.meshIds.includes(mesh.id))!;
  const models = [
    { ...model, meshIds: [mesh.id, mesh.id], parentId: null },
    { ...model, id: "copy", meshIds: [mesh.id], parentId: null },
  ];
  const curve = {
    times: Float64Array.of(0, 1),
    values: Float32Array.of(0, 100),
  };
  const shared = { ...asset, models };
  const out = instantiateFbx({
    ...shared,
    animations: [
      {
        id: "1",
        name: "take",
        tracks: [
          { kind: "morph", target: channel.id, axes: [curve] },
          { kind: "rotation", target: "copy", axes: [undefined, curve] },
        ],
      },
    ],
  });
  expect(out.animationTarget.morphs).toHaveLength(2);
  new AnimationMixer(out.animationTarget).play(out.clips[0]).seek(0.5);
  expect(out.meshes).toHaveLength(3);
  for (const m of out.meshes) expect(m.morphTargetWeights![0]).toBeCloseTo(0.5);
  out.dispose();
  const legacy = { ...shared };
  delete legacy.animations;
  const ordinary = instantiateFbx(legacy);
  expect(ordinary.clips).toEqual([]);
  ordinary.dispose();
});
it("rejects broken skeleton bindings before publishing an animated instance", async () => {
  const bytes = new Uint8Array(
    readFileSync(new URL("animation_with_skeleton.fbx", fixture)),
  );
  const asset = await createFbxLoader().load(new Response(bytes), "rig.fbx");
  const [id, skin] = [...asset.skins!][0];
  expect(() =>
    instantiateFbx({
      ...asset,
      skins: new Map([
        [id, { ...skin, bones: skin.bones.map(() => "missing") }],
      ]),
    }),
  ).toThrow(/Missing FBX skeleton bone/);
  expect(() =>
    instantiateFbx({
      ...asset,
      skins: new Map([
        [
          id,
          {
            ...skin,
            transformLinks: skin.transformLinks.map(() => new Float64Array(16)),
          },
        ],
      ]),
    }),
  ).toThrow(/Singular FBX cluster/);
});
