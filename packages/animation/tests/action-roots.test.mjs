import { it, expect } from "vitest";
import * as three from "three";
import {
  AnimationActionMixer,
  AnimationClip,
  AnimationTrack,
  numberAdapter,
} from "../src/index.ts";

it("matches independent optional roots, action state and restoration against the r187 mixer", () => {
  const roots = [{ x: 6 }, { x: 10 }],
    refs = roots.map(({ x }) => Object.assign(new three.Object3D(), { x }));
  const mixer = new AnimationActionMixer(roots[0]),
    oracle = new three.AnimationMixer(refs[0]);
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
  const rc = new three.AnimationClip("move", 1, [
    new three.NumberKeyframeTrack(".x", [0, 1], [0, 4]),
  ]);
  const a = mixer.action(clip),
    b = mixer.action(clip, "normal", roots[1]),
    ra = oracle.clipAction(rc),
    rb = oracle.clipAction(rc, refs[1]);
  const check = () => {
    for (const [i, [n, r]] of [
      [a, ra],
      [b, rb],
    ].entries()) {
      expect(n.scheduled).toBe(r.isScheduled());
      expect(n.running).toBe(r.isRunning());
      expect(roots[i].x).toBeCloseTo(refs[i].x, 7);
      expect(n.root).toBe(roots[i]);
      expect(r.getRoot()).toBe(refs[i]);
      expect(n.mixer).toBe(mixer);
      expect(r.getMixer()).toBe(oracle);
      expect(n.clip).toBe(clip);
      expect(r.getClip()).toBe(rc);
    }
  };
  const update = (dt) => {
    mixer.advance(dt);
    oracle.update(dt);
    check();
  };
  expect(mixer.existingAction(clip, "normal", roots[1])).toBe(b);
  a.play();
  ra.play();
  b.startAt(0.4).play();
  rb.startAt(0.4).play();
  check();
  update(0.1);
  update(0.4);
  b.paused = rb.paused = true;
  update(0.1);
  b.paused = rb.paused = false;
  b.setTimeScale(0);
  rb.setEffectiveTimeScale(0);
  update(0.1);
  mixer.uncacheRoot(roots[1]);
  oracle.uncacheRoot(refs[1]);
  check();
  expect(mixer.existingAction(clip, "normal", roots[1])).toBeUndefined();
  expect(mixer.existingAction(clip)).toBe(a);
  update(0.05);
  mixer.uncacheAction(clip);
  oracle.uncacheAction(rc);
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
    [three.AnimationMixer, 9],
    [three.AnimationAction, 24],
  ]) {
    const methods = Object.getOwnPropertyNames(type.prototype).filter(
      (k) =>
        k !== "constructor" &&
        !k.startsWith("_") &&
        typeof type.prototype[k] === "function",
    );
    const section = docs
      .split(`## ${type.name} (${count})`)[1]
      .split("\n## ")[0];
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
    const target = { x: 0 };
    const refTarget = Object.assign(new three.Object3D(), { x: 0 });
    const mixer = new AnimationActionMixer(target),
      reference = new three.AnimationMixer(refTarget);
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
    const refClip = new three.AnimationClip("pose", 10, [
      new three.NumberKeyframeTrack(".x", [0, 10], [0, 10]),
    ]);
    const action = mixer.action(clip).setTimeScale(speed).play(),
      ref = reference.clipAction(refClip).setEffectiveTimeScale(speed).play();
    action.time = ref.time = 4;
    const step = (dt) => {
      mixer.advance(dt);
      reference.update(dt);
      expect(action.time).toBeCloseTo(ref.time, 6);
      expect(target.x).toBeCloseTo(refTarget.x, 6);
      expect(action.effectiveTimeScale).toBeCloseTo(
        ref.getEffectiveTimeScale(),
        6,
      );
      expect(action.timeScale).toBe(ref.timeScale);
      expect(action.paused).toBe(ref.paused);
    };
    action.halt(1);
    ref.halt(1);
    step(0.25);
    step(1);
    action.paused = ref.paused = false;
    step(0.25);
    action.warp(speed, speed * 2, 1);
    ref.warp(speed, speed * 2, 1);
    action.paused = ref.paused = true;
    step(1.5);
    action.paused = ref.paused = false;
    step(0.25);
  },
);

