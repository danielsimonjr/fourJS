import { FourError } from "@fourjs/core";
import { describe, expect, it } from "vitest";

import {
  Group,
  MAXIMUM_SCENE_DEPTH,
  Scene,
  applyLayers,
  resolveWorldTransform,
  resolveWorldTransforms,
  walkSubtree,
  type Node,
} from "../src/index.js";

/** A single chain of `levels` nodes, built root first. */
function chain(levels: number): { root: Scene; leaf: Node } {
  const root = new Scene();
  let leaf: Node = root;
  for (let i = 1; i < levels; i += 1) {
    const child = new Group();
    leaf.add(child);
    leaf = child;
  }
  return { root, leaf };
}

function depthRefusal(action: () => void): FourError {
  try {
    action();
  } catch (error) {
    expect(error).toBeInstanceOf(FourError);
    return error as FourError;
  }
  throw new Error("expected the attachment to be refused");
}

describe("scene depth limit (§85, §96)", () => {
  it("refuses a leaf that would be one level too deep", () => {
    const { root, leaf } = chain(MAXIMUM_SCENE_DEPTH);
    const extra = new Group();

    const error = depthRefusal(() => leaf.add(extra));

    expect(error.code).toBe("INVALID_SCENE_GRAPH");
    expect(error.context).toMatchObject({
      node: extra.id,
      parent: leaf.id,
      maximumDepth: MAXIMUM_SCENE_DEPTH,
    });
    expect(extra.parent).toBeNull();
    expect(leaf.children).toHaveLength(0);
    // The tree at the limit still accepts a sibling higher up.
    root.add(new Group());
  });

  it("counts the height of the subtree being attached", () => {
    const upper = chain(MAXIMUM_SCENE_DEPTH - 2);
    const lower = chain(3);
    const previousParent = new Group();
    previousParent.add(lower.root);

    const error = depthRefusal(() => upper.leaf.add(lower.root));

    expect(error.code).toBe("INVALID_SCENE_GRAPH");
    // A refused reparent leaves the subtree where it was.
    expect(lower.root.parent).toBe(previousParent);

    lower.leaf.parent = null;
    upper.leaf.add(lower.root);
    expect(lower.root.parent).toBe(upper.leaf);
  });

  it("refuses a tall tree assembled leaf first", () => {
    let top: Node = new Group();
    for (let i = 1; i < MAXIMUM_SCENE_DEPTH; i += 1) {
      const parent = new Group();
      parent.add(top);
      top = parent;
    }
    const subtree = top;
    const root = new Group();

    expect(depthRefusal(() => root.add(subtree)).code).toBe(
      "INVALID_SCENE_GRAPH",
    );
    expect(subtree.parent).toBeNull();
  });

  it("measures again after a removal made a subtree shorter", () => {
    const upper = chain(MAXIMUM_SCENE_DEPTH - 1);
    const lower = chain(40);
    // Shorten the subtree to one level; its recorded height is now stale.
    lower.root.remove(lower.root.children[0]);

    upper.leaf.add(lower.root);

    expect(lower.root.parent).toBe(upper.leaf);
    expect(depthRefusal(() => lower.root.add(new Group())).code).toBe(
      "INVALID_SCENE_GRAPH",
    );
  });

  it("walks a tree at the limit without exhausting the stack", () => {
    const { root, leaf } = chain(MAXIMUM_SCENE_DEPTH);
    leaf.name = "leaf";

    let visited = 0;
    root.traverse(() => {
      visited += 1;
    });
    expect(visited).toBe(MAXIMUM_SCENE_DEPTH);
    expect([...walkSubtree(root)]).toHaveLength(MAXIMUM_SCENE_DEPTH);
    expect(resolveWorldTransforms(root).visited).toBe(MAXIMUM_SCENE_DEPTH);
    expect(resolveWorldTransform(leaf)).toBe(leaf.transform.worldMatrix);
    expect(root.findByName("leaf")).toBe(leaf);
    applyLayers(root, 2);
    expect(leaf.layers).toBe(2);
  });
});
