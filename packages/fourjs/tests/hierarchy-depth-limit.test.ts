/**
 * §96: a small file naming a very deep node chain is refused before assembly.
 * Scene traversal recurses per level, so such a scene would overflow the stack
 * on its first traversal, and assembling it costs quadratic time.
 */
import { createGltfLoader, parseBvh } from "@fourjs/assets";
import { isFourError } from "@fourjs/core";
import {
  Group,
  MAXIMUM_SCENE_DEPTH,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { describe, expect, it } from "vitest";

import { instantiateBvh } from "../src/bvh.js";
import { ObjectLoader } from "../src/compat/loaders.js";
import { instantiateGltf } from "../src/gltf.js";
import { MAXIMUM_HIERARCHY_DEPTH } from "../src/hierarchy-limit.js";
import { parseThreeObject } from "../src/three-object.js";

const refusal = new RegExp(
  "deeper than " + String(MAXIMUM_HIERARCHY_DEPTH) + " levels",
);

async function chain(depth: number, rootFirst: boolean) {
  const nodes = Array.from({ length: depth }, (_, i) =>
    rootFirst
      ? i + 1 < depth
        ? { children: [i + 1] }
        : {}
      : i > 0
        ? { children: [i - 1] }
        : {},
  );
  return createGltfLoader().load(
    Response.json({
      asset: { version: "2.0" },
      scene: 0,
      scenes: [{ nodes: [rootFirst ? 0 : depth - 1] }],
      nodes,
    }),
    "deep.gltf",
  );
}
function nested(depth: number) {
  let object: Record<string, unknown> = { type: "Group", uuid: "u0" };
  for (let i = 1; i < depth; i += 1)
    object = { type: "Group", uuid: "u" + String(i), children: [object] };
  return { object };
}

describe("hierarchy depth limit", () => {
  it("is taken from the scene depth limit and leaves levels for the application", () => {
    expect(MAXIMUM_HIERARCHY_DEPTH).toBeLessThan(MAXIMUM_SCENE_DEPTH);
    expect(MAXIMUM_HIERARCHY_DEPTH).toBeGreaterThan(MAXIMUM_SCENE_DEPTH / 2);
  });

  it("refuses a glTF node chain deeper than the limit, in either file order", async () => {
    for (const rootFirst of [true, false]) {
      const asset = await chain(5000, rootFirst);
      const started = performance.now();
      let error: unknown;
      try {
        instantiateGltf(asset);
      } catch (caught) {
        error = caught;
      }
      expect(isFourError(error)).toBe(true);
      expect((error as { code: string }).code).toBe("ASSET_LOAD_FAILED");
      expect(String((error as Error).message)).toMatch(refusal);
      expect(performance.now() - started).toBeLessThan(2000);
      asset.dispose();
    }
  });

  it("instantiates a glTF chain at the limit and traverses it", async () => {
    const asset = await chain(MAXIMUM_HIERARCHY_DEPTH, true);
    const instance = instantiateGltf(asset);
    resolveWorldTransforms(instance.scene!);
    let count = 0;
    instance.scene!.traverse(() => count++);
    // The scene group is one level above the file's root node.
    expect(count).toBe(MAXIMUM_HIERARCHY_DEPTH + 1);
    // The scene graph's own limit leaves room to place the instance.
    new Group().add(new Group().add(instance.scene!));
    asset.dispose();
  });

  it("refuses a BVH joint chain deeper than the limit", () => {
    function skeleton(joints: number) {
      let text =
        "HIERARCHY\nROOT r\n{\nOFFSET 0 0 0\nCHANNELS 3 Xrotation Yrotation Zrotation\n";
      for (let i = 1; i < joints; i += 1)
        text += "JOINT j" + String(i) + "\n{\nOFFSET 0 1 0\nCHANNELS 0\n";
      return parseBvh(
        text +
          "End Site\n{\nOFFSET 0 1 0\n}\n" +
          "}\n".repeat(joints) +
          "MOTION\nFrames: 1\nFrame Time: 0.1\n0 0 0\n",
      );
    }
    expect(() => instantiateBvh(skeleton(20_000))).toThrow(refusal);
    // The end site is the last level of the chain.
    const rig = instantiateBvh(skeleton(MAXIMUM_HIERARCHY_DEPTH - 1));
    resolveWorldTransforms(rig.root);
    expect(rig.skeleton.bones.length).toBe(MAXIMUM_HIERARCHY_DEPTH);
  });

  it("refuses deep Three Object JSON in the native and compat loaders", () => {
    const deep = nested(200_000);
    const started = performance.now();
    expect(() => parseThreeObject(deep)).toThrow(refusal);
    expect(() => new ObjectLoader().parse(deep)).toThrow(refusal);
    expect(performance.now() - started).toBeLessThan(2000);
    const asset = parseThreeObject(nested(MAXIMUM_HIERARCHY_DEPTH));
    expect(asset.nodes.size).toBe(MAXIMUM_HIERARCHY_DEPTH);
    asset.dispose();
    const root = new ObjectLoader().parse(nested(MAXIMUM_HIERARCHY_DEPTH));
    let count = 0;
    root.traverse(() => count++);
    expect(count).toBe(MAXIMUM_HIERARCHY_DEPTH);
  });
});
