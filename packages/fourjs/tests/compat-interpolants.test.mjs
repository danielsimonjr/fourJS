import { expect, it } from "vitest";
import { recorded } from "../../../tools/reference/recorded.mjs";
import {
  AdditiveAnimationBlendMode,
  AnimationClip,
  AnimationLoader,
  AnimationMixer,
  AnimationUtils,
  BezierInterpolant,
  CubicInterpolant,
  DiscreteInterpolant,
  Interpolant,
  InterpolateBezier,
  InterpolateDiscrete,
  InterpolateLinear,
  InterpolateSmooth,
  LinearInterpolant,
  NumberKeyframeTrack,
  Object3D,
  ObjectLoader,
  QuaternionKeyframeTrack,
  QuaternionLinearInterpolant,
  Vector3,
  VectorKeyframeTrack,
  WrapAroundEnding,
  ZeroCurvatureEnding,
  ZeroSlopeEnding,
} from "../src/compat/three.js";

// Exercise the facade against the same r187 recordings as the native kernels.
const reference = recorded(
  new URL("../../animation/tests/packed-interpolant.test.mjs", import.meta.url),
);
const times = [0, 0.3, 1.7, 2];
const values = Array.from({ length: 20 }, (_, i) => Math.sin(i));
const seeks = [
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

function compare(sampler, key) {
  const expected = reference(key);
  expect(sampler).toBeInstanceOf(Interpolant);
  for (const [i, time] of seeks.entries()) {
    const value = sampler.evaluate(time);
    expect(value).toBe(sampler.resultBuffer);
    for (const [k, n] of expected[i].entries())
      expect(value[k]).toBeCloseTo(n, 11);
  }
}

it("retains borrowed inputs and samples step, linear and all cubic ending pairs under reverse seeks", () => {
  const linear = new LinearInterpolant(times, values, 5);
  expect(linear.parameterPositions).toBe(times);
  expect(linear.sampleValues).toBe(values);
  expect(linear.valueSize).toBe(5);
  expect(Array.isArray(linear.resultBuffer)).toBe(true);
  compare(linear, "linear");
  compare(new DiscreteInterpolant(times, values, 5), "step");
  const smooth = new CubicInterpolant(times, new Float64Array(values), 5);
  expect(smooth.resultBuffer).toBeInstanceOf(Float64Array);
  expect(smooth.getSettings_()).toBe(smooth.DefaultSettings_);
  compare(smooth, "cubic natural to natural");
  const modes = {
    natural: ZeroCurvatureEnding,
    flat: ZeroSlopeEnding,
    wrap: WrapAroundEnding,
  };
  for (const [a, endingStart] of Object.entries(modes))
    for (const [b, endingEnd] of Object.entries(modes)) {
      smooth.settings = { endingStart, endingEnd };
      compare(smooth, "cubic " + a + " to " + b);
    }
});

it("interpolates independent quaternion groups, redirects output and checks storage dimensions", () => {
  const turns = times.flatMap((t) => [
    Math.sin(t),
    0,
    0,
    Math.cos(t),
    0,
    Math.sin(-t / 2),
    0,
    Math.cos(-t / 2),
  ]);
  const sampler = new QuaternionLinearInterpolant(times, turns, 8, null);
  const output = new Float32Array(8);
  sampler.resultBuffer = output;
  const expected = reference("two quaternions");
  for (const [i, t] of seeks.entries()) {
    expect(sampler.evaluate(t)).toBe(output);
    expect(Array.from(output)).toEqual(expected[i]);
  }
  expect(() => (sampler.resultBuffer = [])).toThrow(/buffer/);
  expect(() => new QuaternionLinearInterpolant([0], [1, 0, 0], 3)).toThrow(
    /four/,
  );
  expect(() => new LinearInterpolant([0], [1], 2)).toThrow(/size/);
  expect(() => new LinearInterpolant([0, 0], [1, 2], 1)).toThrow(/increasing/);
});

it("supports custom interval hooks, exact first keys, clamped endpoints and repeated entries", () => {
  class Hold extends Interpolant {
    changes = [];
    intervalChanged_(right, start, end) {
      this.changes.push([right, start, end]);
    }
    interpolate_(right) {
      return this.copySampleValue_(right - 1);
    }
  }
  const hold = new Hold([0, 2, 3], [4, 6, 9], 1);
  expect([-1, 0, 1, 2, 3, 1].map((t) => hold.evaluate(t)[0])).toEqual([
    4, 4, 4, 6, 9, 4,
  ]);
  expect(hold.changes).toEqual([
    [1, 0, 2],
    [2, 2, 3],
    [1, 0, 2],
  ]);
  expect(hold._cachedIndex).toBe(1);
  expect(new Hold([0], [9], 1).evaluate(0)).toEqual([9]);
  expect(() => new Interpolant([0, 1], [0, 1], 1).evaluate(0.5)).toThrow(
    /interpolate_/,
  );
});

it("binds track interpolation factories and plays serialized smooth scalar and vector tracks", () => {
  const t = [0, 1, 3];
  const scalar = new NumberKeyframeTrack(
    ".position[x]",
    t,
    [0, 2, 0],
    InterpolateSmooth,
  );
  const vector = new VectorKeyframeTrack(
    ".scale",
    t,
    [1, 1, 1, 2, 3, 4, 2, 2, 2],
    InterpolateSmooth,
  );
  const smooth = scalar.createInterpolant();
  expect(smooth).toBeInstanceOf(CubicInterpolant);
  expect(smooth.resultBuffer).toBeInstanceOf(Float32Array);
  const clip = AnimationClip.parse(
    new AnimationClip("curve", -1, [scalar, vector]).toJSON(),
  );
  const root = new Object3D();
  const mixer = new AnimationMixer(root);
  mixer.clipAction(clip).play();
  for (const time of [0.2, 0.5, 1, 1.7, 2.8]) {
    mixer.setTime(time);
    expect(root.position.x).toBeCloseTo(smooth.evaluate(time)[0]);
    const scale = vector.createInterpolant().evaluate(time);
    for (const [j, n] of root.scale.toArray().entries())
      expect(n).toBeCloseTo(scale[j]);
  }
  const output = new Float64Array(1);
  expect(
    scalar
      .setInterpolation(InterpolateDiscrete)
      .createInterpolant(output)
      .evaluate(1.9),
  ).toBe(output);
  expect(output[0]).toBe(2);
  expect(
    scalar
      .setInterpolation(InterpolateLinear)
      .createInterpolant()
      .evaluate(1.5)[0],
  ).toBeCloseTo(1.5);
  const q = new QuaternionKeyframeTrack(
    ".quaternion",
    [0, 1],
    [0, 0, 0, 1, 0, 1, 0, 0],
  );
  expect(q.createInterpolant()).toBeInstanceOf(QuaternionLinearInterpolant);
  expect(() => q.setInterpolation(InterpolateSmooth)).toThrow();
  expect(() => q.InterpolantFactoryMethodSmooth()).toThrow(/Quaternion/);
  expect(
    () =>
      new QuaternionKeyframeTrack(q.name, q.times, q.values, InterpolateSmooth),
  ).toThrow();
  expect(q.getInterpolation()).toBe(InterpolateLinear);
});

it("round-trips packed samples independently of strict transform binding and imports", () => {
  const t = [0, 1];
  for (const track of [
    new VectorKeyframeTrack(".position", t, [0, 0, 1, 1]),
    new VectorKeyframeTrack(".scale", t, values, InterpolateSmooth),
    new NumberKeyframeTrack(".position[x]", t, [1, 2, 3, 4]),
    new QuaternionKeyframeTrack(
      ".quaternion",
      t,
      [0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0],
    ),
  ]) {
    const clip = new AnimationClip("packed", 1, [track]);
    expect(clip.validate()).toBe(true);
    const wire = JSON.parse(JSON.stringify(clip));
    const restored = AnimationClip.parse(wire);
    expect(restored.validate()).toBe(true);
    expect(restored.toJSON()).toEqual(wire);
    expect(restored.tracks[0].createInterpolant().evaluate(0.5)).toEqual(
      track.createInterpolant().evaluate(0.5),
    );
    const mixer = new AnimationMixer(new Object3D());
    expect(() => mixer.clipAction(restored)).toThrow(/transform track/);
    expect(() => new AnimationLoader().parse([wire])).toThrow(
      /transform key width/,
    );
    expect(() =>
      new ObjectLoader().parse({
        animations: [wire],
        object: { uuid: "root", type: "Group", animations: [wire.uuid] },
      }),
    ).toThrow(/transform key width/);
  }
});

it("validates packed dimensions and preserves sparse keys of equal width", () => {
  const parse = (track) =>
    AnimationClip.parse({ tracks: [{ name: "x", type: "vector", ...track }] });
  const keys = [
    { time: 0, value: [1, 2] },
    { time: 1 },
    { time: 2, value: [3, 4] },
  ];
  expect(parse({ keys }).tracks[0].getValueSize()).toBe(2);
  expect(
    parse({ type: "float", keys: [{ time: 0, value: 3 }] }).validate(),
  ).toBe(true);
  expect(
    parse({ type: "vector3", times: [0], values: [1, 2, 3] }).validate(),
  ).toBe(true);
  for (const track of [
    { times: [], values: [] },
    { times: [0], values: [] },
    { times: [0, 1], values: [0, 1, 2] },
    { type: "quaternion", times: [0], values: [0, 0, 1] },
    { type: "float", keys },
    { type: "vector3", keys },
    {
      keys: [
        { time: 0, value: [1] },
        { time: 1, value: [2, 3, 4] },
      ],
    },
  ])
    expect(() => parse(track)).toThrow(/width/);
});

it("orders, converts and flattens packed keys into caller-provided arrays", () => {
  const a = AnimationUtils;
  const packed = new Float32Array([3, 4, 1, 2]);
  expect(a.isTypedArray(packed)).toBe(true);
  expect(a.isTypedArray(new DataView(packed.buffer))).toBe(false);
  expect(a.convertArray(packed, Float32Array)).toBe(packed);
  expect(a.convertArray(packed, Float32Array, true)).not.toBe(packed);
  expect(a.convertArray(packed, Array)).toEqual([3, 4, 1, 2]);
  expect(a.convertArray([2, 3], Uint16Array)).toEqual(Uint16Array.of(2, 3));
  expect(
    a.hasTangents({ settings: { inTangents: [1], outTangents: [2] } }),
  ).toBe(true);
  expect(a.hasTangents({ inTangents: [] })).toBe(false);
  expect(a.hasTangents(null)).toBe(false);
  const sorted = a.sortedArray(packed, 2, a.getKeyframeOrder([2, 1]));
  expect(sorted).toEqual(Float32Array.of(1, 2, 3, 4));
  const times = [0],
    values = [0, 0, 0];
  a.flattenJSON(
    [
      { time: 1 },
      { time: 2, p: [1, 2, 3] },
      { time: 3, p: new Vector3(4, 5, 6) },
    ],
    times,
    values,
    "p",
  );
  expect(times).toEqual([0, 2, 3]);
  expect(values).toEqual([0, 0, 0, 1, 2, 3, 4, 5, 6]);
});

it("trims and optimizes clips without touching source keys, excluding the upper subclip frame", () => {
  const held = new NumberKeyframeTrack(
    "weight",
    [0, 1, 2, 3, 4],
    [2, 2, 2, 3, 4],
  );
  const later = new NumberKeyframeTrack("other", [2, 4], [5, 8]);
  const tail = new NumberKeyframeTrack("tail", [4], [1]);
  const clip = new AnimationClip("whole", 3, [held, later, tail]);
  const cut = AnimationUtils.subclip(clip, "take", 30, 120);
  expect(cut.tracks.map((t) => [...t.times])).toEqual([[0, 1, 2], [1]]);
  expect(cut.duration).toBe(2);
  expect(cut.name).toBe("take");
  expect(() => AnimationUtils.subclip(clip, "bad", 1, 0)).toThrow(/ordered/);
  expect(clip.validate()).toBe(true);
  expect([...clip.clone().optimize().trim().tracks[0].times]).toEqual([
    0, 2, 3,
  ]);
  expect([...held.times]).toEqual([0, 1, 2, 3, 4]);
  expect([...held.clone().trim(10, 11).values]).toEqual([4]);
  expect(held.setInterpolation(InterpolateSmooth).optimize().times.length).toBe(
    5,
  );
  later.times[1] = NaN;
  expect(clip.validate()).toBe(false);
});

it("makes additive offsets from an interpolated reference including quaternion products", () => {
  const rotation = new QuaternionKeyframeTrack(
    "q",
    [0, 1],
    [0, 0, 0, 1, 0, 1, 0, 0],
  );
  const offset = new VectorKeyframeTrack("p", [0, 1], [0, 1, 2, 4, 5, 6]);
  const source = new AnimationClip("main", 1, [rotation, offset]);
  const target = source.clone();
  target.tracks.push(new NumberKeyframeTrack("unmatched", [0], [7]));
  expect(AnimationUtils.makeClipAdditive(target, 15, source)).toBe(target);
  expect(target.blendMode).toBe(AdditiveAnimationBlendMode);
  expect(target.tracks[0].values[1]).toBeCloseTo(-Math.SQRT1_2);
  expect(target.tracks[0].values[5]).toBeCloseTo(Math.SQRT1_2);
  expect([...target.tracks[1].values]).toEqual([-2, -2, -2, 2, 2, 2]);
  expect(target.tracks[2].values[0]).toBe(7);
  expect(offset.values[0]).toBe(0);
  expect(() => AnimationUtils.makeClipAdditive(target, 1, source, 0)).toThrow(
    /positive/,
  );
  target.tracks[1].values = new Float32Array([1, 2]);
  expect(() => AnimationUtils.makeClipAdditive(target, 0, source)).toThrow(
    /width/,
  );
});

it("edits, copies, serializes and retimes r187 Bézier controls without changing the source", () => {
  const recording = recorded(
    new URL("../../animation/tests/clip-tools-r187.test.mjs", import.meta.url),
  );
  const { clip: wire, samples } = recording("Bezier track");
  const clip = AnimationClip.parse(wire);
  const track = clip.tracks[0];
  expect(track.getInterpolation()).toBe(InterpolateBezier);
  expect(track.validate()).toBe(true);
  expect(clip.toJSON()).toEqual(wire);
  const sampler = track.createInterpolant();
  expect(sampler).toBeInstanceOf(BezierInterpolant);
  for (const [i, t] of [0.25, 0.875, 1.25, 1.5].entries())
    expect(sampler.evaluate(t)[0]).toBeCloseTo(samples[i], 4);
  const retimed = track.clone().scale(2).shift(1).trim(3, 5);
  expect(retimed.settings).toEqual({
    inTangents: [2.5, 4, 4.5, 1],
    outTangents: [3.5, 2, 5, 1],
  });
  const shrunk = AnimationClip.parse({ ...wire, fps: 2 });
  expect(shrunk.tracks[0].settings.inTangents).toEqual([
    0, 0, 0.375, 4, 0.875, 1,
  ]);
  const relative = AnimationUtils.makeClipAdditive(clip.clone(), 30);
  expect(relative.tracks[0].settings.inTangents).toEqual([
    0, -4, 0.75, 0, 1.75, -3,
  ]);
  expect(clip.toJSON()).toEqual(wire);
  const changed = track.clone();
  const editable = changed.createInterpolant();
  const previous = editable.evaluate(0.5)[0];
  changed.settings.outTangents[1] = 0;
  expect(editable.evaluate(0.5)[0]).toBeLessThan(previous);
  expect(changed.optimize().times.length).toBe(3);
  changed.name = ".position[x]";
  const root = new Object3D();
  const mixer = new AnimationMixer(root);
  mixer.clipAction(new AnimationClip("edit", -1, [changed])).play();
  mixer.setTime(0.5);
  expect(root.position.x).toBeCloseTo(editable.evaluate(0.5)[0]);
});

it("checks Bézier handle width and finiteness before editing or parsing", () => {
  const track = new NumberKeyframeTrack("x", [0, 1], [0, 1], InterpolateBezier);
  expect(track.createInterpolant().evaluate(0.75)[0]).toBe(0.75);
  const bad = { inTangents: [0, 0], outTangents: [1, 1] };
  expect(() => track.setInterpolation(InterpolateBezier, bad)).toThrow(
    /finite/,
  );
  expect(() => track.setInterpolation(InterpolateLinear, bad)).toThrow(
    /require/,
  );
  track.settings = bad;
  expect(track.validate()).toBe(false);
  expect(() => track.createInterpolant()).toThrow(/handles/);
  const sampler = new BezierInterpolant([0, 1], [0, 1], 1);
  sampler.settings = bad;
  expect(() => sampler.evaluate(0.5)).toThrow(/pairs/);
  const q = new QuaternionKeyframeTrack("q", [0], [0, 0, 0, 1]);
  expect(() => q.InterpolantFactoryMethodBezier()).toThrow(/Quaternion/);
  expect(() => q.setInterpolation(InterpolateBezier)).toThrow();
  const def = {
    name: "x",
    times: [0, 1],
    values: [0, 1],
    type: "number",
    interpolation: InterpolateBezier,
  };
  expect(() =>
    AnimationClip.parse({ tracks: [{ ...def, settings: bad }] }),
  ).toThrow(/handle count/);
  expect(() =>
    AnimationClip.parse({ tracks: [{ ...def, times: [0, 0] }] }),
  ).toThrow(/increasing/);
  expect(() =>
    track.setInterpolation(InterpolateBezier, {
      inTangents: [0, 1, 0, Infinity],
      outTangents: [0, 1, 0, 1],
    }),
  ).toThrow(/finite/);
});
