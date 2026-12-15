import { expect, it } from "vitest";
import * as T from "three";
import { Vector3, Quaternion } from "@fourjs/math";
import {
  AnimationClip,
  AnimationTrack,
  BezierKeyframeTrack,
  writeThreeAnimationClip,
  writeThreeAnimationTrack,
  parseThreeAnimationClip,
  numberAdapter,
  vector3Adapter,
  colorAdapter,
  booleanAdapter,
  quaternionAdapter,
  discreteAdapter,
} from "../src/index.ts";
const times = [0, 0.7, 2];
const track = (adapter, values, path, interpolation = "linear", extra = {}) =>
  new AnimationTrack({ path, adapter, times, values, interpolation, ...extra });
function compare(native, reference) {
  const result = reference.createInterpolant(),
    scratch = native.adapter.clone(native.values[0]);
  for (const time of [-1, 0, 0.13, 0.69, 0.7, 1.62, 2, 3]) {
    const v = native.sample(time, scratch),
      expected =
        typeof v === "object"
          ? Array.isArray(v)
            ? v.slice(0, 3)
            : v.toArray([])
          : [v];
    const actual = result.evaluate(time);
    expect(actual.length).toBe(expected.length);
    expected.forEach((n, c) =>
      typeof n === "number"
        ? expect(actual[c]).toBeCloseTo(n, 4)
        : expect(actual[c]).toBe(n),
    );
  }
}
it("plays native numeric, vector, color, quaternion and discrete tracks through the r187 reader", () => {
  const tracks = [
    track(numberAdapter, [1, 4, 2], "opacity"),
    track(
      vector3Adapter,
      [new Vector3(), new Vector3(2, 1, 4), new Vector3(8, 5, -4)],
      "transform.position",
      "cubic",
    ),
    track(
      colorAdapter,
      [
        [0, 1, 0, 1],
        [1, 0, 0, 1],
        [0, 0, 1, 1],
      ],
      ".material.color",
      "step",
    ),
    track(
      quaternionAdapter,
      [
        new Quaternion(),
        new Quaternion(1, 0, 0, 0),
        new Quaternion(0, 1, 0, 0),
      ],
      "transform.rotation",
    ),
    track(booleanAdapter, [true, false, true], ".visible", "step"),
    track(discreteAdapter, ["a", "b", "c"], ".name", "step"),
    track(numberAdapter, [0, 7, -1], ".scale[x]", "hermite", {
      inTangents: [1, 3, 4],
      outTangents: [6, -1, 0],
    }),
  ];
  const clip = new AnimationClip({ name: "all", tracks });
  const data = writeThreeAnimationClip(clip),
    ref = T.AnimationClip.parse(JSON.parse(JSON.stringify(data)));
  expect(data.uuid).toMatch(/^[\da-f]{8}-[\da-f]{4}-4/);
  expect(writeThreeAnimationClip(clip).uuid).toBe(data.uuid);
  expect(ref.tracks.map((t) => t.name)).toEqual([
    ".opacity",
    ".position",
    ".material.color",
    ".quaternion",
    ".visible",
    ".name",
    ".scale[x]",
  ]);
  expect(ref.tracks.map((t) => t.constructor)).toEqual([
    T.NumberKeyframeTrack,
    T.VectorKeyframeTrack,
    T.ColorKeyframeTrack,
    T.QuaternionKeyframeTrack,
    T.BooleanKeyframeTrack,
    T.StringKeyframeTrack,
    T.NumberKeyframeTrack,
  ]);
  tracks.forEach((t, i) => compare(t, ref.tracks[i]));
  const root = new T.Object3D();
  root.material = { color: new T.Color() };
  root.opacity = 0;
  new T.AnimationMixer(root).clipAction(ref).play().getMixer().update(0.4);
  expect(root.position.x).toBeCloseTo(
    tracks[1].sample(0.4, new Vector3()).x,
    4,
  );
  expect(root.name).toBe("a");
});
it("retains emitted author metadata, exact handles, remapped paths and RGB-only shape", () => {
  const ref = new T.AnimationClip("scene", 2, [
    new T.NumberKeyframeTrack(".rotation[z]", [0, 1], [1, 2]),
  ]);
  ref.blendMode = T.AdditiveAnimationBlendMode;
  ref.userData = { source: [4] };
  const imported = parseThreeAnimationClip(ref.toJSON());
  expect(writeThreeAnimationClip(imported)).toEqual(ref.toJSON());
  const bez = new BezierKeyframeTrack({
    path: "t",
    times: [0, 1],
    values: [
      [1, 0, 0, 1],
      [0, 1, 0, 1],
    ],
    adapter: colorAdapter,
    inHandles: [0, 1, 0, 0, 0, 0, 0, 1, 0.8, 0, 0.7, 0.9, 0.6, 0.1, 0.5, 1],
    outHandles: [0.3, 1.2, 0.4, 0.4, 0.4, 0.1, 0.3, 1, 1, 0, 1, 1, 1, 0, 1, 1],
  });
  const clip = new AnimationClip({ name: "b", tracks: [bez] });
  const data = writeThreeAnimationClip(clip, {
    mapPath: () => ".material.color",
    uuid: "custom",
  });
  expect(data.uuid).toBe("custom");
  expect(data.tracks[0].settings.inTangents.length).toBe(12);
  compare(bez, T.AnimationClip.parse(data).tracks[0]);
  const plain = new BezierKeyframeTrack({
    path: "x",
    times,
    values: [1, 2, 3],
    adapter: numberAdapter,
  });
  expect(writeThreeAnimationTrack(plain).settings).toBeUndefined();
});
it("rejects lossy geometry, event and discrete conversions", () => {
  const clip = (tracks) => new AnimationClip({ name: "c", tracks });
  expect(() =>
    writeThreeAnimationClip(
      new AnimationClip({
        name: "events",
        tracks: [],
        events: [{ time: 0, name: "boom" }],
      }),
    ),
  ).toThrow(/events/);
  expect(() =>
    writeThreeAnimationClip(
      clip([
        track(
          colorAdapter,
          [
            [1, 1, 1, 0.5],
            [1, 1, 1, 1],
            [1, 1, 1, 1],
          ],
          "c",
        ),
      ]),
    ),
  ).toThrow(/alpha/);
  expect(() =>
    writeThreeAnimationClip(
      clip([track(discreteAdapter, [1, 2, 3], "t", "step")]),
    ),
  ).toThrow(/string/);
  const qs = [new Quaternion(), new Quaternion(), new Quaternion()];
  expect(() =>
    writeThreeAnimationClip(
      clip([
        track(quaternionAdapter, qs, "q", "hermite", {
          inTangents: qs,
          outTangents: qs,
        }),
      ]),
    ),
  ).toThrow(/quaternion/);
});

