import { expect, it } from "vitest";
import { Vector2 } from "@fourjs/math";
import {
  createSmoothTrack,
  numberAdapter,
  vector2Adapter,
  booleanAdapter,
  AnimationClip,
  AnimationMixer,
} from "../src/index.js";
it("averages the actual nonuniform secants and lets the two endpoint derivatives be authored independently", () => {
  const opts = {
    path: "x",
    adapter: numberAdapter,
    times: [0, 1, 3, 6],
    values: [0, 2, 4, 0],
  };
  const t = createSmoothTrack(opts);
  expect(t.inTangents).toEqual(
    [2, 1.5, -1 / 6, -4 / 3].map((v, i) => (i === 2 ? (1 - 4 / 3) * 0.5 : v)),
  );
  const closed = createSmoothTrack(opts, { start: "wrap", end: "wrap" });
  expect(closed.inTangents[0]).toBeCloseTo((2 - 4 / 3) * 0.5);
  expect(closed.outTangents[3]).toBeCloseTo(closed.inTangents[0]);
  const flat = createSmoothTrack(opts, { start: "flat", end: "natural" });
  expect(flat.inTangents[0]).toBe(0);
  expect(flat.outTangents[3]).toBeCloseTo(-4 / 3);
  const target = { x: 0 };
  const mixer = new AnimationMixer(target);
  mixer.play(new AnimationClip({ name: "loop", tracks: [closed] }));
  mixer.seek(0.00001);
  const forward = target.x / 0.00001;
  mixer.seek(5.99999);
  expect(-target.x / 0.00001).toBeCloseTo(forward, 3);
  mixer.stop();
});
it("supports singleton and vector curves, flat last keys and validated native times", () => {
  const v = new Vector2(2, 4);
  const single = createSmoothTrack({
    path: "v",
    times: [1],
    values: [v],
    adapter: vector2Adapter,
  });
  expect(single.inTangents[0]).toEqual(new Vector2());
  expect(single.sample(0, new Vector2())).toEqual(v);
  const doubled = createSmoothTrack(
    {
      path: "v",
      times: [1, 3],
      values: [new Vector2(), v],
      adapter: vector2Adapter,
    },
    { end: "flat" },
  );
  expect(doubled.inTangents[0]).toEqual(new Vector2(1, 2));
  expect(doubled.inTangents[1]).toEqual(new Vector2());
  expect(() =>
    createSmoothTrack({
      path: "b",
      times: [0],
      values: [true],
      adapter: booleanAdapter,
    }),
  ).toThrow(/scalar/);
  expect(() =>
    createSmoothTrack({
      path: "n",
      times: [1, 0],
      values: [1, 2],
      adapter: numberAdapter,
    }),
  ).toThrow(/increasing/);
});
