import { expect, it } from "vitest";
import { Vector2, Vector3, Vector4, Quaternion } from "@fourjs/math";
import {
  AnimationClip,
  AnimationMixer,
  AnimationTrack,
  BezierKeyframeTrack,
  serializeAnimationClip,
  parseAnimationClip,
  numberAdapter,
  vector2Adapter,
  vector3Adapter,
  vector4Adapter,
  quaternionAdapter,
  colorAdapter,
  booleanAdapter,
  discreteAdapter,
  subclip,
  type AnimationTrackLike,
  type ColorRGBA,
} from "../src/index.js";
it("round-trips authored key types, cubic Bézier clocks, raw quaternion derivatives and marker payloads through mixer playback", () => {
  const tracks: AnimationTrackLike[] = [
    new AnimationTrack({
      path: "x",
      adapter: numberAdapter,
      times: [0, 1],
      values: [2, 5],
      interpolation: "cubic",
    }),
    new BezierKeyframeTrack({
      path: "v2",
      adapter: vector2Adapter,
      times: [0, 1],
      values: [new Vector2(), new Vector2(1, 2)],
      inHandles: [0, 0, 0, 0, 1, 3, 1, 4],
      outHandles: [0, 2, 0, 3, 1, 1, 1, 2],
    }),
    new AnimationTrack({
      path: "v3",
      adapter: vector3Adapter,
      times: [0],
      values: [new Vector3(1, 2, 3)],
    }),
    new AnimationTrack({
      path: "v4",
      adapter: vector4Adapter,
      times: [0],
      values: [new Vector4(1, 2, 3, 4)],
    }),
    new AnimationTrack({
      path: "rotation",
      adapter: quaternionAdapter,
      times: [0, 1],
      values: [new Quaternion(), new Quaternion(0, 1, 0, 0)],
      interpolation: "hermite",
      inTangents: [new Quaternion(0, 0, 0, 0), new Quaternion(0, 0, 0, -4)],
      outTangents: [new Quaternion(0, 2, 0, 0), new Quaternion(0, 0, 0, 0)],
    }),
    new AnimationTrack({
      path: "rgba",
      adapter: colorAdapter,
      times: [0],
      values: [[1.5, 0, 1, 0.2]],
    }),
    new AnimationTrack({
      path: "visible",
      adapter: booleanAdapter,
      times: [0],
      values: [true],
      interpolation: "step",
    }),
    new AnimationTrack({
      path: "tag",
      adapter: discreteAdapter,
      times: [0],
      values: [{ name: "idle", tints: [null, "red", 7, false] }],
      interpolation: "step",
    }),
  ];
  const clip = new AnimationClip({
    name: "test",
    duration: 2,
    tracks,
    events: [
      { time: 0.4, name: "beat", payload: { volume: 0.75 } },
      { time: 1, name: "end" },
    ],
  });
  const text = serializeAnimationClip(clip),
    loaded = parseAnimationClip(text);
  expect(serializeAnimationClip(loaded)).toBe(text);
  expect(loaded.events).toEqual(clip.events);
  expect(loaded.tracks[1].values[0]).not.toBe(tracks[1].values[0]);
  const target = () => ({
    x: 0,
    v2: new Vector2(),
    v3: new Vector3(),
    v4: new Vector4(),
    rotation: new Quaternion(),
    rgba: [0, 0, 0, 0] as ColorRGBA,
    visible: false,
    tag: null,
  });
  const a = target(),
    b = target(),
    am = new AnimationMixer(a).play(clip),
    bm = new AnimationMixer(b).play(loaded);
  for (const t of [0, 0.25, 0.6, 0.99, 1, 2]) {
    am.seek(t);
    bm.seek(t);
    expect(b).toEqual(a);
  }
  am.stop();
  bm.stop();
});
it("refuses malformed schemas, mismatched components and unknown interpolators", () => {
  const base = {
    format: "fourjs-animation",
    version: 1,
    name: "a",
    duration: 1,
    events: [],
    tracks: [],
  };
  const good = {
    path: "v",
    kind: "vector3",
    values: [[1, 2, 3]],
    times: [0],
    interpolation: "linear",
  };
  for (const t of [
    { ...good, kind: "__proto__" },
    { ...good, values: [[1, 2]] },
    { ...good, interpolation: "mystery" },
    { ...good, times: ["1"] },
    { ...good, values: [] },
    { ...good, kind: "boolean", values: [1] },
    { ...good, interpolation: "hermite" },
    { ...good, interpolation: "bezier", inHandles: 1 },
  ]) {
    expect(() =>
      parseAnimationClip(JSON.stringify({ ...base, tracks: [t] })),
    ).toThrow();
  }
  for (const data of [
    null,
    [],
    { ...base, version: 2 },
    { ...base, duration: null },
    { ...base, name: 1 },
    { ...base, events: [{ name: 1, time: 0 }] },
  ])
    expect(() => parseAnimationClip(JSON.stringify(data))).toThrow();
});
it("reports unsavable marker or discrete data, procedural tracks and nonstandard adapter behavior", () => {
  const cycle: Record<string, unknown> = {};
  cycle.self = cycle;
  for (const payload of [cycle, new Date(), () => 1, Infinity, [undefined]]) {
    const clip = new AnimationClip({
      name: "p",
      duration: 1,
      tracks: [],
      events: [{ name: "e", time: 0, payload }],
    });
    expect(() => serializeAnimationClip(clip)).toThrow();
  }
  const make = (adapter = numberAdapter) =>
    new AnimationClip({
      name: "c",
      duration: 1,
      tracks: [
        new AnimationTrack({ path: "x", times: [0], values: [1], adapter }),
      ],
    });
  expect(() => serializeAnimationClip(make({ ...numberAdapter }))).toThrow(
    /custom/,
  );
  expect(() => serializeAnimationClip(subclip(make(), 0, 0.5))).toThrow(
    /procedural/,
  );
});

