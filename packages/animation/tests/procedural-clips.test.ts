import { Vector3 } from "@fourjs/math";
import { Vector3 as ThreeVector3 } from "three";
import { AnimationClipCreator } from "three/addons/animation/AnimationClipCreator.js";
import { expect, it, vi } from "vitest";
import { createShakeClip, createPulsationClip } from "../src/index.js";

function sequence() {
  let index = 0;
  return () => ((++index * 17) % 53) / 53;
}

it("reproduces r187 shake and pulsation keys using caller-supplied randomness", () => {
  for (const duration of [0.01, 0.35, 1]) {
    for (const shake of [true, false]) {
      const scale = new ThreeVector3(3, 0, -2);
      const random = vi.spyOn(Math, "random").mockImplementation(sequence());
      let reference;
      try {
        reference = shake
          ? AnimationClipCreator.CreateShakeAnimation(duration, scale)
          : AnimationClipCreator.CreatePulsationAnimation(duration, 3);
      } finally {
        random.mockRestore();
      }
      const actual = shake
        ? createShakeClip(duration, scale, sequence())
        : createPulsationClip(duration, 3, sequence());
      expect(actual.duration).toBe(reference.duration);
      const track = actual.tracks[0],
        expected = reference.tracks[0];
      expect(track.times.length).toBe(expected.times.length);
      track.times.forEach((t, i) => {
        expect(t).toBeCloseTo(expected.times[i], 6);
        const value = track.sample(t, new Vector3()) as Vector3;
        value
          .toArray()
          .forEach((v, j) =>
            expect(v).toBeCloseTo(expected.values[3 * i + j], 6),
          );
      });
      expect(track.path).toBe(shake ? "transform.position" : "transform.scale");
    }
  }
  expect(() => createPulsationClip(Infinity, 1, sequence())).toThrow(
    RangeError,
  );
});