it("counts exact owned clip and track methods, separating static and instance JSON methods", async () => {
  const { readFile } = await import("node:fs/promises");
  const doc = await readFile(
    new URL("../../../docs/guides/three-animation-clips.md", import.meta.url),
    "utf8",
  );
  const members = (c) =>
    Object.getOwnPropertyNames(c).filter(
      (k) =>
        ![
          "constructor",
          "TimeBufferType",
          "ValueBufferType",
          "length",
          "prototype",
          "name",
        ].includes(k) &&
        !k.startsWith("_") &&
        typeof c[k] === "function",
    );
  for (const [cls, count] of [
    [T.AnimationClip, 11],
    [T.KeyframeTrack, 14],
  ]) {
    const names = [
      ...members(cls).map((k) => "static " + k),
      ...members(cls.prototype),
    ];
    const section = doc.split(`## ${cls.name} (${count})`)[1].split("\n## ")[0];
    const listed = section
      .split("\n")
      .filter((s) => s.startsWith("|"))
      .slice(2)
      .flatMap((s) => s.split("|")[1].trim().split(", "));
    expect(names).toHaveLength(count);
    expect(listed.sort()).toEqual(names.sort());
  }
  for (const cls of [
    T.BooleanKeyframeTrack,
    T.ColorKeyframeTrack,
    T.NumberKeyframeTrack,
    T.StringKeyframeTrack,
    T.VectorKeyframeTrack,
  ])
    expect(members(cls.prototype)).toEqual([]);
  expect(members(T.QuaternionKeyframeTrack.prototype)).toEqual([
    "InterpolantFactoryMethodLinear",
  ]);
});

