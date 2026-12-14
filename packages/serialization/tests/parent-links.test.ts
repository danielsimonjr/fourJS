import { Group } from "@fourjs/scene";
import { expect, it } from "vitest";
import {
  ComponentSerializerRegistry,
  serializeScene,
  instantiateSceneNodes,
  encodeSceneDocument,
  decodeSceneDocument,
  encodeFourBinaryPackage,
  decodeFourBinaryPackage,
  validateSceneDocument,
} from "../src/index.js";

const registry = new ComponentSerializerRegistry();
const root = new Group(),
  child = new Group(),
  leaf = new Group();
root.add(child);
child.add(leaf);
const legacy = serializeScene(root, registry);

it("round trips optional direct parent links and excludes the external parent of a subtree", () => {
  const doc = serializeScene(child, registry, { includeParentIds: true });
  expect(doc.nodes[0]).not.toHaveProperty("parentId");
  expect(doc.nodes[0].children?.[0].parentId).toBe(child.id);
  const full = serializeScene(root, registry, { includeParentIds: true });
  expect(full.nodes[0].children?.[0].parentId).toBe(root.id);
  for (const saved of [
    decodeSceneDocument(encodeSceneDocument(full)),
    decodeFourBinaryPackage(encodeFourBinaryPackage({ document: full }))
      .document,
  ]) {
    expect(saved).toEqual(full);
    const [copy] = instantiateSceneNodes(saved, registry);
    expect(copy.children[0].children[0].parent).toBe(copy.children[0]);
    expect(serializeScene(copy, registry)).toEqual(legacy);
  }
  expect(encodeSceneDocument(legacy)).not.toContain("parentId");
  expect(serializeScene(root, registry, { includeParentIds: false })).toEqual(
    legacy,
  );
});

it("rejects root, missing, self, descendant and mismatched links even for direct instantiation", () => {
  const base = { type: "group", id: "a" };
  for (const node of [
    { ...base, parentId: "a" },
    { type: "group", children: [{ type: "group", parentId: "a" }] },
    ...["b", "c", "unknown"].map((parentId) => ({
      ...base,
      children: [
        {
          type: "group",
          id: "b",
          parentId,
          children: [{ type: "group", id: "c" }],
        },
      ],
    })),
  ]) {
    const doc = { ...legacy, nodes: [node] };
    expect(() => validateSceneDocument(doc)).toThrow(/parentId/);
    expect(() => instantiateSceneNodes(doc, registry)).toThrow(/parentId/);
  }
});
