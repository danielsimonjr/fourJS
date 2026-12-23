import { it, expect } from "vitest";
import {
  AnimationActionMixer,
  AnimationClip,
  AnimationTrack,
  numberAdapter,
} from "../src/index.ts";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it("matches independent optional roots, action state and restoration against the r187 mixer", () => {
  const roots = [{ x: 6 }, { x: 10 }];
  // The r187 state of both actions at each check below.
  const checks = recording("independent roots").values();
  const mixer = new AnimationActionMixer(roots[0]);
  const clip = new AnimationClip({
    name: "move",
    tracks: [
      new AnimationTrack({
        path: "x",
        adapter: numberAdapter,
        times: [0, 1],
        values: [0, 4],
      }),
    ],
  });
  const a = mixer.action(clip),
    b = mixer.action(clip, "normal", roots[1]);
  const check = () => {
    const expected = checks.next().value;
    for (const [i, n] of [a, b].entries()) {
      expect(n.scheduled).toBe(expected[i].scheduled);
      expect(n.running).toBe(expected[i].running);
      expect(roots[i].x).toBeCloseTo(expected[i].x, 7);
      expect(n.root).toBe(roots[i]);
      expect(n.mixer).toBe(mixer);
      expect(n.clip).toBe(clip);
    }
  };
  const update = (dt) => {
    mixer.advance(dt);
    check();
  };
  expect(mixer.existingAction(clip, "normal", roots[1])).toBe(b);
  a.play();
  b.startAt(0.4).play();
  check();
  update(0.1);
  update(0.4);
  b.paused = true;
  update(0.1);
  b.paused = false;
  b.setTimeScale(0);
  update(0.1);
  mixer.uncacheRoot(roots[1]);
  check();
  expect(mixer.existingAction(clip, "normal", roots[1])).toBeUndefined();
  expect(mixer.existingAction(clip)).toBe(a);
  update(0.05);
  mixer.uncacheAction(clip);
  check();
  expect(mixer.existingAction(clip)).toBeUndefined();
  mixer.uncacheRoot({}).uncacheAction(clip).uncache(clip);
});
it("releases exactly the requested clip, root and blend mode", () => {
  const x = { n: 2 },
    y = { n: 4 };
  const mixer = new AnimationActionMixer(x);
  const clip = (n) =>
    new AnimationClip({
      name: String(n),
      tracks: [
        new AnimationTrack({
          path: "n",
          adapter: numberAdapter,
          times: [0],
          values: [n],
        }),
      ],
    });
  const c = clip(5),
    other = clip(8);
  const normal = mixer.action(c).play(),
    additive = mixer.action(c, "additive").play(),
    yNormal = mixer.action(c, "normal", y).play(),
    yOther = mixer.action(other, "normal", y).play();
  mixer.advance(0);
  expect(x.n).toBe(10);
  mixer.uncacheAction(c, "additive");
  expect(additive.scheduled).toBe(false);
  mixer.advance(0);
  expect(x.n).toBe(5);
  mixer.uncache(c);
  expect(normal.scheduled).toBe(false);
  expect(yNormal.scheduled).toBe(false);
  expect(yOther.scheduled).toBe(true);
  mixer.advance(0);
  expect(x.n).toBe(2);
  expect(y.n).toBe(8);
  mixer.uncacheRoot(y);
  expect(y.n).toBe(4);
  expect(mixer.state).toBe("idle");
});

it("lists every public mixer and action callable in the scoped ledger", async () => {
  const { readFile } = await import("node:fs/promises");
  const docs = await readFile(
    new URL(
      "../../../docs/guides/three-animation-functions.md",
      import.meta.url,
    ),
    "utf8",
  );
  for (const [type, count] of [
    ["AnimationMixer", 9],
    ["AnimationAction", 24],
  ]) {
    // The public methods on the r187 class prototype.
    const methods = recording(`${type} methods`);
    const section = docs.split(`## ${type} (${count})`)[1].split("\n## ")[0];
    const rows = section
      .split("\n")
      .filter((line) => line.startsWith("|"))
      .slice(2);
    expect(
      rows.flatMap((line) => line.split("|")[1].trim().split(", ")).sort(),
    ).toEqual(methods.sort());
    expect(methods).toHaveLength(count);
  }
});

