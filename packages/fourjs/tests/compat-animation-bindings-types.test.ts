import { expect, expectTypeOf, it } from "vitest";
import {
  AnimationClip,
  AnimationMixer,
  AnimationObjectGroup,
  Group,
  NumberKeyframeTrack,
  PropertyBinding,
  PropertyMixer,
} from "../src/compat/three.js";

it("infers action roots, composite channels and packed buffers from the public entry", () => {
  const root = new Group();
  const group = new AnimationObjectGroup(root);
  const clip = new AnimationClip("Walk", 1, [
    new NumberKeyframeTrack(".position[x]", [0, 1], [0, 8]),
  ]);
  const playback = new AnimationMixer(group);
  const action = playback.clipAction(clip);
  expectTypeOf(action.getRoot()).toEqualTypeOf<AnimationObjectGroup>();
  expectTypeOf(
    playback.clipAction(clip, root).getRoot(),
  ).toEqualTypeOf<Group>();
  const bound = PropertyBinding.create(root, ".position");
  expectTypeOf(bound).toEqualTypeOf<PropertyBinding>();
  const pose = new PropertyMixer(bound, "vector", 3);
  pose.buffer.set([1, 2, 3]);
  pose.accumulate(0, 1);
  pose.apply(0);
  expect(root.position.toArray()).toEqual([1, 2, 3]);
  const composite = PropertyBinding.create(group, ".visible");
  expectTypeOf(composite).toEqualTypeOf<
    InstanceType<typeof PropertyBinding.Composite>
  >();
  const flag = new PropertyMixer(composite, "bool", 1);
  flag.buffer[0] = false;
  const generic: PropertyMixer = flag;
  generic.accumulate(1, 1);
  generic.apply(1);
  expect(root.visible).toBe(false);
  composite.unbind();
  playback.uncacheClip(clip);
  expect(group.stats.bindingsPerObject).toBe(0);
});
