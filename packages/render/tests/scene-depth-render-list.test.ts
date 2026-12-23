import { boxGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import {
  Group,
  MAXIMUM_SCENE_DEPTH,
  PoseBuffer,
  Scene,
  resolveWorldTransforms,
  type Node,
} from "@fourjs/scene";
import { describe, expect, it } from "vitest";

import {
  Mesh,
  buildInterpolatedRenderList,
  buildRenderList,
  type RenderItem,
} from "../src/index.js";

describe("render list of a scene at the depth limit (§96)", () => {
  it("collects a drawable on the deepest level without exhausting the stack", () => {
    const root = new Scene();
    let parent: Node = root;
    for (let i = 2; i < MAXIMUM_SCENE_DEPTH; i += 1) {
      const group = new Group();
      parent.add(group);
      parent = group;
    }
    const mesh = new Mesh(boxGeometry(), new UnlitMaterial());
    parent.add(mesh);
    // The tree is full: nothing can go below the mesh.
    expect(() => mesh.add(new Group())).toThrow(/deeper than/);

    resolveWorldTransforms(root);
    const list: RenderItem[] = [];
    expect(buildRenderList(root, list)).toHaveLength(1);
    expect(
      buildInterpolatedRenderList(root, new PoseBuffer(), 0.5, list),
    ).toHaveLength(1);
  });
});