it("recreates a procedural track by codec id and preserves ordinary tracks in the same clip", () => {
  function windowedRamp(end: number) {
    const ramp = new AnimationTrack({
      path: "x",
      times: [0, 1],
      values: [0, end],
      adapter: numberAdapter,
    });
    return subclip(
      new AnimationClip({ name: "ramp", tracks: [ramp] }),
      0.25,
      0.75,
    ).tracks[0];
  }
  const curve = windowedRamp(8);
  const ordinary = new AnimationTrack({
    path: "y",
    times: [0],
    values: [3],
    adapter: numberAdapter,
  });
  const clip = new AnimationClip({ name: "mixed", tracks: [curve, ordinary] });
  const codecs = new Map([
    [
      "ramp/v1",
      {
        matches: (track: AnimationTrackLike) => track === curve,
        encode: () => ({ end: 8 }),
        decode: (data: unknown) => {
          if (
            !data ||
            typeof data !== "object" ||
            !("end" in data) ||
            typeof data.end !== "number"
          )
            throw new TypeError("Invalid ramp");
          return windowedRamp(data.end);
        },
      },
    ],
  ]);
  const encoded = serializeAnimationClip(clip, codecs);
  expect(() => parseAnimationClip(encoded)).toThrow(/ramp\/v1/);
  const loaded = parseAnimationClip(encoded, codecs);
  const target = { x: 0, y: 0 };
  const action = new AnimationMixer(target).play(loaded);
  action.seek(0.25);
  expect(target).toEqual({ x: 4, y: 3 });
  action.stop();
  expect(() =>
    serializeAnimationClip(
      clip,
      new Map([
        [
          "bad",
          {
            matches: () => true,
            encode: () => Infinity,
            decode: () => curve,
          },
        ],
      ]),
    ),
  ).toThrow(/finite/);
});
