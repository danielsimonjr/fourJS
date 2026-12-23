import { expect, it } from "vitest";
import { Group } from "@fourjs/scene";
import { buildRenderList } from "@fourjs/render";
import {
  ComponentSerializerRegistry,
  decodeSceneDocument,
  encodeSceneDocument,
  instantiateScene,
  serializeScene,
} from "@fourjs/serialization";
import {
  cloneSceneNode,
  copySceneNode,
  parseThreeObject,
  writeThreeObject,
} from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

it("preserves zero, inherited and fractional group orders through Three ObjectLoader, native copy and .four", () => {
  const document = reference("nested groups");
  const passId = document.object.children[0].children[0].uuid;
  const result = parseThreeObject(document);
  const getOrders = (root) => {
    const group = root.children[0],
      holder = group.children[0],
      nested = holder.children[0];
    return [
      group.groupRenderOrder,
      holder.groupRenderOrder,
      nested.groupRenderOrder,
    ];
  };
  const want = [-2.25, undefined, 0];
  try {
    expect(getOrders(result.root)).toEqual(want);
    expect(getOrders(cloneSceneNode(result.root))).toEqual(want);
    const copied = new Group();
    copySceneNode(copied, result.nodes.get(passId));
    expect(copied.groupRenderOrder).toBeUndefined();
    const registry = new ComponentSerializerRegistry();
    const doc = serializeScene(result.root, registry),
      saved = doc.nodes[0].children[0];
    expect(saved.groupRenderOrder).toBe(-2.25);
    expect(saved.children[0].groupRenderOrder).toBeNull();
    expect(saved.children[0].children[0]).not.toHaveProperty(
      "groupRenderOrder",
    );
    const restored = instantiateScene(
      decodeSceneDocument(encodeSceneDocument(doc)),
      registry,
    );
    expect(getOrders(restored)).toEqual(want);
    // r187 ObjectLoader reads this output as Group -2.25, Object3D and Group 0.
    const written = writeThreeObject(restored);
    const outline = ({ type, renderOrder = 0, children = [] }) => [
      type,
      renderOrder,
      ...children.map(outline),
    ];
    expect(outline(written.object)).toEqual([
      "Scene",
      0,
      ["Group", -2.25, ["Object3D", 0, ["Group", 0]]],
    ]);
  } finally {
    result.dispose();
  }
});

it("expands multi-material Three line sections without resetting the enclosing scope", () => {
  const document = reference("multi-material line");
  const lineId = document.object.children[0].uuid;
  const result = parseThreeObject(document);
  try {
    expect(result.nodes.get(lineId).groupRenderOrder).toBeUndefined();
    expect(
      buildRenderList(result.root, []).map((item) => [
        item.groupRenderOrder,
        item.renderOrder,
      ]),
    ).toEqual([
      [3, 6],
      [3, 6],
    ]);
  } finally {
    result.dispose();
  }
});
