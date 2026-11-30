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
