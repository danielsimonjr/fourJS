import { expect, it, vi } from "vitest";
import { Group } from "@fourjs/scene";
import { Vector3 } from "@fourjs/math";
import {
  AnimationMixer,
  vector3Adapter,
  AnimationActionMixer,
  AnimationClip,
  AnimationGroupMask,
  AnimationGroupMaskMode,
  AnimationTargetGroup,
  AnimationTrack,
  createBinding,
  numberAdapter,
} from "../src/index.js";

it("distinguishes name membership from retention and the group bypass", () => {
  const names = ["Arm", "Arm"];
  const mask = new AnimationGroupMask(names);
  names.push("Leg");
  expect(mask.hasTarget("Leg")).toBe(false);
  expect(mask.retainsTarget("Arm")).toBe(true);
  expect(mask.retainsTarget("arm")).toBe(false);
  mask.addTargetName(["Leg", "Hand"]);
  mask.addTargetName("Foot");
  mask.removeTargetName("Hand");
  mask.removeTargetName(["Arm", "Absent"]);
  mask.mode = AnimationGroupMaskMode.Exclude;
  mask.disabled = true;
  expect(mask.hasTarget("Leg")).toBe(true);
  expect(mask.retainsTarget("Leg")).toBe(false);
  expect(mask.retainsTarget("Foot")).toBe(false);
  expect(mask.retainsTarget("Arm")).toBe(true);
  expect(mask.retainsTarget("Hand")).toBe(true);
});

it("synchronizes shared masks per group, including duplicate, renamed and unnamed targets", () => {
  const a = { name: "A", x: 1 },
    b = { name: "A", x: 2 },
    c = { x: 3 };
  const first = new AnimationTargetGroup(a, b, c);
  const second = new AnimationTargetGroup(a, c);
  const mask = new AnimationGroupMask();
  first.mask = second.mask = mask;
  const binding = createBinding(first, "x");
  expect(first.size).toBe(0);
  mask.addTargetName("A");
  first.syncWithMask();
  expect(second.size).toBe(0);
  binding.set(7);
  expect([a.x, b.x, c.x]).toEqual([7, 7, 3]);
  b.name = "B";
  mask.mode = AnimationGroupMaskMode.Exclude;
  first.syncWithMask();
  binding.set(9);
  expect([a.x, b.x, c.x]).toEqual([7, 9, 9]);
  second.syncWithMask();
  expect(second.size).toBe(1);
  mask.disabled = true;
  first.syncWithMask();
  first.removeUnmaskedAnimations();
  expect(first.size).toBe(3);
  expect(binding.get()).toBe(7);
});

it("keeps manual removal separate from masking and prunes suppressed targets permanently", () => {
  const a = { name: "A", x: 1 },
    b = { name: "B", x: 2 },
    c = { name: "C", x: 3 };
  const group = new AnimationTargetGroup(a);
  group.removeUnmaskedAnimations();
  group.mask = new AnimationGroupMask(["A"]);
  group.add(b, c, b).remove(c);
  group.removeUnmaskedAnimations();
  expect(group.cachedSize).toBe(2);
  group.mask = null;
  expect(group.size).toBe(1);
  group.add(c);
  createBinding(group, "x").set(8);
  expect([a.x, b.x, c.x]).toEqual([8, 2, 8]);
});

it("changes only affected writer claims and restores each newly acquired pose", () => {
  const a = { name: "A", x: 1 },
    b = { name: "B", x: 2 };
  const group = new AnimationTargetGroup(a, b);
  const mask = new AnimationGroupMask(["A"]);
  group.mask = mask;
  const track = new AnimationTrack({
    path: "x",
    times: [0, 1],
    values: [0, 20],
    adapter: numberAdapter,
  });
  const sample = vi.spyOn(track, "sample");
  const clip = new AnimationClip({ name: "pose", tracks: [track] });
  const mixer = new AnimationActionMixer(group);
  mixer.action(clip).play();
  mixer.advance(0.25);
  expect([a.x, b.x]).toEqual([5, 2]);
  mask.addTargetName("B");
  group.syncWithMask();
  sample.mockClear();
  mixer.advance(0.25);
  expect(sample).toHaveBeenCalledOnce();
  expect([a.x, b.x]).toEqual([10, 10]);
  mask.removeTargetName("B");
  group.syncWithMask();
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    const other = new AnimationActionMixer(b);
    other.action(clip).play();
    other.advance(0.1);
    mixer.advance(0.25);
    expect([a.x, b.x]).toEqual([15, 2]);
    other.stopAll();
    expect(warn).not.toHaveBeenCalled();
  } finally {
    warn.mockRestore();
  }
  b.x = 12;
  group.mask = null;
  mixer.advance(0.125);
  expect([a.x, b.x]).toEqual([17.5, 17.5]);
  mixer.stopAll();
  expect([a.x, b.x]).toEqual([1, 12]);
});

it("releases shared scene transforms on removal, stop and completion without changing authority", () => {
  const arm = new Group(),
    hand = new Group();
  arm.name = "arm";
  hand.name = "hand";
  arm.transformAuthority = hand.transformAuthority = "animation";
  const group = new AnimationTargetGroup(arm, hand);
  const alternate = new AnimationTargetGroup(hand);
  const clip = new AnimationClip({
    name: "move",
    tracks: [
      new AnimationTrack({
        path: "transform.position",
        times: [0, 1],
        values: [new Vector3(), new Vector3(8, 0, 0)],
        adapter: vector3Adapter,
      }),
    ],
  });
  const mask = new AnimationGroupMask(["arm", "hand"]);
  group.mask = mask;
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    const mixer = new AnimationMixer(group).play(clip);
    mixer.advance(0.25);
    mask.removeTargetName("hand");
    group.mask = mask;
    expect(group.size).toBe(2);
    group.syncWithMask();
    group.removeUnmaskedAnimations();
    expect(group.cachedSize).toBe(1);
    const other = new AnimationMixer(alternate).play(clip);
    other.advance(0.5);
    mixer.advance(0.75);
    expect(mixer.finished).toBe(true);
    expect([arm.position.x, hand.position.x]).toEqual([8, 4]);
    other.stop();
    const replacement = new AnimationMixer(
      new AnimationTargetGroup(arm, hand),
    ).play(clip);
    replacement.advance(0.125);
    expect([arm.position.x, hand.position.x]).toEqual([1, 1]);
    replacement.stop();
    expect([arm.transformAuthority, hand.transformAuthority]).toEqual([
      "animation",
      "animation",
    ]);
    expect(warn).not.toHaveBeenCalled();
  } finally {
    warn.mockRestore();
  }
});
