import { expect, it } from "vitest";
import {
  PackedInterpolant,
  PackedKeyframeInterpolant,
} from "../src/packed-interpolant.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

const times = [0, 0.5, 1.75, 3],
  values = [0, 2, -1, 3];
const points = [
  [1, 0, 0.25, 0.5],
  [3, 1.75, 2.5, 3],
  [2, 0.5, 1, 1.75],
];

it("distinguishes the base interpolant's key copies from its abstract interpolation operation", () => {
  // JS permits constructing the TS abstract class. Both bases can copy keys,
  // but only concrete subclasses define samples inside intervals: the r187
  // interpolate_ throws "call to abstract method".
  const reference = recording("base key copies");
  const native = new PackedInterpolant(times, values, 1);
  expect([...native.copySample(2)]).toEqual(reference.copied);
  expect([...native.result]).toEqual(reference.result);
  for (const [i, time] of [-1, 4].entries())
    expect([...native.evaluate(time)]).toEqual(reference.clamped[i]);
  expect(() => native.evaluate(0.3)).toThrow(/interpolate/);
});

it("matches discrete, linear and Bézier samples in non-sequential intervals", () => {
  const step = new PackedKeyframeInterpolant(times, values, 1, {
    mode: "step",
  });
  const linear = new PackedKeyframeInterpolant(times, values, 1, {
    mode: "linear",
  });
  const inHandles = [0, 0, 0.35, 1.5, 1.6, -0.2, 2.4, 2],
    outHandles = [0.1, 0.75, 1.1, 1, 2.5, 0.5, 3, 3];
  // The r187 interpolate_ result at each point.
  const reference = recording("discrete, linear and Bézier");
  const authored = new PackedKeyframeInterpolant(times, values, 1, {
    mode: "bezier",
    inHandles,
    outHandles,
  });
  for (const [k, [, , t]] of points.entries()) {
    expect(step.evaluate(t)[0]).toBe(reference.discrete[k]);
    expect(linear.evaluate(t)[0]).toBeCloseTo(reference.linear[k], 11);
    expect(authored.evaluate(t)[0]).toBeCloseTo(reference.bezier[k], 6);
  }
});

it("matches cubic interval weights after switching boundary settings", () => {
  // One r187 CubicInterpolant changes settings between the three modes.
  const reference = recording("cubic endings");
  for (const mode of ["natural", "flat", "wrap"]) {
    const sample = new PackedKeyframeInterpolant(times, values, 1, {
      mode: "smooth",
      start: mode,
      end: mode,
    });
    for (const [k, [, , t]] of points.entries())
      expect(sample.evaluate(t)[0]).toBeCloseTo(reference[mode][k], 12);
  }
});

it("uses the shortest quaternion arc across signs on each interval", () => {
  const rotations = [0, 0, 0, 1, 0, 0.6, 0, 0.8, 0, 0, -0.8, -0.6, 0, 1, 0, 0];
  const native = new PackedKeyframeInterpolant(times, rotations, 4, {
    mode: "quaternion",
  });
  // The r187 interpolate_ result at each point.
  const reference = recording("quaternion arcs");
  for (const [i, [, , t]] of points.entries()) {
    const actual = native.evaluate(t);
    for (let k = 0; k < 4; k++)
      expect(actual[k]).toBeCloseTo(reference[i][k], 12);
  }
});