it("binds re-exported tracks to the complete dotted node name in r187", () => {
  const nodeName = 'pilot."eye".transform.position';
  const reference = new T.AnimationClip("blink", 2, [
    new T.NumberKeyframeTrack(nodeName + ".position[y]", [0, 2], [0, 8]),
    new T.NumberKeyframeTrack(nodeName + ".rotation[z]", [0, 2], [0, 0.8]),
  ]);
  const native = parseThreeAnimationClip(reference.toJSON());
  const written = writeThreeAnimationClip(native);
  expect(written.tracks.map((t) => t.name)).toEqual(
    reference.tracks.map((t) => t.name),
  );
  const root = new T.Group(),
    child = new T.Group();
  child.name = nodeName;
  root.add(child);
  const mixer = new T.AnimationMixer(root);
  mixer.clipAction(T.AnimationClip.parse(written)).play();
  mixer.update(0.5);
  expect(child.position.y).toBeCloseTo(2);
  expect(child.rotation.z).toBeCloseTo(0.2);
  const reserved = track(numberAdapter, [0, 1, 2], '["rig/eye"].position.x');
  expect(() => writeThreeAnimationTrack(reserved)).toThrow();
  expect(
    writeThreeAnimationTrack(reserved, { mapPath: () => "eye.position[x]" })
      .name,
  ).toBe("eye.position[x]");
});

it("matches r187 key transitions and Bézier controls after fractional frame conversion", () => {
  const json = {
    name: "fractional",
    duration: -1,
    fps: 30,
    tracks: [
      {
        name: ".visible",
        type: "bool",
        times: [0, 0.3],
        values: [false, true],
      },
      {
        name: ".opacity",
        type: "number",
        times: [0, 1.2],
        values: [0.1, 0.9],
        interpolation: T.InterpolateBezier,
        settings: {
          inTangents: [0, 0.1, 0.6, 0.7],
          outTangents: [0.3, 0.4, 1.2, 0.9],
        },
      },
    ],
  };
  const reference = T.AnimationClip.parse(json);
  const clip = parseThreeAnimationClip(json);
  const discrete = reference.tracks[0].createInterpolant();
  // 0.01 s lies between the results of one and two float32 conversions.
  for (const t of [0.01, reference.tracks[0].times[1]]) {
    expect(clip.tracks[0].sample(t, false)).toBe(discrete.evaluate(t)[0]);
  }
  expect(clip.duration).toBe(reference.duration);
  const written = writeThreeAnimationClip(clip).tracks[1];
  const expected = reference.toJSON().tracks[1];
  expect(written.times).toEqual(expected.times);
  expect(written.values).toEqual(expected.values);
  expect(written.settings).toEqual(expected.settings);
});

it("matches KeyframeTrack serialization for stepped numeric keys", () => {
  const reference = new T.NumberKeyframeTrack(
    ".opacity",
    [0, 1, 2],
    [1, 0.5, 0],
    T.InterpolateDiscrete,
  );
  const native = new AnimationTrack({
    path: ".opacity",
    adapter: numberAdapter,
    times: [0, 1, 2],
    values: [1, 0.5, 0],
    interpolation: "step",
  });
  expect(writeThreeAnimationTrack(native)).toEqual(
    T.KeyframeTrack.toJSON(reference),
  );
});
