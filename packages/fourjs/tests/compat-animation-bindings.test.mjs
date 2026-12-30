import { expect, it } from "vitest";
import { recorded } from "../../../tools/reference/recorded.mjs";
import * as F from "../src/compat/three.js";

const fixtures = (name) =>
  recorded(
    new URL("../../animation/tests/" + name + ".test.mjs", import.meta.url)
      .href,
  );
const reference = fixtures("three-binding-ledger");
const mixes = fixtures("property-sample-mixer");
const number = (path, end = 8) =>
  new F.NumberKeyframeTrack(path, [0, 1], [0, end]);
const motion = (...tracks) => new F.AnimationClip("Motion", 1, tracks);

it("uses the native bounded track grammar and resolves scene, UUID and bone selectors", () => {
  const names = [
    "Armature.DEF_cog.position",
    ".bones[Armature.DEF_cog].position",
    ".material.color",
    "Armature/Hand.position",
    "scene:parent:雪.羽.material.color",
    "😀.map.offset[0]",
    ".quaternion[2]",
    "node.object[index].property[key]",
    "node.morphTargetInfluences[happy/sad]",
    "foo.bar.baz",
    ".position",
  ];
  const parsed = reference("parsed track names");
  for (const [i, name] of names.entries())
    expect(F.PropertyBinding.parseTrackName(name)).toEqual(parsed[i]);
  expect(
    [" .foo\tbar[42] /x:🐈", ".", "a\nb", "x-y"].map(
      F.PropertyBinding.sanitizeNodeName,
    ),
  ).toEqual(reference("sanitized node names"));
  const root = new F.Group(),
    child = new F.Group(),
    bone = new F.Bone();
  root.name = "Rig";
  child.name = bone.name = "Arm";
  root.add(child);
  root.skeleton = { bones: [bone] };
  for (const selector of [undefined, -1, "", ".", root.name, root.uuid])
    expect(F.PropertyBinding.findNode(root, selector)).toBe(root);
  expect(F.PropertyBinding.findNode(root, child.uuid)).toBe(child);
  expect(F.PropertyBinding.findNode(root, "Arm")).toBe(bone);
  expect(F.PropertyBinding.findNode(root, "Gone")).toBeNull();
  expect(() => F.PropertyBinding.parseTrackName("x".repeat(1025))).toThrow(
    RangeError,
  );
});

it("rebinds replaced owners on request and refuses untyped writes before changing the pose", () => {
  const root = new F.Group(),
    first = new F.Group(),
    next = new F.Group();
  first.name = next.name = "Head";
  root.add(first);
  const path = "Head.position";
  const binding = F.PropertyBinding.create(
    root,
    path,
    F.PropertyBinding.parseTrackName(path),
  );
  expect(binding).toBeInstanceOf(F.PropertyBinding);
  binding.bind();
  binding.setValue([99, 1, 2, 3], 1);
  const array = new Float64Array(4);
  binding.getValue(array, 1);
  expect([...array]).toEqual([0, 1, 2, 3]);
  root.remove(first).add(next);
  binding.setValue([4, 5, 6]);
  expect(first.position.toArray()).toEqual([4, 5, 6]);
  binding.unbind();
  expect(binding.node).toBeNull();
  binding.setValue([7, 8, 9]);
  expect(next.position.toArray()).toEqual([7, 8, 9]);
  expect(() => binding.setValue([0, Infinity, 0])).toThrow(/finite/);
  expect(() => binding.getValue(array, -1)).toThrow(/offset/);
  expect(() => binding.getValue(new Float32Array(2))).toThrow(/short/);
  expect(next.position.toArray()).toEqual([7, 8, 9]);
  for (const path of [
    ".userData.name",
    ".constructor.name",
    ".__proto__.visible",
    ".scale[prototype]",
    ".bones[x].position",
    ".quaternion[w]",
  ]) {
    expect(() =>
      new F.PropertyBinding(root, path, { propertyName: "name" }).bind(),
    ).toThrow();
  }
  root.color = "red";
  root.material = { opacity: "half" };
  expect(() => new F.PropertyBinding(root, ".color").bind()).toThrow(/color/);
  expect(() => new F.PropertyBinding(root, ".material.opacity").bind()).toThrow(
    /scalar/,
  );
  delete root.material;
  const visible = new F.PropertyBinding(root, ".visible");
  expect(() => visible.setValue([0])).toThrow(/discrete/);
  expect(() => new F.PropertyMixer(visible, "number", 1)).toThrow(/layout/);
  expect(() => new F.PropertyBinding(root, ".material.opacity").bind()).toThrow(
    /material/,
  );
});

