import { it, expect } from "vitest";
import * as T from "three";
import { Group } from "@fourjs/scene";
import { Vector3 } from "@fourjs/math";
import {
  parseThreeTrackPath,
  sanitizeAnimationNodeName,
  findAnimationNode,
  flattenThreeKeyframes,
  parseThreeAnimationClip,
  AnimationMixer,
  AnimationTargetGroup,
  AnimationActionMixer,
  SceneAnimationTarget,
} from "../src/index.ts";
it("matches qualified paths, Unicode nodes, dotted names and indexed properties against the r187 parser", () => {
  for (const name of [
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
  ]) {
    expect(parseThreeTrackPath(name)).toEqual(
      T.PropertyBinding.parseTrackName(name),
    );
  }
  for (const bad of ["", "noProperty", "scene/foo", "node."])
    expect(() => parseThreeTrackPath(bad)).toThrow();
  for (const name of [" .foo\tbar[42] /x:🐈", ".", "a\nb", "x-y"])
    expect(sanitizeAnimationNodeName(name)).toBe(
      T.PropertyBinding.sanitizeNodeName(name),
    );
});
it("resolves an optional root, independent bone, child name or ID", () => {
  const root = new Group(),
    child = new Group(),
    bone = new Group();
  child.name = bone.name = "arm";
  root.add(child);
  root.skeleton = { bones: [bone] };
  const rr = new T.Group(),
    rc = new T.Group(),
    rb = new T.Bone();
  rc.name = rb.name = "arm";
  rr.add(rc);
  rr.skeleton = new T.Skeleton([rb]);
  for (const key of [undefined, "", ".", -1]) {
    expect(findAnimationNode(root, key)).toBe(root);
    expect(T.PropertyBinding.findNode(rr, key)).toBe(rr);
  }
  expect(findAnimationNode(root, child.id)).toBe(child);
  expect(T.PropertyBinding.findNode(rr, rc.uuid)).toBe(rc);
  expect(findAnimationNode(root, "arm")).toBe(bone);
  expect(T.PropertyBinding.findNode(rr, "arm")).toBe(rb);
  expect(findAnimationNode(root, "missing")).toBeUndefined();
});
it("plays sparse r187 key records on namespaced targets and preserves caller data", () => {
  const raw = {
    name: "run",
    duration: 1,
    tracks: [
      {
        name: "world:rig:Hand.position",
        type: "vector",
        keys: [
          { time: 0 },
          { time: 0, value: [0, 1, 3] },
          { time: 0.25, other: true },
          { time: 1, value: [4, 5, 9] },
        ],
      },
    ],
  };
  const clip = parseThreeAnimationClip(raw),
    reference = T.AnimationClip.parse(structuredClone(raw));
  expect(raw.tracks[0].times).toBeUndefined();
  const root = new Group(),
    hand = new Group();
  hand.name = "Hand";
  hand.transformAuthority = "animation";
  root.add(hand);
  const m = new AnimationMixer(new SceneAnimationTarget(root));
  m.play(clip);
  m.advance(0.25);
  const r = new T.Group(),
    h = new T.Group();
  h.name = "Hand";
  r.add(h);
  const rm = new T.AnimationMixer(r);
  rm.clipAction(reference).play();
  rm.update(0.25);
  expect(hand.position.toArray([])).toEqual(h.position.toArray());
  for (const keys of [
    [{ time: 0 }, { time: 1, v: false }],
    [
      { time: 0, v: new T.Vector3(1, 2, 3) },
      { time: 1, v: new T.Vector3(2, 3, 4) },
    ],
    [],
    [{ time: 1, v: "hi" }],
  ]) {
    const expected = { times: [], values: [] };
    T.AnimationUtils.flattenJSON(keys, expected.times, expected.values, "v");
    expect(flattenThreeKeyframes(keys, "v")).toEqual(expected);
  }
  expect(
    flattenThreeKeyframes([{ time: 0, v: new Vector3(1, 2, 3) }], "v").values,
  ).toEqual([1, 2, 3]);
});

it("counts the scoped binding and utility methods from the reference itself", async () => {
  const { readFile } = await import("node:fs/promises");
  const doc = await readFile(
    new URL(
      "../../../docs/guides/three-animation-binding-functions.md",
      import.meta.url,
    ),
    "utf8",
  );
  const methods = (o) =>
    Object.getOwnPropertyNames(o).filter(
      (k) =>
        !["constructor", "length", "prototype", "name", "Composite"].includes(
          k,
        ) &&
        !k.startsWith("_") &&
        typeof o[k] === "function",
    );
  for (const [c, count] of [
    [T.AnimationUtils, 8],
    [T.AnimationObjectGroup, 5],
    [T.PropertyBinding, 6],
    [T.PropertyMixer, 5],
  ]) {
    const staticNames = methods(c).map((k) =>
      c === T.PropertyBinding ? "static " + k : k,
    );
    const names = [...staticNames, ...methods(c.prototype)];
    expect(names).toHaveLength(count);
    const section = doc.split(`## ${c.name} (${count})`)[1].split("\n## ")[0];
    const listed = section
      .split("\n")
      .filter((row) => row.startsWith("|"))
      .slice(2)
      .flatMap((row) => row.split("|")[1].trim().split(", "));
    expect(listed.sort()).toEqual(names.sort());
  }
  expect(methods(T.PropertyBinding.Composite.prototype).sort()).toEqual([
    "bind",
    "getValue",
    "setValue",
    "unbind",
  ]);
});

it("matches group participation across removal, resubscription and eviction", () => {
  const a = new T.Object3D(),
    b = new T.Object3D();
  const ref = new T.AnimationObjectGroup(a, b),
    mixer = new T.AnimationMixer(ref);
  const wire = new T.AnimationClip("motion", 1, [
    new T.NumberKeyframeTrack(".position[x]", [0, 1], [0, 8]),
  ]);
  mixer.clipAction(wire).play();
  const x = { v: 0 },
    y = { v: 0 },
    group = new AnimationTargetGroup(x, y);
  const action = new AnimationActionMixer(group);
  action
    .action(parseThreeAnimationClip(wire.toJSON(), { mapPath: () => "v" }))
    .play();
  for (const operation of ["remove", "add", "uncache"]) {
    ref[operation](b);
    group[operation](y);
    mixer.update(0.125);
    action.advance(0.125);
    expect([group.size, group.cachedSize]).toEqual([
      ref.stats.objects.inUse,
      ref.stats.objects.total,
    ]);
    expect(x.v).toBe(a.position.x);
    if (operation === "add") expect(y.v).toBe(b.position.x);
  }
});