it("uses the restored incoming rate on the update crossing a warped crossfade endpoint", () => {
  const mixer = new AnimationActionMixer({}),
    reference = new three.AnimationMixer(new three.Object3D());
  const clip = (duration) =>
    new AnimationClip({ name: "hold", duration, tracks: [] });
  const first = mixer.action(clip(10)).play(),
    second = mixer.action(clip(20)).setTimeScale(3).play();
  const a = reference.clipAction(new three.AnimationClip("a", 10, [])).play();
  const b = reference
    .clipAction(new three.AnimationClip("b", 20, []))
    .setEffectiveTimeScale(3)
    .play();
  first.crossFadeTo(second, 1, true);
  a.crossFadeTo(b, 1, true);
  for (const dt of [0.25, 1, 0.125]) {
    mixer.advance(dt);
    reference.update(dt);
    expect(second.time).toBeCloseTo(b.time, 6);
    expect(second.effectiveTimeScale).toBeCloseTo(b.getEffectiveTimeScale(), 6);
  }
});

it.each(["action", "root", "clip"])(
  "recaches a retained handle after %s eviction, matching r187",
  (kind) => {
    const root = { x: 2 },
      obj = Object.assign(new three.Object3D(), { x: 2 });
    const mixer = new AnimationActionMixer(root),
      oracle = new three.AnimationMixer(obj);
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
    const rc = new three.AnimationClip("retained", 1, [
      new three.NumberKeyframeTrack(".x", [0, 1], [2, 6]),
    ]);
    const a = mixer.action(clip),
      b = oracle.clipAction(rc);
    function evict() {
      if (kind === "action") {
        mixer.uncacheAction(clip);
        oracle.uncacheAction(rc);
      } else if (kind === "root") {
        mixer.uncacheRoot(root);
        oracle.uncacheRoot(obj);
      } else {
        mixer.uncache(clip);
        oracle.uncacheClip(rc);
      }
    }
    const sibling = new AnimationClip({
      name: "shared binding",
      tracks: clip.tracks,
    });
    const refSibling = rc.clone();
    mixer.action(sibling);
    oracle.clipAction(refSibling);
    evict();
    expect(mixer.existingAction(clip)).toBeUndefined();
    expect(oracle.existingAction(rc)).toBeNull();
    // Keep a live sibling binding during the pose comparison.
    mixer.action(sibling).setWeight(0).play();
    oracle.clipAction(refSibling).setEffectiveWeight(0).play();
    a.play();
    b.play();
    expect(mixer.action(clip)).toBe(a);
    expect(oracle.clipAction(rc)).toBe(b);
    mixer.advance(0.5);
    oracle.update(0.5);
    expect(root.x).toBe(obj.x);
    a.stop();
    b.stop();
    mixer.stopAll();
    oracle.stopAllAction();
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
  const roots = [{ x: 0 }, { x: 0 }, { x: 0 }],
    refs = roots.map(() => Object.assign(new three.Object3D(), { x: 0 }));
  const mixer = new AnimationActionMixer(roots[0]),
    reference = new three.AnimationMixer(refs[0]);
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
  const refClip = new three.AnimationClip("seek", 8, [
    new three.NumberKeyframeTrack(".x", [0, 8], [0, 8]),
  ]);
  const actions = roots.map((root) => mixer.action(clip, "normal", root));
  const refActions = refs.map((root) => reference.clipAction(refClip, root));
  actions[0].play();
  refActions[0].play();
  for (let i = 0; i < actions.length; i++)
    actions[i].time = refActions[i].time = 5;
  mixer.uncacheRoot(roots[2]);
  reference.uncacheRoot(refs[2]);
  actions[2].time = refActions[2].time = 7;
  mixer.timeScale = reference.timeScale = 0.5;
  mixer.setTime(2);
  reference.setTime(2);
  expect(actions.map((a) => a.time)).toEqual(refActions.map((a) => a.time));
  expect(actions.map((a) => a.time)).toEqual([1, 0, 7]);
  actions[1].play();
  refActions[1].play();
  mixer.advance(0.5);
  reference.update(0.5);
  expect(roots.map((root) => root.x)).toEqual(refs.map((root) => root.x));
});
