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

it("keeps RGB alpha unchanged under authored additive color and Bézier mixes", async () => {
  const data = {
    name: "glow",
    duration: 1,
    blendMode: 2501,
    tracks: [
      {
        type: "color",
        name: ".c",
        times: [0, 1],
        values: [0, 0, 0, 0.1, 0.2, 0.4],
        interpolation: 2303,
        settings: {
          inTangents: [0, 0, 0, 0, 0, 0, 0.8, 0.7, 0.7, 0.2, 0.7, 0.5],
          outTangents: [0.3, 0.4, 0.4, 0.3, 0.3, 0.5, 1, 0.1, 1, 0.2, 1, 0.4],
        },
      },
    ],
  };
  const clip = parseThreeAnimationClip(data, { mapPath: () => "c" });
  const pose = { c: [0.2, 0.2, 0.2, 0.7] },
    m = new AnimationActionMixer(pose);
  m.action(clip).play();
  m.advance(0.35);
  expect(pose.c[3]).toBe(0.7);
  const wire = writeThreeAnimationClip(clip);
  const rr = Object.assign(new T.Object3D(), { c: new T.Color(0.2, 0.2, 0.2) });
  const rm = new T.AnimationMixer(rr);
  rm.clipAction(T.AnimationClip.parse(wire)).play();
  rm.update(0.35);
  rr.c.toArray().forEach((v, i) => expect(pose.c[i]).toBeCloseTo(v, 4));
  const source = parseThreeAnimationClip({ ...data, blendMode: 2500 });
  const shifted = makeAdditiveClip(source, 0.4);
  expect(writeThreeAnimationClip(shifted).tracks[0].interpolation).toBe(2303);
  const from = source.tracks[0].sample(0.4, [0, 0, 0, 0]),
    to = source.tracks[0].sample(0.75, [0, 0, 0, 0]),
    delta = shifted.tracks[0].sample(0.75, [0, 0, 0, 0]);
  for (let i = 0; i < 4; i++) expect(delta[i]).toBeCloseTo(to[i] - from[i], 9);
});

it("keeps Hermite derivative transforms and procedural sampler deltas", async () => {
  const { Quaternion, Vector3 } = await import("@fourjs/math");
  const { AnimationClip, AnimationTrack, quaternionAdapter, numberAdapter } =
    await import("../src/index.ts");
  const before = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 0.6),
    after = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 0.9);
  const tangent = new Quaternion(0.1, 0, -0.1, 0.2);
  const q = new AnimationTrack({
    path: "q",
    values: [before, after],
    times: [0, 1],
    adapter: quaternionAdapter,
    interpolation: "hermite",
    inTangents: [tangent, tangent],
    outTangents: [tangent, tangent],
  });
  const procedural = {
    path: "p",
    adapter: numberAdapter,
    times: [0, 1],
    values: [3, 5],
    keyframeCount: 2,
    startTime: 0,
    endTime: 1,
    interpolation: "linear",
    sample: (t) => 3 + 2 * t * t,
  };
  const delta = makeAdditiveClip(
    new AnimationClip({ name: "two", tracks: [q, procedural] }),
    0.2,
  );
  expect(delta.tracks[1].sample(0.5, 0)).toBeCloseTo(
    procedural.sample(0.5) - procedural.sample(0.2),
    12,
  );
  const ref = q.sample(0.2, new Quaternion()),
    value = delta.tracks[0].sample(0.7, new Quaternion());
  expect(
    ref.multiply(value).angleTo(q.sample(0.7, new Quaternion())),
  ).toBeLessThan(1e-6);
});

it("deep-copies userData on clone and preserves metadata in native JSON", () => {
  const ref = new T.AnimationClip("metadata", 0, []);
  ref.userData = { nested: [{ v: 3 }] };
  const native = parseThreeAnimationClip(ref.toJSON()),
    copy = cloneClip(native);
  copy.userData.nested[0].v = 8;
  expect(native.userData).toEqual(ref.userData);
  expect(parseAnimationClip(serializeAnimationClip(copy)).userData).toEqual({
    nested: [{ v: 8 }],
  });
  expect(writeThreeAnimationClip(copy).uuid).not.toBe(ref.uuid);
});
