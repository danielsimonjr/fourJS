import { expect, it } from "vitest";
import * as THREE from "three";
import { Bone, Group } from "@fourjs/scene";
import {
  parseThreeAnimationClip,
  AnimationMixer,
  SceneAnimationTarget,
} from "../src/index.js";

it("plays actual r187 tracks through native scene bindings at the same sampled poses", () => {
  const times = [0, 1, 3],
    name = "Lid.Left";
  const node = new THREE.Object3D();
  node.name = name;
  const keys = [
    new THREE.VectorKeyframeTrack(
      name + ".position",
      times,
      [0, 0, 0, 2, 4, 0, 1, 1, 0],
      THREE.InterpolateSmooth,
    ),
    new THREE.QuaternionKeyframeTrack(
      name + ".quaternion",
      [0, 3],
      [0, 0, 0, 1, 0, 0, 1, 0],
    ),
    new THREE.NumberKeyframeTrack(".bones[Hip].scale[0]", [0, 3], [1, 3]),
    new THREE.BooleanKeyframeTrack(".visible", [0, 2], [true, false]),
    new THREE.StringKeyframeTrack(".label", [0, 2], ["start", "finish"]),
    new THREE.NumberKeyframeTrack(
      ".morphTargetInfluences[Blink.L]",
      [0, 3],
      [0, 1],
    ),
  ];
  const ref = new THREE.AnimationClip(
    "acted",
    3,
    keys,
    THREE.AdditiveAnimationBlendMode,
  );
  ref.userData = { artist: "rig" };
  const wire = THREE.AnimationClip.toJSON(ref),
    clip = parseThreeAnimationClip(wire);
  expect([clip.name, clip.uuid, clip.userData, clip.blendMode]).toEqual([
    "acted",
    ref.uuid,
    { artist: "rig" },
    "additive",
  ]);
  class Target extends Group {
    readonly skeleton = { bones: [new Bone()] };
    label = "";
    readonly morphTargetWeights = new Float32Array(1);
  }
  const root = new Target(),
    child = new Group();
  child.name = name;
  root.add(child);
  child.transformAuthority = "animation";
  const hip = root.skeleton.bones[0];
  hip.name = "Hip";
  hip.transformAuthority = "animation";
  const mix = new AnimationMixer(
    new SceneAnimationTarget(root, (_, k) => (k === "Blink.L" ? 0 : undefined)),
  ).play(clip);
  const upstream = new THREE.AnimationLoader().parse([wire])[0];
  const position = upstream.tracks[0].InterpolantFactoryMethodSmooth(),
    rotation = upstream.tracks[1].InterpolantFactoryMethodLinear();
  for (const t of [0.25, 1.125, 2.5]) {
    mix.seek(t);
    const xyz = position.evaluate(t) as Float32Array,
      q = rotation.evaluate(t) as Float32Array;
    [child.position.x, child.position.y, child.position.z].forEach((v, i) =>
      expect(v).toBeCloseTo(xyz[i], 5),
    );
    expect(child.rotation.z).toBeCloseTo(q[2], 5);
    expect(child.rotation.w).toBeCloseTo(q[3], 5);
    expect(root.visible).toBe(t < 2);
    expect(root.label).toBe(t < 2 ? "start" : "finish");
    expect(hip.scale.x).toBeCloseTo(1 + (2 * t) / 3, 5);
    expect(root.morphTargetWeights[0]).toBeCloseTo(t / 3, 5);
  }
});
it("imports r187 Bézier handles, colors, packed morphs, custom paths and frame rates", () => {
  const key = new THREE.NumberKeyframeTrack(
    ".external",
    [0, 30],
    [1, 7],
    THREE.InterpolateBezier,
  );
  key.settings = {
    inTangents: new Float32Array([0, 1, 24, 2]),
    outTangents: new Float32Array([9, 6, 30, 7]),
  };
  const source = new THREE.AnimationClip("shapes", -1, [
    key,
    new THREE.ColorKeyframeTrack(".tint", [0, 30], [1, 0, 0.25, 0, 0.5, 1]),
    new THREE.NumberKeyframeTrack(
      ".morphTargetInfluences",
      [0, 30],
      [0, 1, 1, 0],
    ),
  ]);
  const data = { ...source.toJSON(), duration: -1, fps: 30 };
  const reference = new THREE.AnimationLoader()
    .parse([data])[0]
    .tracks[0].InterpolantFactoryMethodBezier();
  const native = parseThreeAnimationClip(data, {
    mapPath: (p) => (p === ".external" ? "amount" : p),
  });
  expect(native.duration).toBe(1);
  for (const t of [0.25, 0.5, 0.75]) {
    expect(native.tracks[0].sample(t, 0)).toBeCloseTo(
      (reference.evaluate(t) as Float32Array)[0],
      4,
    );
    expect(native.tracks[1].sample(t, [0, 0, 0, 0])).toEqual([
      1 - t,
      0.5 * t,
      0.25 + 0.75 * t,
      1,
    ]);
    expect(native.tracks.slice(2).map((k) => [k.path, k.sample(t, 0)])).toEqual(
      [
        [".morphTargetInfluences[0]", t],
        [".morphTargetInfluences[1]", 1 - t],
      ],
    );
  }
});
it("checks numeric dimensions, time ordering, unsupported bindings and metadata", () => {
  const base = {
    name: "test",
    tracks: [{ name: ".x", type: "number", times: [0, 1], values: [0, 2] }],
  };
  for (const edit of [
    { name: ".constructor" },
    { values: [0] },
    { type: "matrix" },
    { times: [0, 0] },
    { times: [0, Infinity] },
    { values: [0, Number.MAX_VALUE] },
    { values: [false, 1] },
    { interpolation: 999 },
    { type: "boolean", interpolation: 2301 },
    { type: "boolean" },
    { type: "string", values: [1, 2] },
    { interpolation: 2303, settings: { inTangents: [1], outTangents: [0] } },
  ])
    expect(() =>
      parseThreeAnimationClip({
        ...base,
        tracks: [{ ...base.tracks[0], ...edit }],
      }),
    ).toThrow();
  for (const clip of [
    null,
    [],
    { ...base, fps: 0 },
    { ...base, blendMode: 0 },
    { ...base, userData: "{" },
    { ...base, tracks: {} },
    { ...base, name: 3 },
  ])
    expect(() => parseThreeAnimationClip(clip)).toThrow();
  for (const n of [2, 3, 4]) {
    const t = parseThreeAnimationClip({
      ...base,
      tracks: [
        { name: ".v", type: "vector", times: [0], values: Array(n).fill(3) },
      ],
    }).tracks[0];
    expect(t.adapter.kind).toBe("vector" + String(n));
  }
});
