import * as T from "three";
import { it, expect } from "vitest";
import {
  AnimationTargetGroup,
  createBinding,
  numberAdapter,
  parseThreeAnimationClip,
} from "../src/index.js";

it("constructs the declared buffers and compares numeric rounding and discrete keys after native import", () => {
  const times = [0, 0.1, 1 / 3],
    samples = [Math.PI, 1 / 7, -10.2],
    flags = [true, false, true],
    labels = ["open", "half", "closed"];
  const numeric = new T.KeyframeTrack(".weight", times, samples);
  const visible = new T.BooleanKeyframeTrack(".visible", times, flags);
  const state = new T.StringKeyframeTrack(".label", times, labels);
  // These four prototype slots are constructors used by the track conversion
  // code. Calling them like ordinary methods would fail for typed arrays.
  const seconds = new numeric.TimeBufferType(times);
  const values = new numeric.ValueBufferType(samples);
  const booleans = new visible.ValueBufferType(...flags);
  const strings = new state.ValueBufferType(...labels);
  expect(seconds).toBeInstanceOf(Float32Array);
  expect(values).toBeInstanceOf(Float32Array);
  expect(Array.isArray(booleans) && Array.isArray(strings)).toBe(true);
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
  const r = numeric.createInterpolant(),
    v = visible.createInterpolant(),
    s = state.createInterpolant();
  for (const t of [0, 0.1, seconds[1], 0.22, 1]) {
    expect(number.sample(t, 0)).toBeCloseTo(r.evaluate(t)[0], 5);
    expect(boolean.sample(t, false)).toBe(v.evaluate(t)[0]);
    expect(string.sample(t, "")).toBe(s.evaluate(t)[0]);
  }
});

it("constructs Composite directly and rebinds active targets across removal and reactivation", () => {
  const a = new T.Object3D(),
    b = new T.Object3D();
  a.position.x = 3;
  b.position.x = -5;
  const group = new T.AnimationObjectGroup(a, b);
  const path = ".position[x]";
  const binding = new T.PropertyBinding.Composite(
    group,
    path,
    T.PropertyBinding.parseTrackName(path),
  );
  const x = { value: 3 },
    y = { value: -5 };
  const native = new AnimationTargetGroup(x, y);
  const local = createBinding(native, "value", numberAdapter);
  function compareRead() {
    const buffer = [51, 0, 52];
    binding.getValue(buffer, 1);
    expect(buffer).toEqual([51, local.get(), 52]);
  }
  function compareWrite(value) {
    binding.setValue([41, value, 42], 1);
    local.set(value);
    expect([x.value, y.value]).toEqual([a.position.x, b.position.x]);
  }
  binding.bind();
  compareRead();
  group.remove(a);
  native.remove(x);
  compareRead();
  compareWrite(8);
  binding.unbind();
  native.uncacheBindings("value");
  compareWrite(6);
  group.add(a);
  native.add(x);
  compareWrite(-7);
  group.uncache(b);
  native.uncache(y);
  compareRead();
  compareWrite(10);
  expect(native.cachedSize).toBe(group.stats.objects.total);
});
