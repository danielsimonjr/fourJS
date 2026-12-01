import * as T from "three";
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

it("preserves zero, inherited and fractional group orders through Three ObjectLoader, native copy and .four", () => {
  const original = new T.Scene(),
    a = new T.Group(),
    pass = new T.Object3D(),
    reset = new T.Group();
  a.renderOrder = -2.25;
  original.add(a.add(pass.add(reset)));
  const result = parseThreeObject(original.toJSON());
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
    copySceneNode(copied, result.nodes.get(pass.uuid));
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
    const ref = new T.ObjectLoader().parse(writeThreeObject(restored));
    const outer = ref.children[0],
      holder = outer.children[0],
      zero = holder.children[0];
    expect([
      outer.type,
      outer.renderOrder,
      holder.type,
      zero.type,
      zero.renderOrder,
    ]).toEqual(["Group", -2.25, "Object3D", "Group", 0]);
  } finally {
    result.dispose();
  }
});

it("expands multi-material Three line sections without resetting the enclosing scope", () => {
  const group = new T.Group(),
    geometry = new T.BufferGeometry().setAttribute(
      "position",
      new T.Float32BufferAttribute([-1, 0, 0, 0, 0, 0, 1, 0, 0, 2, 0, 0], 3),
    );
  geometry.addGroup(0, 2, 0);
  geometry.addGroup(2, 2, 1);
  const materials = [new T.LineBasicMaterial(), new T.LineBasicMaterial()];
  const line = new T.LineSegments(geometry, materials);
  line.renderOrder = 6;
  group.renderOrder = 3;
  group.add(line);
  const result = parseThreeObject(group.toJSON());
  try {
    expect(result.nodes.get(line.uuid).groupRenderOrder).toBeUndefined();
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
    geometry.dispose();
    materials.forEach((m) => m.dispose());
  }
});