it("plays the r187 membership fixture and balances subscriptions after eviction and replay", () => {
  const { clip: input, states } = reference("group participation");
  const a = new F.Group(),
    b = new F.Group();
  const group = new F.AnimationObjectGroup(a, a, b);
  expect(group.isAnimationObjectGroup).toBe(true);
  const clip = F.AnimationClip.parse(input);
  group.animations = [clip];
  const mixer = new F.AnimationMixer(group);
  const action = mixer.clipAction(clip).play();
  expect(mixer.clipAction(clip.name)).toBe(action);
  expect(action.getRoot()).toBe(group);
  expect(group.stats.bindingsPerObject).toBe(1);
  for (const operation of ["remove", "add", "uncache"]) {
    group[operation](b);
    mixer.update(0.125);
    const expected = states[operation];
    const { total, inUse } = group.stats.objects;
    expect([inUse, total]).toEqual(expected.counts);
    expect(a.position.x).toBe(expected.a);
    expect(b.position.x).toBe(expected.b);
  }
  expect(clip.toJSON()).toEqual(input);
  mixer.uncacheRoot(group);
  expect(a.position.x).toBe(0);
  expect(b.position.x).toBe(2);
  expect(group.native.bindingCount).toBe(0);
  expect(group.stats.bindingsPerObject).toBe(0);
  action.play();
  mixer.update(0.5);
  expect(a.position.x).toBe(4);
  mixer.uncacheAction(clip, group);
  expect(a.position.x).toBe(0);
  expect(group.native.bindingCount).toBe(0);
});

it("restores distinct originals when joining late and when two clips share a group channel", () => {
  const a = new F.Group(),
    b = new F.Group();
  a.position.set(1, 2, 3);
  b.position.set(7, 8, 9);
  const group = new F.AnimationObjectGroup(),
    mixer = new F.AnimationMixer(a);
  const first = motion(
    new F.VectorKeyframeTrack(".position", [0, 1], [0, 0, 0, 4, 2, 0]),
  );
  const second = motion(
    new F.VectorKeyframeTrack(".position", [0, 1], [0, 0, 0, 8, 2, 0]),
  );
  mixer.clipAction(first, group).play();
  mixer.update(0.125);
  group.add(a, b);
  mixer.clipAction(second, group).play();
  mixer.setTime(0.5);
  expect(a.position.toArray()).toEqual([3, 1, 0]);
  expect(b.position.toArray()).toEqual([3, 1, 0]);
  expect(group.stats.bindingsPerObject).toBe(1);
  mixer.uncacheClip(first);
  mixer.update(0.125);
  expect(b.position.x).toBeCloseTo(5);
  mixer.uncacheClip(second);
  expect(a.position.toArray()).toEqual([1, 2, 3]);
  expect(b.position.toArray()).toEqual([7, 8, 9]);
  expect(group.native.bindingCount).toBe(0);
});

it("binds named descendants and updates linked material color, opacity and discrete fields", () => {
  const root = new F.Group(),
    other = new F.Group(),
    bad = new F.Group();
  const mesh = () =>
    new F.Mesh(
      new F.BufferGeometry(),
      new F.MeshStandardMaterial({ color: 0xff0000, opacity: 0.8 }),
    );
  const a = mesh(),
    b = mesh();
  a.name = b.name = "Paint";
  root.add(a);
  other.add(b);
  const group = new F.AnimationObjectGroup(root, bad);
  const stats = group.stats;
  group.remove(bad);
  const clip = motion(
    number("Paint.material.opacity", 1),
    new F.ColorKeyframeTrack(
      "Paint.material.color",
      [0, 1],
      [1, 0, 0, 0, 0, 1],
    ),
    new F.StringKeyframeTrack(".name", [0, 1], ["live", "end"]),
    new F.BooleanKeyframeTrack(".visible", [0, 1], [false, true]),
  );
  const mixer = new F.AnimationMixer(group);
  mixer.clipAction(clip).play();
  expect(() => group.add(other, bad)).toThrow(/Unknown animation target/);
  expect(stats.objects.total).toBe(2);
  expect(stats.objects.inUse).toBe(1);
  group.uncache(bad).add(other);
  expect(stats.objects.inUse).toBe(2);
  mixer.update(0.5);
  expect(a.material.native.baseColor.slice(0, 3)).toEqual([0.5, 0, 0.5]);
  expect(b.material.opacity).toBe(0.5);
  expect(other.name).toBe("live");
  expect(root.visible).toBe(false);
  expect(() =>
    mixer.clipAction(
      motion(number(".scale[x]"), number("Missing.position[y]")),
    ),
  ).toThrow();
  expect(group.stats.bindingsPerObject).toBe(4);
  expect(() => group.add(group)).toThrow(/Object3D/);
  mixer.uncacheRoot(group);
  expect(other.name).toBe("");
  expect(root.visible).toBe(true);
  for (const node of [a, b]) {
    expect(node.material.opacity).toBe(0.8);
    expect(node.material.color.getHex()).toBe(0xff0000);
    node.geometry.dispose();
    node.material.dispose();
  }
});

