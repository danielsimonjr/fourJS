import { Quaternion, Vector3, type ColorRGBA } from "@fourjs/math";
import { Color, Vector3 as ThreeVector3 } from "three";
import { AnimationClipCreator } from "three/addons/animation/AnimationClipCreator.js";
import { expect, it, vi } from "vitest";
import {
  createRotationClip,
  createScaleAxisClip,
  createVisibilityClip,
  createMaterialColorClip,
  createShakeClip,
  createPulsationClip,
} from "../src/index.js";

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

it("samples full turns, axis scaling, visibility and material color over their authored periods", () => {
  const period = 4;
  for (const axis of ["x", "y", "z"] as const) {
    const rot = createRotationClip(period, axis).tracks[0];
    const scale = createScaleAxisClip(period, axis).tracks[0];
    const degrees = AnimationClipCreator.CreateRotationAnimation(period, axis)
      .tracks[0].values[1];
    const scaleEnd = AnimationClipCreator.CreateScaleAxisAnimation(period, axis)
      .tracks[0].values[1];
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
  const ref = AnimationClipCreator.CreateVisibilityAnimation(period).tracks[0];
  ref.times.forEach((t, i) =>
    expect(visibility.sample(t, true)).toBe(ref.values[i]),
  );
  const colors: ColorRGBA[] = [
    [1, 0, 0, 1],
    [0, 1, 0, 0.5],
    [0, 0, 1, 0],
  ];
  const rgb = AnimationClipCreator.CreateMaterialColorAnimation(
    period,
    // @ts-expect-error The r187 implementation reads Color.r/g/b, although its external declarations specify numbers.
    colors.map(([r, g, b]) => new Color(r, g, b)),
  ).tracks[0];
  const track = createMaterialColorClip(period, colors).tracks[0];
  rgb.times.forEach((t, i) =>
    expect((track.sample(t, [0, 0, 0, 0]) as ColorRGBA).slice(0, 3)).toEqual(
      Array.from(rgb.values.slice(i * 3, i * 3 + 3)),
    ),
  );
  expect(
    createMaterialColorClip(period, [colors[0]], "tint").tracks[0].path,
  ).toBe("tint");
  expect(() => createMaterialColorClip(period, [])).toThrow();
});