it.each([2, -1.5])(
  "resumes the configured rate after a halt at speed %s, as r187 does",
  (speed) => {
    // The r187 state after each step.
    const frames = recording(`halt at speed ${speed}`).values();
    const target = { x: 0 };
    const mixer = new AnimationActionMixer(target);
    const clip = new AnimationClip({
      name: "pose",
      tracks: [
        new AnimationTrack({
          path: "x",
          adapter: numberAdapter,
          times: [0, 10],
          values: [0, 10],
        }),
      ],
    });
    const action = mixer.action(clip).setTimeScale(speed).play();
    action.time = 4;
    const step = (dt) => {
      const expected = frames.next().value;
      mixer.advance(dt);
      expect(action.time).toBeCloseTo(expected.time, 6);
      expect(target.x).toBeCloseTo(expected.x, 6);
      expect(action.effectiveTimeScale).toBeCloseTo(
        expected.effectiveTimeScale,
        6,
      );
      expect(action.timeScale).toBe(expected.timeScale);
      expect(action.paused).toBe(expected.paused);
    };
    action.halt(1);
    step(0.25);
    step(1);
    action.paused = false;
    step(0.25);
    action.warp(speed, speed * 2, 1);
    action.paused = true;
    step(1.5);
    action.paused = false;
    step(0.25);
  },
);

it("uses the restored incoming rate on the update crossing a warped crossfade endpoint", () => {
  const steps = [0.25, 1, 0.125];
  // Time and rate of the incoming r187 action after each step.
  const frames = recording("warped crossfade");
  const mixer = new AnimationActionMixer({});
  const clip = (duration) =>
    new AnimationClip({ name: "hold", duration, tracks: [] });
  const first = mixer.action(clip(10)).play(),
    second = mixer.action(clip(20)).setTimeScale(3).play();
  first.crossFadeTo(second, 1, true);
  for (const [i, dt] of steps.entries()) {
    mixer.advance(dt);
    expect(second.time).toBeCloseTo(frames[i].time, 6);
    expect(second.effectiveTimeScale).toBeCloseTo(frames[i].timeScale, 6);
  }
});

it.each(["action", "root", "clip"])(
  "recaches a retained handle after %s eviction, matching r187",
  (kind) => {
    // The r187 pose half a second after the evicted handle plays again.
    const expected = recording(`replay after ${kind} eviction`);
    const root = { x: 2 };
    const mixer = new AnimationActionMixer(root);
    const clip = new AnimationClip({
      name: "retained",
      tracks: [
        new AnimationTrack({
          path: "x",
          adapter: numberAdapter,
          times: [0, 1],
          values: [2, 6],
        }),
      ],
    });
    const a = mixer.action(clip);
    function evict() {
      if (kind === "action") mixer.uncacheAction(clip);
      else if (kind === "root") mixer.uncacheRoot(root);
      else mixer.uncache(clip);
    }
    const sibling = new AnimationClip({
      name: "shared binding",
      tracks: clip.tracks,
    });
    mixer.action(sibling);
    evict();
    expect(mixer.existingAction(clip)).toBeUndefined();
    // Keep a live sibling binding during the pose comparison.
    mixer.action(sibling).setWeight(0).play();
    a.play();
    expect(mixer.action(clip)).toBe(a);
    mixer.advance(0.5);
    expect(root.x).toBe(expected);
    a.stop();
    mixer.stopAll();
    evict();
    expect(root.x).toBe(2);
    expect(mixer.existingAction(clip)).toBeUndefined();
  },
);

it("releases both handles if a previously evicted action and its replacement are playing", () => {
  const mixer = new AnimationActionMixer({});
  const clip = new AnimationClip({ name: "shared", duration: 1, tracks: [] });
  const original = mixer.action(clip);
  mixer.uncacheAction(clip);
  const replacement = mixer.action(clip).play();
  original.play();
  expect(mixer.existingAction(clip)).toBe(original);
  mixer.uncacheAction(clip);
  expect(replacement.scheduled || original.scheduled).toBe(false);
  expect(mixer.state).toBe("idle");
});

it("absolute seeking resets inactive cached clocks across roots before later playback", () => {
  // r187 action times after the seek and poses after the later update.
  const reference = recording("absolute seek");
  const roots = [{ x: 0 }, { x: 0 }, { x: 0 }];
  const mixer = new AnimationActionMixer(roots[0]);
  const clip = new AnimationClip({
    name: "seek",
    tracks: [
      new AnimationTrack({
        path: "x",
        adapter: numberAdapter,
        times: [0, 8],
        values: [0, 8],
      }),
    ],
  });
  const actions = roots.map((root) => mixer.action(clip, "normal", root));
  actions[0].play();
  for (const action of actions) action.time = 5;
  mixer.uncacheRoot(roots[2]);
  actions[2].time = 7;
  mixer.timeScale = 0.5;
  mixer.setTime(2);
  expect(actions.map((a) => a.time)).toEqual(reference.times);
  expect(actions.map((a) => a.time)).toEqual([1, 0, 7]);
  actions[1].play();
  mixer.advance(0.5);
  expect(roots.map((root) => root.x)).toEqual(reference.x);
});
