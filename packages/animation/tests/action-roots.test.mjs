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
