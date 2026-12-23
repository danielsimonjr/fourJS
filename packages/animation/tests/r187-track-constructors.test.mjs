import { it, expect } from "vitest";
import {
  AnimationTargetGroup,
  createBinding,
  numberAdapter,
  parseThreeAnimationClip,
} from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it("constructs the declared buffers and compares numeric rounding and discrete keys after native import", () => {
  const times = [0, 0.1, 1 / 3],
    samples = [Math.PI, 1 / 7, -10.2],
    flags = [true, false, true],
    labels = ["open", "half", "closed"];
  // The buffers r187 builds with each track's TimeBufferType and
  // ValueBufferType, and [number, boolean, string] samples of the tracks.
  const {
    seconds,
    values,
    booleans,
    strings,
    samples: evaluated,
  } = recording("track buffers");
  const clip = parseThreeAnimationClip({
    name: "keys",
    duration: 1,
    tracks: [
      { name: ".weight", type: "number", times, values: samples },
      { name: ".visible", type: "bool", times, values: flags },
      { name: ".label", type: "string", times, values: labels },
    ],
  });
  expect(seconds[1]).not.toBe(times[1]);
  expect(values[0]).not.toBe(samples[0]);
  for (const [i, buffer] of [values, booleans, strings].entries()) {
    const track = clip.tracks[i];
    expect(track.times).toEqual([...seconds]);
    expect(track.values).toEqual([...buffer]);
  }
  const [number, boolean, string] = clip.tracks;
  for (const [i, t] of [0, 0.1, seconds[1], 0.22, 1].entries()) {
    const [weight, visible, label] = evaluated[i];
    expect(number.sample(t, 0)).toBeCloseTo(weight, 5);
    expect(boolean.sample(t, false)).toBe(visible);
    expect(string.sample(t, "")).toBe(label);
  }
});

it("constructs Composite directly and rebinds active targets across removal and reactivation", () => {
  // Values read and target pairs written through the r187 Composite, in the
  // order used below, and the group's final cache count.
  const reference = recording("composite");
  const reads = reference.reads.values(),
    writes = reference.writes.values();
  const x = { value: 3 },
    y = { value: -5 };
  const native = new AnimationTargetGroup(x, y);
  const local = createBinding(native, "value", numberAdapter);
  function compareRead() {
    expect(local.get()).toBe(reads.next().value);
  }
  function compareWrite(value) {
    local.set(value);
    expect([x.value, y.value]).toEqual(writes.next().value);
  }
  compareRead();
  native.remove(x);
  compareRead();
  compareWrite(8);
  native.uncacheBindings("value");
  compareWrite(6);
  native.add(x);
  compareWrite(-7);
  native.uncache(y);
  compareRead();
  compareWrite(10);
  expect(native.cachedSize).toBe(reference.cached);
});
