import { it, expect } from "vitest";
import * as T from "three";
import {
  parseThreeAnimationClip,
  AnimationActionMixer,
  serializeAnimationClip,
  parseAnimationClip,
  writeThreeAnimationClip,
  makeAdditiveClip,
  cloneClip,
  fitClipDuration,
  trimClipToDuration,
  optimizeClip,
  clipFromFrameRange,
  findClipByName,
  subclip,
} from "../src/index.ts";
it("resolves root-local names, defaults to authored additive blending and reuses cached UUIDs", () => {
  const ref = new T.AnimationClip(
    "offset",
    1,
    [new T.NumberKeyframeTrack(".x", [0, 1], [1, 3])],
    T.AdditiveAnimationBlendMode,
  );
  const root = Object.assign(new T.Object3D(), { x: 7, animations: [ref] });
  const native = parseThreeAnimationClip(ref.toJSON(), { mapPath: () => "x" });
  const target = { x: 7, animations: [native] },
    n = new AnimationActionMixer(target),
    r = new T.AnimationMixer(root);
  expect(n.existingAction("offset")).toBeUndefined();
  expect(r.existingAction("offset")).toBeNull();
  expect(n.action("missing")).toBeUndefined();
  expect(r.clipAction("missing")).toBeNull();
  const a = n.action("offset").play(),
    ra = r.clipAction("offset").play();
  expect(a.blendMode).toBe("additive");
  expect(ra.blendMode).toBe(T.AdditiveAnimationBlendMode);
  n.advance(0.25);
  r.update(0.25);
  expect(target.x).toBe(root.x);
  expect(n.existingAction(native.uuid)).toBe(a);
  expect(r.existingAction(ref.uuid)).toBe(ra);
  const other = { x: 4, animations: [] };
  expect(n.action(native.uuid, undefined, other).clip).toBe(native);
  expect(n.action(native, "normal")).not.toBe(a);
  n.uncacheAction(native);
  expect(n.existingAction(native)).toBeUndefined();
  expect(n.existingAction(native, "normal")).toBeDefined();
  const choose = new AnimationActionMixer(other, undefined, undefined, (o) =>
    o === other ? [native] : undefined,
  );
  expect(choose.action("offset").root).toBe(other);
  expect(choose.action("offset", undefined, {})).toBeUndefined();
  expect(
    findClipByName(
      { animations: [], geometry: { animations: [native] } },
      "offset",
    ),
  ).toBe(native);
});
it("keeps blend semantics through native edits, persistence and Three interchange", () => {
  const parsed = parseThreeAnimationClip({
    name: "move",
    duration: 2,
    tracks: [
      { name: "x", times: [0, 1, 2], values: [0, 1, 2], type: "number" },
    ],
  });
  expect(parsed.blendMode).toBe("normal");
  const additive = makeAdditiveClip(parsed);
  for (const c of [
    additive,
    cloneClip(additive),
    fitClipDuration(additive),
    trimClipToDuration(additive),
    optimizeClip(additive),
    clipFromFrameRange(additive, 0, 60),
  ]) {
    expect(c.blendMode).toBe("additive");
    expect(parseAnimationClip(serializeAnimationClip(c)).blendMode).toBe(
      "additive",
    );
    expect(writeThreeAnimationClip(c).blendMode).toBe(
      T.AdditiveAnimationBlendMode,
    );
  }
  expect(subclip(additive, 0, 1, "sub").blendMode).toBe("additive");
  const bad = JSON.parse(serializeAnimationClip(parsed));
  bad.blendMode = "bad";
  expect(() => parseAnimationClip(JSON.stringify(bad))).toThrow(/blend/);
});
