import { expect, it } from "vitest";
import {
  PackedInterpolant,
  PackedKeyframeInterpolant,
} from "../src/packed-interpolant.ts";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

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
/** Compares with the r187 interpolant's values at every sample time. */
function compare(native, reference, precision = 11) {
  for (const [k, time] of samples.entries()) {
    const actual = native.evaluate(time),
      expected = reference[k];
    expect(actual).toBe(native.result);
    for (let i = 0; i < expected.length; i++)
      expect(actual[i]).toBeCloseTo(expected[i], precision);
  }
}
it("matches discrete, linear, no-handle Bézier and cubic for five-channel records", () => {
  for (const mode of ["step", "linear", "bezier"]) {
    compare(
      new PackedKeyframeInterpolant(times, values, width, { mode }),
      recording(mode),
    );
  }
  const ends = ["natural", "flat", "wrap"];
  for (const start of ends)
    for (const end of ends) {
      compare(
        new PackedKeyframeInterpolant(times, values, width, {
          mode: "smooth",
          start,
          end,
        }),
        recording(`cubic ${start} to ${end}`),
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
  compare(
    new PackedKeyframeInterpolant(times, values, width, {
      mode: "bezier",
      inHandles: ins,
      outHandles: outs,
    }),
    recording("bezier with handles"),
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
  // The two r187 rotation tracks' values, joined for each sample time.
  const expected = recording("two quaternions");
  for (const [i, t] of samples.entries())
    expect(Array.from(native.evaluate(t))).toEqual(expected[i]);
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

it("matches r187 Interpolant interval selection, end clamps and buffer reuse on seeks", () => {
  const seeks = [-1, 0, 0.3, 2, 1.1, 0.29, 1.7, 0, 3];
  // Results of an r187 Interpolant that copies the left key.
  const expected = recording("interval seeks");
  class Native extends PackedInterpolant {
    interpolate(left) {
      this.copySample(left);
    }
  }
  const output = new Float64Array(width);
  const native = new Native(times, values, width, output);
  for (const [i, t] of seeks.entries()) {
    expect(native.evaluate(t)).toBe(output);
    expect(output).toEqual(expected[i]);
  }
});
