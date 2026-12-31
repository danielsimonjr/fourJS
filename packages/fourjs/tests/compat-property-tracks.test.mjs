import { expect, it } from "vitest";
import * as F from "../src/compat/three.js";

it("samples discrete keys in either direction and keeps typed, independently editable buffers", () => {
  for (const [Track, values] of [
    [F.BooleanKeyframeTrack, [false, false, false, true]],
    [F.StringKeyframeTrack, ["", "", "", "end"]],
  ]) {
    const track = new Track(".key", [0, 1, 2, 3], values);
    expect(track).toBeInstanceOf(F.KeyframeTrack);
    expect(track.values).not.toBe(values);
    const output = [];
    const sample = track.createInterpolant(output);
    expect(sample.evaluate(3)).toBe(output);
    expect(output).toEqual([values[3]]);
    for (const time of [10, -1, 2.99, 1, 0, 3]) {
      expect(sample.evaluate(time)).toEqual([values[time >= 3 ? 3 : 0]]);
    }
    expect(track.getInterpolation()).toBe(F.InterpolateDiscrete);
    expect(() => track.setInterpolation(F.InterpolateLinear)).toThrow();
    const copy = track.clone().optimize();
    expect([...copy.times]).toEqual([0, 2, 3]);
    expect(copy.trim(1, 3).shift(-2).scale(2).values).toEqual([
      values[2],
      values[3],
    ]);
    expect(track.values).toEqual(values);
    expect(
      new Track("key", [0], [values[0]]).createInterpolant().evaluate(12),
    ).toEqual([values[0]]);
  }
});

it("binds names, visibility and RGB to live material and light values and restores the rest pose", () => {
  const scene = new F.Scene(),
    mesh = new F.Mesh(
      new F.BoxGeometry(),
      new F.MeshBasicMaterial({ color: 0x0000ff }),
    ),
    sun = new F.HemisphereLight(0x000000, 0x000000);
  mesh.name = "prop";
  sun.name = "sun";
  scene.add(mesh, sun);
  const color = mesh.material.color;
  const keys = [1, 0, 0, 0, 1, 0];
  const clip = new F.AnimationClip("display", 2, [
    new F.ColorKeyframeTrack("prop.material.color", [0, 1], keys),
    new F.ColorKeyframeTrack("sun.groundColor", [0, 1], keys),
    new F.ColorKeyframeTrack("sun.color", [0, 1], keys),
    new F.BooleanKeyframeTrack("prop.visible", [0, 1], [false, true]),
    new F.StringKeyframeTrack("prop.name", [0, 1], ["", "shown"]),
  ]);
  const [loaded] = new F.AnimationLoader().parse([
    JSON.parse(JSON.stringify(clip)),
  ]);
  expect(loaded.toJSON()).toEqual(clip.toJSON());
  const mixer = new F.AnimationMixer(scene);
  const action = mixer.clipAction(loaded).play();
  mixer.update(0.5);
  expect(mesh.visible).toBe(false);
  expect(mesh.name).toBe("");
  expect(mesh.material.color).toBe(color);
  expect([...color.native]).toEqual([0.5, 0.5, 0]);
  expect(mesh.material.native.color).toEqual([0.5, 0.5, 0, 1]);
  expect([...sun.groundColor.native]).toEqual([0.5, 0.5, 0]);
  expect([...sun.color.native]).toEqual([0.5, 0.5, 0]);
  mixer.update(0.5);
  expect(mesh.name).toBe("shown");
  expect(mesh.visible).toBe(true);
  expect([...color.native]).toEqual([0, 1, 0]);
  action.stop();
  expect(mesh.name).toBe("prop");
  expect(mesh.visible).toBe(true);
  expect([...color.native]).toEqual([0, 0, 1]);
  expect(mesh.material.native.color).toEqual([0, 0, 1, 1]);
  expect([...sun.color.native]).toEqual([0, 0, 0]);
});

it("parses sparse stepped legacy keys and keeps discrete samples intact during additive conversion", () => {
  const clip = F.AnimationClip.parse({
    fps: 8,
    tracks: [
      {
        name: ".visible",
        type: "boolean",
        keys: [
          { time: 0, value: true },
          { time: 6 },
          { time: 8, value: false },
        ],
      },
      {
        name: ".name",
        type: "string",
        times: [0, 8],
        values: ["a", "b"],
        interpolation: F.InterpolateDiscrete,
      },
      {
        name: ".color",
        type: "color",
        times: [0, 8],
        values: [1, 0, 0, 0, 1, 0],
      },
    ],
  });
  const converted = F.AnimationUtils.makeClipAdditive(clip.clone());
  expect(converted.tracks[0].values).toEqual([true, false]);
  expect(converted.tracks[1].values).toEqual(["a", "b"]);
  expect([...converted.tracks[2].values]).toEqual([0, 0, 0, -1, 1, 0]);
  const cut = F.AnimationUtils.subclip(clip, "end", 8, 16, 8);
  expect(cut.tracks[1].values).toEqual(["b"]);
  expect([...cut.tracks[1].times]).toEqual([0]);
});

it("rejects malformed samples and unrelated object paths before caching the action", () => {
  for (const spec of [
    { type: "bool", values: [0] },
    { type: "bool", values: [true], settings: {} },
    { type: "bool", values: [true], interpolation: F.InterpolateLinear },
    { type: "string", values: ["a", "b"] },
    { type: "string", values: ["a", "b"], times: [1, 0] },
    { type: "string", values: [{}] },
    { type: "color", values: [1, 0] },
  ])
    expect(() =>
      F.AnimationClip.parse({ tracks: [{ name: "x", times: [0], ...spec }] }),
    ).toThrow();
  const root = new F.Object3D(),
    mixer = new F.AnimationMixer(root);
  for (const track of [
    new F.StringKeyframeTrack(".uuid", [0], ["x"]),
    new F.StringKeyframeTrack(".constructor.name", [0], ["x"]),
    new F.BooleanKeyframeTrack(".name", [0], [false]),
    ...[".color", ".material.color", ".material[0].color", ".name"].map(
      (name) => new F.ColorKeyframeTrack(name, [0], [1, 0, 0]),
    ),
  ]) {
    const clip = new F.AnimationClip("bad", 1, [track]);
    expect(() => mixer.clipAction(clip)).toThrow();
    expect(mixer.existingAction(clip)).toBeNull();
  }
});
