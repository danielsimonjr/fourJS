import { it, expect } from "vitest";
import { PropertyMixer as Reference } from "three";
import { Quaternion, Vector3 } from "@fourjs/math";
import {
  PropertySampleMixer,
  createBinding,
  numberAdapter,
  booleanAdapter,
  vector3Adapter,
  discreteAdapter,
  quaternionAdapter,
  colorAdapter,
} from "../src/index.ts";
it("matches r187 manual accumulation, additive composition, baselines and redundant-write suppression", () => {
  const q = (axis, t) => new Quaternion().setFromAxisAngle(axis, t);
  for (const [type, initial, samples, adapter] of [
    ["number", 3, [10, 20, 4], numberAdapter],
    ["bool", true, [false, true, false], booleanAdapter],
    ["string", "a", ["b", "c", "d"], discreteAdapter],
    [
      "vector",
      new Vector3(1, 2, 3),
      [new Vector3(3, 4, 2), new Vector3(8, 1, 3), new Vector3(-2, 1, 0)],
      vector3Adapter,
    ],
    [
      "vector",
      [0.5, 1, 3, 0.4],
      [
        [2, 0, 1, 2],
        [-1, 3, 2, 0],
        [4, 1, 0, 1],
      ],
      colorAdapter,
    ],
    [
      "quaternion",
      new Quaternion(),
      [
        q(new Vector3(1, 0, 0), 0.7),
        q(new Vector3(0, 1, 0), 1.2),
        q(new Vector3(0, 0, 1), -0.3),
      ],
      quaternionAdapter,
    ],
  ]) {
    const target = { v: adapter.clone(initial) },
      binding = createBinding(target, "v", adapter);
    let nativeWrites = 0;
    const native = new PropertySampleMixer({
      ...binding,
      set: (v) => {
        nativeWrites++;
        binding.set(v);
      },
    });
    const array = (v) =>
      Array.isArray(v) ? [...v] : typeof v === "object" ? v.toArray([]) : [v];
    let pose = array(initial),
      writes = 0,
      frame = 0;
    const reference = new Reference(
      {
        getValue: (buf, offset) =>
          pose.forEach((v, i) => (buf[offset + i] = v)),
        setValue: (buf, offset) => {
          writes++;
          pose = Array.from(buf.slice(offset, offset + pose.length));
        },
      },
      type,
      pose.length,
    );
    reference.saveOriginalState();
    native.saveOriginalState();
    const add = (value, weight, additive) => {
      array(value).forEach((n, i) => (reference.buffer[i] = n));
      if (additive) {
        native.accumulateAdditive(value, weight);
        reference.accumulateAdditive(weight);
      } else {
        native.accumulate(value, weight);
        reference.accumulate(frame % 2, weight);
      }
    };
    const check = () =>
      array(target.v).forEach((v, i) =>
        typeof v === "number"
          ? expect(v).toBeCloseTo(pose[i], 11)
          : expect(v).toBe(pose[i]),
      );
    const apply = () => {
      native.apply();
      reference.apply(frame++ % 2);
      check();
    };
    native.accumulate(samples[0], 0);
    native.accumulateAdditive(samples[0], 0);
    apply();
    for (let i = 0; i < 2; i++) {
      add(samples[0], 0.25, false);
      add(samples[1], 0.45, false);
      add(samples[2], 0.7, true);
      add(samples[0], 0.3, true);
      apply();
    }
    expect(nativeWrites).toBe(writes);
    add(samples[1], 1.2, false);
    apply();
    reference.restoreOriginalState();
    native.restoreOriginalState();
    check();
    expect(nativeWrites).toBe(writes);
  }
});
it("restores members through a composite restorer", () => {
  let restored = false;
  const mixer = new PropertySampleMixer({
    ...createBinding({ x: 2 }, "x"),
    restore: () => {
      restored = true;
    },
  });
  mixer.restoreOriginalState();
  expect(restored).toBe(true);
});

it("applies weighted discrete additive actions after normal selection", async () => {
  const { AnimationActionMixer, AnimationTrack, AnimationClip } =
    await import("../src/index.ts");
  const t = { enabled: false },
    m = new AnimationActionMixer(t);
  const clip = (value) =>
    new AnimationClip({
      name: "b",
      duration: 2,
      tracks: [
        new AnimationTrack({
          path: "enabled",
          adapter: booleanAdapter,
          times: [0],
          values: [value],
          interpolation: "step",
        }),
      ],
    });
  m.action(clip(true)).play();
  const a = m.action(clip(true), "additive").setWeight(0.25).play();
  m.advance(0);
  expect(t.enabled).toBe(false);
  a.setWeight(0.5);
  m.advance(0);
  expect(t.enabled).toBe(true);
});