it("keeps direct subscriptions live through removal and restores independent manual baselines", () => {
  const a = new F.Group(),
    b = new F.Group();
  a.scale.x = 2;
  b.scale.x = 4;
  const group = new F.AnimationObjectGroup(a, b);
  const key = ".scale[x]";
  const live = group.subscribe_(key, F.PropertyBinding.parseTrackName(key));
  const binding = F.PropertyBinding.create(group, key);
  const copy = new F.PropertyBinding.Composite(group, key);
  expect(binding).toBeInstanceOf(F.PropertyBinding.Composite);
  group.remove(a);
  expect(live[0].node).toBe(a);
  const values = [];
  binding.getValue(values);
  expect(values[0]).toBe(4);
  binding.setValue([8]);
  expect(a.scale.x).toBe(2);
  group.add(a);
  group.unsubscribe_(key);
  copy.unbind();
  const mixer = new F.PropertyMixer(binding, "number", 1);
  mixer.buffer[0] = 12;
  mixer.accumulate(0, 0.5);
  mixer.apply(0);
  expect(a.scale.x).toBe(7);
  expect(b.scale.x).toBe(10);
  mixer.restoreOriginalState();
  expect(a.scale.x).toBe(2);
  expect(b.scale.x).toBe(8);
  binding.unbind();
  expect(live).toHaveLength(0);
  expect(group.stats.bindingsPerObject).toBe(0);
});

it("matches the r187 normal/additive PropertyMixer poses through packed public values", () => {
  const root = new F.Group();
  const light = new F.DirectionalLight();
  const q = (axis, t) => new F.Quaternion().setFromAxisAngle(axis, t).toArray();
  for (const [name, target, path, initial, samples] of [
    ["number", root, ".position[x]", [3], [[10], [20], [4]]],
    ["bool", root, ".visible", [true], [[false], [true], [false]]],
    ["string", root, ".name", ["a"], [["b"], ["c"], ["d"]]],
    [
      "vector",
      root,
      ".position",
      [1, 2, 3],
      [
        [3, 4, 2],
        [8, 1, 3],
        [-2, 1, 0],
      ],
    ],
    [
      "color",
      light,
      ".color",
      [0.5, 1, 3],
      [
        [2, 0, 1],
        [-1, 3, 2],
        [4, 1, 0],
      ],
    ],
    [
      "quaternion",
      root,
      ".quaternion",
      [0, 0, 0, 1],
      [
        q(new F.Vector3(1, 0, 0), 0.7),
        q(new F.Vector3(0, 1, 0), 1.2),
        q(new F.Vector3(0, 0, 1), -0.3),
      ],
    ],
  ]) {
    const binding = new F.PropertyBinding(target, path);
    binding.setValue(initial);
    const mixer = new F.PropertyMixer(binding, name, initial.length);
    const poses = mixes(name).poses.values();
    const check = () => {
      const expected = poses.next().value,
        actual = [];
      binding.getValue(actual);
      expect(actual.length).toBe(initial.length);
      for (const [i, value] of actual.entries())
        if (typeof value === "number")
          expect(value).toBeCloseTo(expected[i], 9);
        else expect(value).toBe(expected[i]);
    };
    const load = (i) =>
      samples[i].forEach((value, j) => (mixer.buffer[j] = value));
    mixer.accumulate(0, 0);
    mixer.apply(0);
    check();
    for (const index of [1, 0]) {
      load(0);
      mixer.accumulate(index, 0.25);
      load(1);
      mixer.accumulate(index, 0.45);
      load(2);
      mixer.accumulateAdditive(0.7);
      load(0);
      mixer.accumulateAdditive(0.3);
      mixer.apply(index);
      check();
      expect(mixer.cumulativeWeight).toBe(0);
      expect(mixer.cumulativeWeightAdditive).toBe(0);
    }
    load(1);
    mixer.accumulate(1, 1.2);
    mixer.apply(1);
    check();
    mixer.restoreOriginalState();
    check();
    expect(() => mixer.apply(2)).toThrow(/index/);
    expect(() => mixer.accumulate(0, Infinity)).toThrow(/weight/);
  }
});

it("bounds the group member and channel product before a large add", () => {
  const group = new F.AnimationObjectGroup();
  for (let i = 0; i < 500; i++) group.subscribe_("part" + i + ".position");
  const members = Array.from({ length: 201 }, () => new F.Group());
  expect(() => group.add(...members)).toThrow(/100,000/);
  expect(group.stats.objects.total).toBe(0);
  expect(group.native.bindingCount).toBe(0);
});
