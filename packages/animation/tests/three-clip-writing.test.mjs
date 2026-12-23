import { expect, it } from "vitest";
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
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);
const times = [0, 0.7, 2];
const track = (adapter, values, path, interpolation = "linear", extra = {}) =>
  new AnimationTrack({ path, adapter, times, values, interpolation, ...extra });
const sampleTimes = [-1, 0, 0.13, 0.69, 0.7, 1.62, 2, 3];
/** Rounds every key and handle as the Float32Arrays of an r187 track do. */
const singlePrecision = (tracks) =>
  JSON.parse(JSON.stringify(tracks), (_, v) =>
    typeof v === "number" ? Math.fround(v) : v,
  );
/** Compares a native track with r187's samples of the same written track. */
function compare(native, samples) {
  const scratch = native.adapter.clone(native.values[0]);
  for (const [i, time] of sampleTimes.entries()) {
    const v = native.sample(time, scratch),
      expected =
        typeof v === "object"
          ? Array.isArray(v)
            ? v.slice(0, 3)
            : v.toArray([])
          : [v];
    const actual = samples[i];
    expect(actual.length).toBe(expected.length);
    expected.forEach((n, c) =>
      typeof n === "number"
        ? expect(actual[c]).toBeCloseTo(n, 4)
        : expect(actual[c]).toBe(n),
    );
  }
}
it("writes numeric, vector, color, quaternion and discrete tracks that the r187 reader plays alike", () => {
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
  const data = writeThreeAnimationClip(clip);
  // r187 AnimationClip.parse reads these tracks. The record holds the tracks as
  // it rewrites them, its samples of each one, and the position its mixer sets
  // after 0.4 s.
  const reference = recording("written tracks");
  expect(data.uuid).toMatch(/^[\da-f]{8}-[\da-f]{4}-4/);
  expect(writeThreeAnimationClip(clip).uuid).toBe(data.uuid);
  expect(data.tracks.map((t) => [t.name, t.type])).toEqual([
    [".opacity", "number"],
    [".position", "vector"],
    [".material.color", "color"],
    [".quaternion", "quaternion"],
    [".visible", "bool"],
    [".name", "string"],
    [".scale[x]", "number"],
  ]);
  expect(singlePrecision(data.tracks)).toEqual(reference.tracks);
  tracks.forEach((t, i) => compare(t, reference.samples[i]));
  expect(tracks[1].sample(0.4, new Vector3()).x).toBeCloseTo(reference.x, 4);
});
it("retains emitted author metadata, exact handles, remapped paths and RGB-only shape", () => {
  // The clip as r187 writes it.
  const reference = recording("scene clip");
  const imported = parseThreeAnimationClip(reference);
  expect(writeThreeAnimationClip(imported)).toEqual(reference);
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
  // The track as r187 reads and rewrites it, and its samples.
  const color = recording("written color handles");
  expect(singlePrecision(data.tracks)).toEqual(color.tracks);
  compare(bez, color.samples[0]);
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
  for (const [cls, count] of [
    ["AnimationClip", 11],
    ["KeyframeTrack", 14],
  ]) {
    // The public static and prototype methods of the r187 class.
    const names = recording(`${cls} methods`);
    const section = doc.split(`## ${cls} (${count})`)[1].split("\n## ")[0];
    const listed = section
      .split("\n")
      .filter((s) => s.startsWith("|"))
      .slice(2)
      .flatMap((s) => s.split("|")[1].trim().split(", "));
    expect(names).toHaveLength(count);
    expect(listed.sort()).toEqual(names.sort());
  }
});

it("binds re-exported tracks to the complete dotted node name in r187", () => {
  const nodeName = 'pilot."eye".transform.position';
  // The clip as r187 writes it. Its mixer resolves both tracks on a child with
  // this name: at 0.5 s position.y is 2 and rotation.z is 0.2.
  const reference = recording("dotted node name");
  const native = parseThreeAnimationClip(reference);
  const written = writeThreeAnimationClip(native);
  expect(written.tracks).toEqual(reference.tracks);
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
        interpolation: 2303, // three r187 InterpolateBezier

        settings: {
          inTangents: [0, 0.1, 0.6, 0.7],
          outTangents: [0.3, 0.4, 1.2, 0.9],
        },
      },
    ],
  };
  // The second visibility time, both visibility samples, the clip duration and
  // the rewritten opacity track from r187 AnimationClip.parse.
  const reference = recording("fractional frames");
  const clip = parseThreeAnimationClip(json);
  // 0.01 s lies between the results of one and two float32 conversions.
  for (const [i, t] of [0.01, reference.time].entries()) {
    expect(clip.tracks[0].sample(t, false)).toBe(reference.visible[i]);
  }
  expect(clip.duration).toBe(reference.duration);
  const written = writeThreeAnimationClip(clip).tracks[1];
  const expected = reference.opacity;
  expect(written.times).toEqual(expected.times);
  expect(written.values).toEqual(expected.values);
  expect(written.settings).toEqual(expected.settings);
});

it("matches KeyframeTrack serialization for stepped numeric keys", () => {
  const reference = recording("stepped numeric keys");
  const native = new AnimationTrack({
    path: ".opacity",
    adapter: numberAdapter,
    times: [0, 1, 2],
    values: [1, 0.5, 0],
    interpolation: "step",
  });
  expect(writeThreeAnimationTrack(native)).toEqual(reference);
});
