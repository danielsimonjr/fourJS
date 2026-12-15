import * as T from "three";
import { expect, it } from "vitest";
import {
  PackedInterpolant,
  PackedKeyframeInterpolant,
} from "../src/packed-interpolant.js";

const times = [0, 0.5, 1.75, 3],
  values = [0, 2, -1, 3];
const points = [
  [1, 0, 0.25, 0.5],
  [3, 1.75, 2.5, 3],
  [2, 0.5, 1, 1.75],
];

it("distinguishes the base interpolant's key copies from its abstract interpolation operation", () => {
  // JS permits constructing the TS abstract class. Both bases can copy keys,
  // but only concrete subclasses define samples inside intervals.
  const native = new PackedInterpolant(times, values, 1);
  const ref = new T.Interpolant(times, values, 1);
  expect([...native.copySample(2)]).toEqual([...ref.copySampleValue_(2)]);
  ref.intervalChanged_(2, 0.5, 1.75);
  expect([...native.result]).toEqual([...ref.resultBuffer]);
  for (const time of [-1, 4])
    expect([...native.evaluate(time)]).toEqual([...ref.evaluate(time)]);
  expect(() => ref.interpolate_(1, 0, 0.3, 0.5)).toThrow(/abstract/);
  expect(() => native.evaluate(0.3)).toThrow(/interpolate/);
});

it("matches discrete, linear and Bézier samples in non-sequential intervals", () => {
  const step = new PackedKeyframeInterpolant(times, values, 1, {
    mode: "step",
  });
  const linear = new PackedKeyframeInterpolant(times, values, 1, {
    mode: "linear",
  });
  const discrete = new T.DiscreteInterpolant(times, values, 1);
  const ref = new T.LinearInterpolant(times, values, 1);
  const bezier = new T.BezierInterpolant(times, values, 1);
  bezier.inTangents = [0, 0, 0.35, 1.5, 1.6, -0.2, 2.4, 2];
  bezier.outTangents = [0.1, 0.75, 1.1, 1, 2.5, 0.5, 3, 3];
  const authored = new PackedKeyframeInterpolant(times, values, 1, {
    mode: "bezier",
    inHandles: bezier.inTangents,
    outHandles: bezier.outTangents,
  });
  for (const [i, t0, t, t1] of points) {
    expect(step.evaluate(t)[0]).toBe(discrete.interpolate_(i, t0, t, t1)[0]);
    expect(linear.evaluate(t)[0]).toBeCloseTo(
      ref.interpolate_(i, t0, t, t1)[0],
      11,
    );
    expect(authored.evaluate(t)[0]).toBeCloseTo(
      bezier.interpolate_(i, t0, t, t1)[0],
      6,
    );
  }
});

it("matches cubic interval weights after switching boundary settings", () => {
  const cubic = new T.CubicInterpolant(times, values, 1);
  for (const [mode, ending] of [
    ["natural", T.ZeroCurvatureEnding],
    ["flat", T.ZeroSlopeEnding],
    ["wrap", T.WrapAroundEnding],
  ]) {
    cubic.settings =
      mode === "natural" ? null : { endingStart: ending, endingEnd: ending };
    const sample = new PackedKeyframeInterpolant(times, values, 1, {
      mode: "smooth",
      start: mode,
      end: mode,
    });
    expect(cubic.getSettings_()).toEqual({
      endingStart: ending,
      endingEnd: ending,
    });
    for (const [i, t0, t, t1] of points) {
      cubic.intervalChanged_(i, t0, t1);
      expect(sample.evaluate(t)[0]).toBeCloseTo(
        cubic.interpolate_(i, t0, t, t1)[0],
        12,
      );
    }
  }
});

it("uses the shortest quaternion arc across signs on each interval", () => {
  const rotations = [0, 0, 0, 1, 0, 0.6, 0, 0.8, 0, 0, -0.8, -0.6, 0, 1, 0, 0];
  const native = new PackedKeyframeInterpolant(times, rotations, 4, {
    mode: "quaternion",
  });
  const ref = new T.QuaternionLinearInterpolant(times, rotations, 4);
  for (const [i, t0, t, t1] of points) {
    const actual = native.evaluate(t);
    const expected = ref.interpolate_(i, t0, t, t1);
    for (let k = 0; k < 4; k++) expect(actual[k]).toBeCloseTo(expected[k], 12);
  }
});
