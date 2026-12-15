import { expect, it } from "vitest";
import * as three from "three";
import { BezierInterpolant } from "three/src/math/interpolants/BezierInterpolant.js";
import {
  PackedInterpolant,
  PackedKeyframeInterpolant,
} from "../src/packed-interpolant.ts";

const times = [0, 0.3, 1.7, 2],
  width = 5;
const values = Array.from({ length: times.length * width }, (_, i) =>
  Math.sin(i),
);
const samples = [
  -Infinity,
  0,
  0.1,
  0.3,
  1,
  1.5,
  1.85,
  Infinity,
  2,
  1.7,
  0.01,
  0.31,
];
function compare(native, ref, precision = 11) {
  for (const time of samples) {
    const actual = native.evaluate(time),
      expected = ref.evaluate(time);
    expect(actual).toBe(native.result);
    for (let i = 0; i < expected.length; i++)
      expect(actual[i]).toBeCloseTo(expected[i], precision);
  }
}
it("matches discrete, linear, no-handle Bézier and cubic for five-channel records", () => {
  for (const [mode, Type] of [
    ["step", three.DiscreteInterpolant],
    ["linear", three.LinearInterpolant],
    ["bezier", BezierInterpolant],
  ]) {
    compare(
      new PackedKeyframeInterpolant(times, values, width, { mode }),
      new Type(times, values, width, new Float64Array(width)),
    );
  }
  const ends = {
    natural: three.ZeroCurvatureEnding,
    flat: three.ZeroSlopeEnding,
    wrap: three.WrapAroundEnding,
  };
  for (const start of Object.keys(ends))
    for (const end of Object.keys(ends)) {
      const ref = new three.CubicInterpolant(
        times,
        values,
        width,
        new Float64Array(width),
      );
      ref.settings = { endingStart: ends[start], endingEnd: ends[end] };
      compare(
        new PackedKeyframeInterpolant(times, values, width, {
          mode: "smooth",
          start,
          end,
        }),
        ref,
      );
    }
});
it("matches control handles with distinct time and value per component", () => {
  const ins = [],
    outs = [];
  for (let k = 0; k < times.length; k++)
    for (let c = 0; c < width; c++) {
      const value = values[k * width + c];
      ins.push(
        times[k] - (times[k] - (times[k - 1] ?? times[k])) * (0.2 + c * 0.08),
        value - 0.1 * c,
      );
      outs.push(
        times[k] + ((times[k + 1] ?? times[k]) - times[k]) * (0.3 + c * 0.04),
        value + 0.2 * c,
      );
    }
  const ref = new BezierInterpolant(
    times,
    values,
    width,
    new Float64Array(width),
  );
  ref.inTangents = ins;
  ref.outTangents = outs;
  compare(
    new PackedKeyframeInterpolant(times, values, width, {
      mode: "bezier",
      inHandles: ins,
      outHandles: outs,
    }),
    ref,
    4,
  );
});
it("samples both packed quaternions against independent r187 rotation tracks", () => {
  const rotations = times.flatMap((t) => [
    Math.sin(t),
    0,
    0,
    Math.cos(t),
    0,
    Math.sin(-t / 2),
    0,
    Math.cos(-t / 2),
  ]);
  const target = new Float32Array(8);
  const native = new PackedKeyframeInterpolant(
    times,
    rotations,
    8,
    { mode: "quaternion" },
    target,
  );
  const refs = [0, 4].map(
    (c) =>
      new three.QuaternionLinearInterpolant(
        times,
        times.flatMap((_, i) => rotations.slice(8 * i + c, 8 * i + c + 4)),
        4,
        new Float32Array(4),
      ),
  );
  for (const t of samples)
    expect(Array.from(native.evaluate(t))).toEqual(
      refs.flatMap((ref) => Array.from(ref.evaluate(t))),
    );
});
it("exposes interval changes and clamps endpoints into caller-owned storage", () => {
  class Mid extends PackedInterpolant {
    changes = [];
    intervalChanged(key) {
      this.changes.push(key);
    }
    interpolate(left) {
      this.copySample(left);
    }
  }
  const result = new Uint8Array(1),
    sampler = new Mid([2, 3, 8], [3, 7, 9], 1, result);
  for (const t of [2, 2.1, 2.4, 3, 7, 9, 2.5]) sampler.evaluate(t);
  expect(sampler.changes).toEqual([0, 1, 0]);
  expect(result[0]).toBe(3);
  const single = new PackedKeyframeInterpolant([2], [7], 1, { mode: "linear" });
  expect([...single.evaluate(100)]).toEqual([7]);
  for (const args of [
    [[], [], 1],
    [[0], [1], 0],
    [[0, 0], [1, 2], 1],
    [[NaN], [0], 1],
    [[0], [1, 2], 1],
    [[0], [1], 1, { mode: "linear" }, []],
    [[0], [1], 1, { mode: "quaternion" }],
    [[0], [1], 1, { mode: "bezier", outHandles: [0, 1] }],
    [[0], [1], 1, { mode: "bezier", inHandles: [0, 1] }],
  ])
    expect(() => new PackedKeyframeInterpolant(...args)).toThrow(RangeError);
});

it("checks the exact upstream base and derived callable inventories", () => {
  const members = (type) =>
    Object.getOwnPropertyNames(type.prototype).filter(
      (name) => name !== "constructor",
    );
  expect(members(three.Interpolant)).toEqual([
    "evaluate",
    "getSettings_",
    "copySampleValue_",
    "interpolate_",
    "intervalChanged_",
  ]);
  for (const type of [
    three.LinearInterpolant,
    three.DiscreteInterpolant,
    three.QuaternionLinearInterpolant,
    BezierInterpolant,
  ])
    expect(members(type)).toEqual(["interpolate_"]);
  expect(members(three.CubicInterpolant)).toEqual([
    "intervalChanged_",
    "interpolate_",
  ]);
});

it("matches r187 Interpolant interval selection, end clamps and buffer reuse on seeks", () => {
  class Reference extends three.Interpolant {
    interpolate_(right) {
      return this.copySampleValue_(right - 1);
    }
  }
  class Native extends PackedInterpolant {
    interpolate(left) {
      this.copySample(left);
    }
  }
  const output = new Float64Array(width);
  const native = new Native(times, values, width, output);
  const ref = new Reference(times, values, width, new Float64Array(width));
  for (const t of [-1, 0, 0.3, 2, 1.1, 0.29, 1.7, 0, 3]) {
    expect(native.evaluate(t)).toBe(output);
    expect(output).toEqual(ref.evaluate(t));
  }
});
