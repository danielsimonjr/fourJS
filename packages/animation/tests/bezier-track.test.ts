import { expect, it } from "vitest";
import { Vector2, Quaternion } from "@fourjs/math";
import {
  BezierKeyframeTrack,
  AnimationClip,
  AnimationMixer,
  numberAdapter,
  vector2Adapter,
  quaternionAdapter,
  booleanAdapter,
  optimizeClip,
  subclip,
} from "../src/index.js";
const cubic = (u: number, a: number, b: number, c: number, d: number) =>
  (1 - u) ** 3 * a +
  3 * (1 - u) ** 2 * u * b +
  3 * (1 - u) * u * u * c +
  u ** 3 * d;
it("recovers the time parameter for asymmetric handles, including flat derivatives and negative/clamped times", () => {
  const options = {
    path: "x",
    times: [-2, 1, 4],
    values: [0, 10, 0],
    adapter: numberAdapter,
    inHandles: [-2, 0, 0.95, -2, 4, 1],
    outHandles: [-0.5, 6, 1, 18, 4, 0],
  };
  const t = new BezierKeyframeTrack(options);
  for (let i = 0; i <= 100; i++) {
    const u = i / 100;
    expect(t.sample(cubic(u, -2, -0.5, 0.95, 1), 0)).toBeCloseTo(
      cubic(u, 0, 6, -2, 10),
      8,
    );
    expect(t.sample(cubic(u, 1, 1, 4, 4), 0)).toBeCloseTo(
      cubic(u, 10, 18, 1, 0),
      8,
    );
  }
  expect(t.sample(-20, 0)).toBe(0);
  expect(t.sample(20, 0)).toBe(0);
  const clone = t.clone("y");
  clone.inHandles[0] = 22;
  expect(t.inHandles[0]).toBe(-2);
  expect(clone.path).toBe("y");
  const retimed = t.retime(3, 7);
  expect(retimed.outHandles[0]).toBe(5.5);
  for (const time of [-2, -1, 0.5, 1, 1.5, 3.8])
    expect(retimed.sample(3 * time + 7, 0)).toBeCloseTo(t.sample(time, 0), 9);
  const trimmed = t.trim(0.9, 4);
  expect(trimmed.times).toEqual([1, 4]);
  expect(trimmed.sample(2, 0)).toBeCloseTo(t.sample(2, 0), 10);
  expect(t.trim(1.5, 2.5).sample(2, 0)).toBe(10);
});
it("solves each component's separate clock and preserves the curve through the native mixer, subclip, and optimizer", () => {
  const v = new Vector2(),
    target = { v };
  const t = new BezierKeyframeTrack({
    path: "v",
    adapter: vector2Adapter,
    times: [0, 1],
    values: [new Vector2(), new Vector2(1, 1)],
    inHandles: [0, 0, 0, 0, 1, 1, 0, 1],
    outHandles: [1, 0, 0, 0, 1, 1, 1, 1],
  });
  const c = new AnimationClip({ name: "curve", tracks: [t] });
  const mixer = new AnimationMixer(target);
  mixer.play(optimizeClip(subclip(c, 0.1, 0.9)));
  mixer.seek(0.4);
  expect(target.v).toBe(v);
  expect(v.x).toBeLessThan(0.2);
  expect(v.y).toBeGreaterThan(0.8);
  expect(1 - v.x).toBeCloseTo(v.y, 10);
  mixer.stop();
});
it("normalizes quaternion outputs, supports native linear fallback, and rejects malformed handle data", () => {
  const options = {
    path: "x",
    times: [0, 1],
    values: [1, 3],
    adapter: numberAdapter,
  };
  expect(new BezierKeyframeTrack(options).sample(0.25, 0)).toBe(1.5);
  expect(
    () => new BezierKeyframeTrack({ ...options, inHandles: [0, 1] }),
  ).toThrow(/pair/);
  expect(
    () =>
      new BezierKeyframeTrack({
        ...options,
        inHandles: [0, 0, 0, NaN],
        outHandles: [0, 0, 0, 0],
      }),
  ).toThrow(/finite/);
  expect(
    () =>
      new BezierKeyframeTrack({
        path: "x",
        times: [0],
        values: [true],
        adapter: booleanAdapter,
      }),
  ).toThrow(/numeric/);
  const q = new BezierKeyframeTrack({
    path: "q",
    times: [0, 1],
    values: [new Quaternion(0, 0, 0, 2), new Quaternion(0, 2, 0, 0)],
    adapter: quaternionAdapter,
    inHandles: Array(16).fill(0),
    outHandles: Array(16).fill(1),
  });
  expect(q.sample(-1, new Quaternion()).w).toBe(1);
  expect(q.sample(0.5, new Quaternion()).length()).toBeCloseTo(1);
});
