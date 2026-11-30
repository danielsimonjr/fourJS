import { expect, it, vi } from "vitest";
import { Group } from "@fourjs/scene";
import { Vector3 } from "@fourjs/math";
import {
  AnimationTargetGroup,
  AnimationActionMixer,
  AnimationMixer,
  AnimationTrack,
  AnimationClip,
  createBinding,
  numberAdapter,
  vector3Adapter,
  discreteAdapter,
  SceneAnimationTarget,
} from "../src/index.js";
const track = (path: string, end: number) =>
  new AnimationTrack({
    path,
    times: [0, 1],
    values: [0, end],
    adapter: numberAdapter,
  });
const clip = (...tracks: AnimationTrack<number>[]) =>
  new AnimationClip({ name: "pose", tracks });
it("samples each action track once for all active members and restores individual original poses", () => {
  const a = { x: 2, y: 4 },
    b = { x: 8, y: 9 },
    g = new AnimationTargetGroup(a, b, a);
  const first = track("x", 10),
    second = track("x", 30),
    y = track("y", 40),
    s1 = vi.spyOn(first, "sample"),
    s2 = vi.spyOn(second, "sample");
  const mixer = new AnimationActionMixer(g);
  mixer.action(clip(first, y)).setWeight(0.5).play();
  mixer.action(clip(second)).setWeight(0.5).play();
  mixer.advance(0.5);
  expect(a).toEqual({ x: 10, y: 12 });
  expect(b).toEqual(a);
  expect(s1).toHaveBeenCalledOnce();
  expect(s2).toHaveBeenCalledOnce();
  expect(g.size).toBe(2);
  expect(g.bindingCount).toBe(2);
  mixer.stopAll();
  expect(a).toEqual({ x: 2, y: 4 });
  expect(b).toEqual({ x: 8, y: 9 });
});
it("starts from an empty group, adds during playback, caches removed owners and rebinds explicitly uncached targets", () => {
  const g = new AnimationTargetGroup(),
    m = new AnimationActionMixer(g),
    c = clip(track("inner.x", 20));
  m.action(c).play();
  m.advance(0.25);
  const original = { x: 4 },
    a = { inner: original };
  g.add(a);
  m.advance(0.25);
  expect(original.x).toBe(10);
  g.remove(a);
  a.inner = { x: 77 };
  m.advance(0.1);
  expect(original.x).toBe(10);
  expect(g.size).toBe(0);
  expect(g.cachedSize).toBe(1);
  g.add(a);
  m.advance(0.1);
  expect(original.x).toBeCloseTo(14);
  expect(a.inner.x).toBe(77);
  g.uncache(a);
  expect(g.cachedSize).toBe(0);
  g.add(a);
  m.advance(0.1);
  expect(a.inner.x).toBeCloseTo(16);
  m.stopAll();
  expect(a.inner.x).toBe(77);
  expect(original.x).toBeCloseTo(14);
});
it("preserves independent writers when a member is taken over and releases claims after a single clip stops", () => {
  const a = { x: 2 },
    b = { x: 5 },
    g = new AnimationTargetGroup(a, b),
    c = clip(track("x", 20)),
    warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    const gm = new AnimationActionMixer(g);
    gm.action(c).play();
    gm.advance(0.2);
    const own = new AnimationActionMixer(a);
    own.action(clip(track("x", 80))).play();
    own.advance(0.5);
    gm.advance(0.2);
    expect(a.x).toBe(40);
    expect(b.x).toBe(8);
    gm.stopAll();
    expect(a.x).toBe(40);
    expect(b.x).toBe(5);
    own.stopAll();
    const single = new AnimationMixer(g).play(c);
    single.advance(0.3);
    single.stop();
    const count = warn.mock.calls.length;
    new AnimationMixer(b).play(c).stop();
    expect(warn).toHaveBeenCalledTimes(count);
  } finally {
    warn.mockRestore();
  }
});
it("validates new members atomically, supports inferred adapters and direct shared writes, and preserves null discrete values", () => {
  const a = { x: 1, tag: null },
    b = { x: 2, tag: "B" },
    g = new AnimationTargetGroup(a);
  const x = createBinding(g, "x");
  x.set(4);
  expect(a.x).toBe(4);
  expect(() => g.add(b, { x: "bad" })).toThrow(/incompatible/);
  expect(g.size).toBe(1);
  expect(g.cachedSize).toBe(1);
  expect(() => createBinding(g, "x", discreteAdapter)).toThrow(/mismatch/);
  expect(() => g.add(g)).toThrow(/individual/);
  expect(() => createBinding(new AnimationTargetGroup(), "x")).toThrow(/typed/);
  const t = createBinding(g, "tag", discreteAdapter);
  expect(t.get()).toBeNull();
  g.add(b);
  t.set("next");
  expect(b.tag).toBe("next");
  g.uncache(a, b);
  expect(t.get()).toBeUndefined();
  x.restore?.();
});
it("composes scene targets and protects each member's transform authority", () => {
  const a = new Group(),
    b = new Group();
  a.transformAuthority = "animation";
  b.transformAuthority = "physics";
  const g = new AnimationTargetGroup(a, b),
    c = new AnimationClip({
      name: "p",
      duration: 1,
      tracks: [
        new AnimationTrack({
          path: "transform.position",
          times: [0],
          values: [new Vector3(3, 2, 1)],
          adapter: vector3Adapter,
        }),
      ],
    });
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    const mixer = new AnimationActionMixer(g);
    mixer.action(c).play();
    mixer.advance(0.1);
    expect(a.position.x).toBe(3);
    expect(b.position.x).toBe(0);
    mixer.stopAll();
    expect(a.position.x).toBe(0);
  } finally {
    warn.mockRestore();
  }
  const root = new Group();
  a.name = "Hand";
  root.add(a);
  const wrapped = new AnimationTargetGroup(new SceneAnimationTarget(root));
  new AnimationMixer(wrapped)
    .play(clip(track("Hand.position.x", 8)))
    .advance(0.5);
  expect(a.position.x).toBe(4);
});

it("drops inactive channel subscriptions and rebinds retained handles against current members", () => {
  const a = { x: 2, y: 3 },
    g = new AnimationTargetGroup(a),
    x = createBinding(g, "x");
  const m = new AnimationActionMixer(g);
  m.action(clip(track("y", 7))).play();
  expect(() => g.uncacheBindings("x", "y")).toThrow(/active/);
  expect(g.bindingCount).toBe(2);
  g.uncacheBindings();
  expect(g.bindingCount).toBe(1);
  m.stopAll();
  g.uncacheBindings("y", "missing");
  g.uncache(a);
  const next = { x: 4 };
  g.add(next);
  expect(x.get()).toBe(4);
  g.uncacheBindings();
  x.set(8);
  expect(next.x).toBe(8);
});
