import { readFile } from "node:fs/promises";
import { expect, it } from "vitest";
import { AnimationMixer } from "@fourjs/animation";
import { createBvhLoader } from "@fourjs/assets";
import { Group } from "@fourjs/scene";
import { instantiateBvh } from "fourJS";

it("plays r187 pirouette poses through the native skeleton mixer", async () => {
  const source = await readFile(
    new URL("../fixtures/bvh/pirouette-three-frames.bvh", import.meta.url),
    "utf8",
  );
  const asset = await createBvhLoader().load(
    new Response(source),
    "pirouette.bvh",
  );
  const { root, skeleton, clip } = instantiateBvh(asset);
  expect(skeleton.bones).toHaveLength(57);
  expect(clip.tracks).toHaveLength(86);
  expect(clip.duration).toBeCloseTo(0.01666666, 10);
  const group = new Group();
  group.add(root);
  skeleton.update(group);
  for (let i = 0; i < skeleton.jointMatrices.length; i++)
    expect(skeleton.jointMatrices[i]).toBeCloseTo(
      (i % 16) % 5 === 0 ? 1 : 0,
      4,
    );
  const hand = skeleton.bones.find((b) => b.name === "lHand")!;
  expect(hand.parent?.name).toBe("lForeArm");
  const mixer = new AnimationMixer(skeleton);
  mixer.play(clip).seek(0.012499995);
  for (const [actual, expected] of [
    [
      root.transform.position.toArray(),
      [13.57680035, 82.49530029, 145.6914978],
    ],
    [
      root.transform.rotation.toArray(),
      [0.06650147, -0.85715193, 0.15020652, 0.48816612],
    ],
    [hand.transform.position.toArray(), [22.58790016, 0.77320898, 7.07136011]],
    [
      hand.transform.rotation.toArray(),
      [0.19278471, -0.02545126, -0.00641706, 0.98088998],
    ],
  ])
    actual.forEach((value, i) => expect(value).toBeCloseTo(expected[i], 5));
  expect(instantiateBvh(asset).root.transform.position.toArray()).toEqual([
    0, 0, 0,
  ]);
});
