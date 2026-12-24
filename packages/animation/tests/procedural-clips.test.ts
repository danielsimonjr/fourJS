import { Quaternion, Vector3, type ColorRGBA } from "@fourjs/math";
import { expect, it } from "vitest";
import {
  createRotationClip,
  createScaleAxisClip,
  createVisibilityClip,
  createMaterialColorClip,
  createShakeClip,
  createPulsationClip,
} from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

function sequence() {
  let index = 0;
  return () => ((++index * 17) % 53) / 53;
}

it("reproduces r187 shake and pulsation keys using caller-supplied randomness", () => {
  for (const duration of [0.01, 0.35, 1]) {
    for (const shake of [true, false]) {
      const scale = new Vector3(3, 0, -2);
      // The r187 keys, with Math.random returning the same sequence.
      const reference = recording(
        `${shake ? "shake" : "pulsation"} for ${duration} s`,
      );
      const actual = shake
        ? createShakeClip(duration, scale, sequence())
        : createPulsationClip(duration, 3, sequence());
      expect(actual.duration).toBe(reference.duration);
      const track = actual.tracks[0];
      expect(track.times.length).toBe(reference.times.length);
      track.times.forEach((t, i) => {
        expect(t).toBeCloseTo(reference.times[i], 6);
        const value = track.sample(t, new Vector3()) as Vector3;
        value
          .toArray()
          .forEach((v, j) =>
            expect(v).toBeCloseTo(reference.values[3 * i + j], 6),
          );
      });
      expect(track.path).toBe(shake ? "transform.position" : "transform.scale");
    }
  }
  expect(() => createPulsationClip(Infinity, 1, sequence())).toThrow(
    RangeError,
  );
});

it("samples full turns, axis scaling, visibility and material color over their authored periods", () => {
  const period = 4;
  const colors: ColorRGBA[] = [
    [1, 0, 0, 1],
    [0, 1, 0, 0.5],
    [0, 0, 1, 0],
  ];
  // Final rotation in degrees and final scale for each axis, then the
  // visibility and color keys, from r187 AnimationClipCreator.
  const reference = recording("period of 4 s");
  for (const axis of ["x", "y", "z"] as const) {
    const rot = createRotationClip(period, axis).tracks[0];
    const scale = createScaleAxisClip(period, axis).tracks[0];
    const degrees = reference.degrees[axis];
    const scaleEnd = reference.scale[axis];
    for (let i = 0; i <= 8; i++) {
      const f = i / 8;
      const q = rot.sample(f * period, new Quaternion()) as Quaternion;
      expect(q[axis]).toBeCloseTo(
        Math.sin(((degrees * Math.PI) / 360) * f),
        10,
      );
      expect(q.w).toBeCloseTo(Math.cos(((degrees * Math.PI) / 360) * f), 10);
      expect(scale.sample(f * period, 0)).toBeCloseTo(scaleEnd * f);
    }
  }
  const visibility = createVisibilityClip(period).tracks[0];
  reference.visibility.times.forEach((t: number, i: number) =>
    expect(visibility.sample(t, true)).toBe(reference.visibility.values[i]),
  );
  const rgb = reference.color;
  const track = createMaterialColorClip(period, colors).tracks[0];
  rgb.times.forEach((t: number, i: number) =>
    expect((track.sample(t, [0, 0, 0, 0]) as ColorRGBA).slice(0, 3)).toEqual(
      Array.from(rgb.values.slice(i * 3, i * 3 + 3)),
    ),
  );
  expect(
    createMaterialColorClip(period, [colors[0]], "tint").tracks[0].path,
  ).toBe("tint");
  expect(() => createMaterialColorClip(period, [])).toThrow();
});

it("refuses a sampled clip whose duration would generate over a million keys", () => {
  const scale = { x: 1, y: 1, z: 1 };
  expect(() => createShakeClip(1e12, scale, () => 0.5)).toThrow(RangeError);
  expect(() => createPulsationClip(100_001, 1, () => 0.5)).toThrow(
    /at most 100000 seconds/,
  );
  expect(createShakeClip(2, scale, () => 0.5).tracks[0].keyframeCount).toBe(20);
});
