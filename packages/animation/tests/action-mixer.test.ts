import { expect, it, vi } from "vitest";
import { Group } from "@fourjs/scene";
import { Quaternion, Vector3 } from "@fourjs/math";
import {
  AnimationActionMixer,
  AnimationClip,
  AnimationTrack,
  numberAdapter,
  booleanAdapter,
  quaternionAdapter,
  vector3Adapter,
} from "../src/index.js";

function clip(start: number, end = start, duration = 1, path = "x") {
  return new AnimationClip({
    name: "ramp",
    duration,
    tracks: [
      new AnimationTrack({
        path,
        adapter: numberAdapter,
        times: [0, duration || 1],
        values: [start, end],
      }),
    ],
  });
}
it("normalizes overlapping weights per property, fills residual weight from the rest pose, and applies additive actions last", () => {
  const target = { x: 4, y: 12 },
    m = new AnimationActionMixer(target);
  const a = m.action(clip(10)).setWeight(0.25).play(),
    b = m.action(clip(30)).setWeight(0.25).play();
  const add = m.action(clip(8), "additive").setWeight(0.5).play();
  const y = m
    .action(clip(0, 0, 1, "y"))
    .setWeight(0.25)
    .play();
  m.advance(0);
  expect(target).toEqual({ x: 16, y: 9 });
  a.setWeight(1);
  b.setWeight(3);
  m.advance(0);
  expect(target.x).toBe(29);
  add.stop();
  m.advance(0);
  expect(target.x).toBe(25);
  y.stop();
  expect(target.y).toBe(12);
  m.stopAll();
  expect(target).toEqual({ x: 4, y: 12 });
  expect(m.state).toBe("idle");
  expect(m.finished).toBe(false);
});
it("caches each clip and blend mode, seeks, releases on uncache, and safely overrides duplicate tracks", () => {
  const t = { x: 8 },
    m = new AnimationActionMixer(t),
    c = clip(0, 10, 2);
  const a = m.action(c);
  expect(m.action(c)).toBe(a);
  expect(m.existingAction(c, "additive")).toBeUndefined();
  expect(m.action(c, "additive")).not.toBe(a);
  a.play().play();
  m.advance(0.4);
  m.setTime(1);
  expect(t.x).toBe(5);
  expect(m.time).toBe(1);
  m.uncache(c);
  expect(t.x).toBe(8);
  expect(m.existingAction(c)).toBeUndefined();
  expect(a.scheduled).toBe(false);
  m.uncache(c);
  const duplicate = new AnimationClip({
    name: "duplicate",
    tracks: [...clip(20).tracks, ...clip(30).tracks],
  });
  m.action(duplicate).play();
  m.advance(0);
  expect(t.x).toBe(30);
  m.stopAll();
});
it("supports signed speed, finite ping-pong, and completion listeners that release actions after the pose is written", () => {
  const t = { x: 4 },
    events: string[] = [];
  const m = new AnimationActionMixer(t, (event) => {
    events.push(
      event.type === "finished"
        ? "done" + event.direction
        : "loop" + event.loopDelta,
    );
    if (event.type === "finished") expect(t.x).toBe(0);
  });
  const a = m.action(clip(0, 10)).setLoop("pingpong", 2);
  a.clampWhenFinished = true;
  a.play();
  m.advance(1.25);
  expect(t.x).toBe(7.5);
  m.advance(0.75);
  expect(t.x).toBe(0);
  expect(events).toEqual(["loop1", "done1"]);
  expect(a.paused).toBe(true);
  m.advance(0.5);
  expect(events).toHaveLength(2);
  a.stop().setLoop("repeat").setTimeScale(-1).play();
  m.advance(0.25);
  expect(t.x).toBe(7.5);
  expect(events.at(-1)).toBe("loop-1");
  a.setTimeScale(1);
  m.timeScale = -1;
  m.advance(0.25);
  expect(t.x).toBe(5);
  m.stopAll();
});
it("schedules delayed starts, pauses local time, and fades and warps independently on mixer time", () => {
  const t = { x: 1 },
    m = new AnimationActionMixer(t);
  const a = m
    .action(clip(2, 12, 10))
    .startAt(2)
    .play();
  m.advance(1);
  expect(t.x).toBe(2);
  m.advance(1.5);
  expect(t.x).toBe(2.5);
  a.paused = true;
  m.advance(1);
  expect(t.x).toBe(2.5);
  a.paused = false;
  a.warp(1, 3, 2);
  m.advance(1);
  expect(a.effectiveTimeScale).toBe(2);
  expect(t.x).toBe(4.5);
  m.advance(1);
  expect(a.timeScale).toBe(3);
  a.halt(1);
  m.advance(1);
  expect(a.paused).toBe(true);
  a.fadeOut(2);
  m.advance(1);
  expect(a.effectiveWeight).toBe(0.5);
  m.advance(1);
  expect(a.enabled).toBe(false);
  expect(t.x).toBe(1);
  a.reset().setDuration(5).play();
  expect(a.timeScale).toBe(2);
  m.advance(0.5);
  expect(t.x).toBe(3);
});
it("crossfades different durations with optional warping, and cancels pending envelopes on manual changes", () => {
  const t = { x: 0 },
    m = new AnimationActionMixer(t),
    a = m.action(clip(2, 2, 2)).play(),
    b = m.action(clip(10, 10, 4));
  a.crossFadeTo(b, 2, true);
  m.advance(1);
  expect(t.x).toBe(6);
  expect(a.effectiveTimeScale).toBe(0.75);
  expect(b.effectiveTimeScale).toBe(1.5);
  m.advance(1);
  expect(t.x).toBe(10);
  m.advance(0);
  expect(b.effectiveTimeScale).toBe(1);
  a.syncWith(b);
  expect(a.time).toBe(b.time);
  expect(a.timeScale).toBe(b.timeScale);
  b.fadeOut(4).stopFading().warp(2, 9, 4).stopWarping();
  m.advance(0);
  expect(b.effectiveWeight).toBe(1);
  expect(b.effectiveTimeScale).toBe(1);
  m.stopAll();
});
it("slerps normal quaternion poses, composes additive rotation and preserves mutable target identity", () => {
  const q = (angle: number) =>
    new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), angle);
  const rotation = q(0),
    t = { rotation },
    m = new AnimationActionMixer(t);
  const rotClip = (angle: number) =>
    new AnimationClip({
      name: "yaw",
      duration: 2,
      tracks: [
        new AnimationTrack({
          path: "rotation",
          adapter: quaternionAdapter,
          times: [0],
          values: [q(angle)],
        }),
      ],
    });
  m.action(rotClip(Math.PI)).setWeight(0.5).play();
  m.action(rotClip(Math.PI / 2), "additive")
    .setWeight(0.5)
    .play();
  m.advance(0.1);
  expect(t.rotation).toBe(rotation);
  expect(rotation.angleTo(q((3 * Math.PI) / 4))).toBeLessThan(1e-6);
  m.stopAll();
  expect(rotation.angleTo(q(0))).toBeLessThan(1e-6);
});
it("selects discrete values by weight, protects transform authority and leaves stolen channels to the latest writer", () => {
  const n = new Group();
  n.transformAuthority = "animation";
  const m = new AnimationActionMixer(n);
  const c = new AnimationClip({
    name: "pos",
    duration: 1,
    tracks: [
      new AnimationTrack({
        path: "transform.position",
        adapter: vector3Adapter,
        times: [0],
        values: [new Vector3(2, 3, 4)],
      }),
    ],
  });
  m.action(c).play();
  m.advance(0.2);
  expect(n.transform.position.x).toBe(2);
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    n.transformAuthority = "physics";
    m.stopAll();
    expect(n.transform.position.x).toBe(2);
    const t = { x: 3 },
      m1 = new AnimationActionMixer(t),
      m2 = new AnimationActionMixer(t);
    m1.action(clip(9)).play();
    m2.action(clip(12)).play();
    m2.advance(0);
    m1.stopAll();
    expect(t.x).toBe(12);
    m2.stopAll();
  } finally {
    warn.mockRestore();
  }
  const flag = { on: false },
    b = new AnimationActionMixer(flag);
  const act = b
    .action(
      new AnimationClip({
        name: "flag",
        duration: 2,
        tracks: [
          new AnimationTrack({
            path: "on",
            adapter: booleanAdapter,
            times: [0],
            values: [true],
            interpolation: "step",
          }),
        ],
      }),
    )
    .setWeight(0.25)
    .play();
  b.advance(0);
  expect(flag.on).toBe(false);
  act.setWeight(0.75);
  b.advance(0);
  expect(flag.on).toBe(true);
  b.stopAll();
});
it("rejects invalid controls and failed clip bindings before claiming a partial pose", () => {
  const t = { x: 2 },
    m = new AnimationActionMixer(t),
    a = m.action(clip(1)),
    b = new AnimationActionMixer(t).action(clip(2));
  for (const f of [
    () => a.setLoop("repeat", -1),
    () => a.setWeight(-1),
    () => a.setTimeScale(NaN),
    () => a.setDuration(0),
    () => a.fadeIn(-1),
    () => a.warp(1, Infinity, 1),
    () => a.startAt(NaN),
    () => a.crossFadeTo(b, 1),
    () => m.advance(Infinity),
    () => m.setTime(NaN),
  ])
    expect(f).toThrow();
  const zero = m.action(clip(1, 1, 0));
  expect(() => a.crossFadeTo(zero, 1, true)).toThrow();
  expect(() => a.crossFadeTo(zero, -1)).toThrow();
  const bad = new AnimationClip({
    name: "bad",
    tracks: [...clip(4).tracks, ...clip(5, 5, 1, "missing.value").tracks],
  });
  expect(() => m.action(bad).play()).toThrow();
  expect(m.state).toBe("idle");
  zero.setLoop("once").play();
  m.advance(1);
  expect(zero.enabled).toBe(false);
  expect(t.x).toBe(2);
  m.stopAll();
});
