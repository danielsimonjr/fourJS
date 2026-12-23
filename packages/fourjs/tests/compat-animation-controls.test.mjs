import { AnimationClip as NativeClip } from "@fourjs/animation";
import { expect, it } from "vitest";
import * as anim from "../src/compat/animation.js";
import { Object3D } from "../src/compat/object3d.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

const F = { ...anim, Object3D };

function make(api) {
  const root = new api.Object3D(),
    mixer = new api.AnimationMixer(root);
  const clip = new api.AnimationClip("walk", -1, [
    new api.NumberKeyframeTrack(".position[x]", [0, 2], [0, 8]),
  ]);
  root.animations = [clip];
  return { root, mixer, clip, action: mixer.clipAction(clip) };
}

it("keeps scheduled playback, fades, warps, synchronization and cancellation in step with r187", () => {
  function run(api) {
    const { root, mixer, action, clip } = make(api);
    const other = mixer.clipAction(clip.clone());
    expect(mixer.getRoot()).toBe(root);
    action.loop = api.LoopRepeat;
    action.repetitions = 3;
    action.timeScale = 1;
    action.weight = 0.75;
    action.clampWhenFinished = true;
    expect([action.loop, action.repetitions, action.clampWhenFinished]).toEqual(
      [2201, 3, true] /* three r187 LoopRepeat */,
    );
    const values = [];
    function sample(dt) {
      mixer.update(dt);
      values.push(
        mixer.time,
        mixer.timeScale,
        root.position.x,
        action.time,
        action.timeScale,
        action.weight,
        action.getEffectiveTimeScale(),
        action.getEffectiveWeight(),
        Number(action.enabled),
        Number(action.paused),
        Number(action.isRunning()),
      );
    }
    action.startAt(0.5).play();
    sample(0.25);
    sample(0.5);
    action.setEffectiveWeight(0.5).setEffectiveTimeScale(1).fadeIn(0.5);
    sample(0.25);
    action.stopFading().warp(1, 2, 1);
    sample(0.5);
    action.stopWarping().setDuration(4).fadeOut(1);
    sample(0.25);
    other.syncWith(action);
    expect(other.time).toBe(action.time);
    expect(other.timeScale).toBe(action.timeScale);
    action.stopFading().setEffectiveTimeScale(1).halt(1);
    sample(0.25);
    sample(0.875);
    mixer.stopAllAction();
    return values;
  }
  const ref = recording("scheduled playback");
  run(F).forEach((v, i) => expect(v).toBeCloseTo(ref[i], 5));
});

it("keeps copied keys and metadata independent when editing a clip and evicting actions", () => {
  const { root, mixer, clip, action } = make(F);
  clip.userData = { labels: ["walk"] };
  const copy = clip.clone();
  copy.name = "later";
  copy.tracks[0].shift(1).scale(2);
  copy.tracks[0].values[0] = 42;
  copy.userData.labels.push("later");
  copy.resetDuration();
  expect(copy.duration).toBe(6);
  expect(clip.duration).toBe(2);
  expect([...clip.tracks[0].values]).toEqual([0, 8]);
  expect(clip.userData.labels).toEqual(["walk"]);
  expect(F.AnimationClip.findByName([clip, copy], "later")).toBe(copy);
  const retained = mixer.clipAction(copy);
  action.play();
  mixer.update(0.5);
  expect(root.position.x).toBeCloseTo(2);
  mixer.uncacheAction("walk");
  expect(root.position.x).toBe(0);
  expect(action.isScheduled()).toBe(false);
  expect(mixer.existingAction(copy)).toBe(retained);
  mixer.uncacheAction("missing");
  const rebound = mixer.clipAction(clip);
  expect(rebound).not.toBe(action);
  mixer.uncacheClip(copy);
  expect(mixer.existingAction(clip)).toBe(rebound);
  mixer.uncacheRoot(root);
});

it("parses anonymous and additive transforms and rejects invalid controls before playback", () => {
  const data = {
    tracks: [
      { type: "float", name: ".position[y]", times: [0, 1], values: [0, 2] },
    ],
  };
  const parsed = F.AnimationClip.parse(data);
  expect(parsed.name).toBe("");
  expect(parsed.duration).toBe(1);
  expect(parsed.blendMode).toBe(2500);
  const root = new Object3D(),
    mixer = new F.AnimationMixer(root);
  root.position.y = 3;
  const additive = F.AnimationClip.parse({
    ...data,
    blendMode: 2501,
  });
  const action = mixer.clipAction(additive);
  expect(() => action.setLoop(-1)).toThrow(/loop/);
  expect(() => F.AnimationClip.parse({ ...data, blendMode: -1 })).toThrow(
    /blend/,
  );
  expect(() => F.AnimationClip.parse({ ...data, fps: -1 })).toThrow(/frame/);
  expect(() => new F.VectorKeyframeTrack("", [], [])).toThrow(/named/);
  expect(() => new F.NumberKeyframeTrack("x", [0, 1], [2, 3, 4])).toThrow(
    /equally/,
  );
  action.play();
  mixer.update(0.25);
  expect(root.position.y).toBeCloseTo(3.5);
  action.stop();
  expect(root.position.y).toBeCloseTo(3);
});

it("leaves sparse input untouched and only forwards events from compatibility actions", () => {
  const source = {
    name: "rise",
    fps: 4,
    tracks: [
      {
        name: ".position[y]",
        type: "number",
        keys: [{ time: 0, value: 2 }, { time: 1 }, { time: 4, value: 6 }],
      },
    ],
  };
  const input = structuredClone(source);
  const clip = F.AnimationClip.parse(input);
  expect(input).toEqual(source);
  expect([...clip.tracks[0].times]).toEqual([0, 1]);
  const root = new Object3D(),
    mixer = new F.AnimationMixer(root);
  const seen = [];
  mixer.addEventListener("loop", (event) => seen.push(event.action));
  const action = mixer.clipAction(clip).play();
  const clock = mixer.native
    .action(new NativeClip({ name: "clock", duration: 0.5, tracks: [] }))
    .play();
  mixer.update(0.75);
  expect(clock.time).toBe(0.25);
  expect(root.position.y).toBeCloseTo(5);
  expect(seen).toEqual([]);
  mixer.update(0.5);
  expect(seen).toEqual([action]);
  mixer.stopAllAction();
});
