import { expect, it, vi } from "vitest";
import { Group, Bone } from "@fourjs/scene";
import { Vector3 } from "@fourjs/math";
import {
  AnimationMixer,
  AnimationActionMixer,
  AnimationClip,
  AnimationTrack,
  SceneAnimationTarget,
  createBinding,
  discreteAdapter,
  numberAdapter,
  vector3Adapter,
} from "../src/index.js";
const scalar = (path: string, n: number) =>
  new AnimationTrack({
    path,
    adapter: numberAdapter,
    times: [0, 1],
    values: [0, n],
  });
it("resolves direct hierarchy paths, quoted names, first matching descendants and stable node IDs at play time", () => {
  const root = new Group(),
    left = new Group(),
    right = new Group(),
    a = new Group(),
    b = new Group();
  root.name = "Rig";
  left.name = "L";
  right.name = "R";
  a.name = b.name = "Hand.L";
  root.add(left, right);
  left.add(a);
  right.add(b);
  a.transformAuthority = b.transformAuthority = "animation";
  const target = new SceneAnimationTarget(root);
  const clip = new AnimationClip({
    name: "pose",
    tracks: [
      scalar('["Hand.L"].position[x]', 4),
      scalar('["R/Hand.L"].scale[y]', 6),
      scalar(b.id + ".position.z", 8),
    ],
  });
  const mix = new AnimationMixer(target).play(clip);
  a.name = "renamed";
  mix.seek(0.5);
  expect(a.position.x).toBe(2);
  expect(b.scale.y).toBe(3);
  expect(b.position.z).toBe(4);
  mix.stop();
  root.transformAuthority = "animation";
  createBinding(target, ".position.x").set(7);
  expect(root.position.x).toBe(7);
  const named = new Group();
  named.name = 'Arm "A"';
  root.add(named);
  expect(
    createBinding(target, '["Arm \\"A\\""].name', discreteAdapter).get(),
  ).toBe(named.name);
  expect(() => createBinding(target, "missing.position.x")).toThrow(
    /not found/,
  );
  expect(() => createBinding(target, ".")).toThrow();
});
it("targets named/indexed bones, preserves transform identities and gates writes by each animated node's authority", () => {
  class Rig extends Group {
    readonly skeleton: { bones: Bone[] };
    constructor(bones: Bone[]) {
      super();
      this.skeleton = { bones };
    }
  }
  const a = new Bone(),
    b = new Bone();
  a.name = "Wrist.L";
  b.name = "Locked";
  a.transformAuthority = "animation";
  b.transformAuthority = "physics";
  const rig = new Rig([a, b]);
  const target = new SceneAnimationTarget(rig),
    rot = a.rotation;
  const clip = new AnimationClip({
    name: "bones",
    duration: 1,
    tracks: [
      scalar(".bones[Wrist.L].quaternion[x]", 0.5),
      scalar(".skeleton.bones[1].position.y", 9),
    ],
  });
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    const mix = new AnimationActionMixer(target);
    mix.action(clip).play();
    mix.advance(0.5);
    expect(a.rotation).toBe(rot);
    expect(rot.x).toBe(0.25);
    expect(b.position.y).toBe(0);
    expect(warn).toHaveBeenCalled();
    mix.stopAll();
  } finally {
    warn.mockRestore();
  }
  expect(() => createBinding(target, ".bones[unknown].position")).toThrow(
    /bone/,
  );
});
it("looks up named morph slots and preserves ordinary inherited, array, and quoted property access", () => {
  class Face extends Group {
    readonly morphTargetWeights = new Float32Array(2);
  }
  const root = new Group(),
    face = new Face();
  face.name = "Face";
  root.add(face);
  const target = new SceneAnimationTarget(root, (_, key) =>
    key === "Blink.L" ? 1 : undefined,
  );
  createBinding(target, 'Face.morphTargetInfluences["Blink.L"]').set(0.75);
  expect(createBinding(target, "Face.morphTargetWeights[1]").get()).toBe(0.75);
  expect(() => createBinding(target, "Face.morphTargetWeights[bad]")).toThrow(
    /morph/,
  );
  const object = { list: [{ "quoted.key": { value: 3 } }] };
  createBinding(object, 'list[0]["quoted.key"].value').set(8);
  expect(object.list[0]["quoted.key"].value).toBe(8);
  for (const bad of [
    "list[",
    "list[0].",
    "list[]",
    "list[0]name",
    "list[0].[0]",
    'list[""]',
    'list["\\q"]',
  ])
    expect(() => createBinding(object, bad)).toThrow();
  const values = { v: new Vector3() };
  createBinding(values, "v", vector3Adapter).set(new Vector3(1, 2, 3));
  expect(values.v.x).toBe(1);
});

it("resolves children named after inherited methods and keeps root getters", () => {
  const settings = { weight: 0 };
  const read = vi.fn(() => settings);
  class Rig extends Group {
    get settings() {
      return read();
    }
  }
  const root = new Rig();
  const target = new SceneAnimationTarget(root);
  for (const name of ["toString", "valueOf", "traverse"]) {
    const child = new Group();
    child.name = name;
    root.add(child);
    createBinding(target, name + ".opacity").set(0.25);
    expect(child.opacity).toBe(0.25);
  }
  createBinding(target, "settings.weight").set(4);
  expect(read).toHaveBeenCalledTimes(1);
  expect(settings.weight).toBe(4);
  root.transformAuthority = "animation";
  createBinding(target, "position.x").set(5);
  expect(root.position.x).toBe(5);
});

it("rejects forbidden segments before selecting nodes, bones or morph slots", () => {
  const root = new Group();
  const traverse = vi.spyOn(root, "traverse");
  const morphIndex = vi.fn(() => 0);
  const target = new SceneAnimationTarget(root, morphIndex);
  for (const path of [
    "constructor.position.x",
    'Rig["prototype"].opacity',
    ".bones[__proto__].position.x",
    "morphTargetInfluences[constructor]",
  ])
    expect(() => createBinding(target, path)).toThrow(
      /no animation binding may traverse/,
    );
  expect(traverse).not.toHaveBeenCalled();
  expect(morphIndex).not.toHaveBeenCalled();
});
