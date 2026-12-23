import { it, expect } from "vitest";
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
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);
it("matches qualified paths, Unicode nodes, dotted names and indexed properties against the r187 parser", () => {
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
  const parsed = recording("parsed track names");
  for (const [i, name] of names.entries())
    expect(parseThreeTrackPath(name)).toEqual(parsed[i]);
  for (const bad of ["", "noProperty", "scene/foo", "node."])
    expect(() => parseThreeTrackPath(bad)).toThrow();
  const raw = [" .foo\tbar[42] /x:🐈", ".", "a\nb", "x-y"];
  const sanitized = recording("sanitized node names");
  for (const [i, name] of raw.entries())
    expect(sanitizeAnimationNodeName(name)).toBe(sanitized[i]);
});
it("resolves an optional root, independent bone, child name or ID", () => {
  const root = new Group(),
    child = new Group(),
    bone = new Group();
  child.name = bone.name = "arm";
  root.add(child);
  root.skeleton = { bones: [bone] };
  const keys = [undefined, "", ".", -1];
  // The node r187 PropertyBinding.findNode returns for each key, for the
  // child's uuid and for the name shared by the child and the bone.
  const found = recording("found nodes");
  const nodes = { root, child, bone };
  for (const [i, key] of keys.entries())
    expect(findAnimationNode(root, key)).toBe(nodes[found.keys[i]]);
  expect(findAnimationNode(root, child.id)).toBe(nodes[found.id]);
  expect(findAnimationNode(root, "arm")).toBe(nodes[found.name]);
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
  // The r187 Hand position after 0.25 s.
  const position = recording("sparse key records");
  const clip = parseThreeAnimationClip(raw);
  expect(raw.tracks[0].times).toBeUndefined();
  const root = new Group(),
    hand = new Group();
  hand.name = "Hand";
  hand.transformAuthority = "animation";
  root.add(hand);
  const m = new AnimationMixer(new SceneAnimationTarget(root));
  m.play(clip);
  m.advance(0.25);
  expect(hand.position.toArray([])).toEqual(position);
  const keySets = (vector) => [
    [{ time: 0 }, { time: 1, v: false }],
    [
      { time: 0, v: vector(1, 2, 3) },
      { time: 1, v: vector(2, 3, 4) },
    ],
    [],
    [{ time: 1, v: "hi" }],
  ];
  // Results of r187 AnimationUtils.flattenJSON.
  const flattened = recording("flattened keys");
  // Writes into an array at an offset, as the r187 vector does.
  const vector = (...xyz) => ({
    toArray(array = [], offset = 0) {
      xyz.forEach((n, i) => (array[offset + i] = n));
      return array;
    },
  });
  for (const [i, keys] of keySets(vector).entries())
    expect(flattenThreeKeyframes(keys, "v")).toEqual(flattened[i]);
  expect(
    flattenThreeKeyframes([{ time: 0, v: new Vector3(1, 2, 3) }], "v").values,
  ).toEqual([1, 2, 3]);
});

it("lists the scoped r187 binding and utility methods", async () => {
  const { readFile } = await import("node:fs/promises");
  const doc = await readFile(
    new URL(
      "../../../docs/guides/three-animation-binding-functions.md",
      import.meta.url,
    ),
    "utf8",
  );
  for (const [c, count] of [
    ["AnimationUtils", 8],
    ["AnimationObjectGroup", 5],
    ["PropertyBinding", 6],
    ["PropertyMixer", 5],
  ]) {
    // The public static and prototype methods of the r187 class.
    const names = recording(`${c} methods`);
    expect(names).toHaveLength(count);
    const section = doc.split(`## ${c} (${count})`)[1].split("\n## ")[0];
    const listed = section
      .split("\n")
      .filter((row) => row.startsWith("|"))
      .slice(2)
      .flatMap((row) => row.split("|")[1].trim().split(", "));
    expect(listed.sort()).toEqual(names.sort());
  }
});

it("matches group participation across removal, resubscription and eviction", () => {
  // The clip as r187 writes it, then the group counts and target positions
  // after each membership change.
  const reference = recording("group participation");
  const x = { v: 0 },
    y = { v: 0 },
    group = new AnimationTargetGroup(x, y);
  const action = new AnimationActionMixer(group);
  action
    .action(parseThreeAnimationClip(reference.clip, { mapPath: () => "v" }))
    .play();
  for (const operation of ["remove", "add", "uncache"]) {
    const expected = reference.states[operation];
    group[operation](y);
    action.advance(0.125);
    expect([group.size, group.cachedSize]).toEqual(expected.counts);
    expect(x.v).toBe(expected.a);
    if (operation === "add") expect(y.v).toBe(expected.b);
  }
});
