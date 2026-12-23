import { expect, it } from "vitest";
import { BundleGroup, Group, Scene } from "@fourjs/scene";
import { Mesh, buildRenderList } from "@fourjs/render";
import { planeGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import {
  decodeSceneDocument,
  encodeSceneDocument,
  serializeScene,
  instantiateSceneNodes,
} from "@fourjs/serialization";
import {
  cloneSceneNode,
  registerSceneNodeTypes,
  parseThreeObject,
  writeThreeObject,
} from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

it("matches r187 BundleGroup static policy, explicit revisions and serialized descendants", () => {
  const group = new BundleGroup();
  expect(group.static).toBe(true);
  // r187 increments the version only when needsUpdate is set to true.
  for (const [value, version] of [
    [true, 1],
    [false, 1],
    [true, 2],
    [true, 3],
  ]) {
    group.needsUpdate = value;
    expect(group.version).toBe(version);
  }
  expect(group.version).toBe(3);
  for (const flag of [true, false]) {
    const input = reference(`static=${flag}`),
      asset = parseThreeObject(input);
    try {
      expect(asset.root).toBeInstanceOf(BundleGroup);
      expect(asset.root.static).toBe(flag);
      expect(asset.root.groupRenderOrder).toBe(7);
      expect(asset.root.children[0]).toBeInstanceOf(Group);
      const output = writeThreeObject(asset.root).object;
      expect(output).toMatchObject({
        type: input.object.type,
        static: flag,
        renderOrder: 7,
      });
      expect(output.children[0].uuid).toBe(input.object.children[0].uuid);
    } finally {
      asset.dispose();
    }
  }
  const input = reference("static=false");
  input.object.static = "false";
  expect(() => parseThreeObject(input)).toThrow(/static/);
});

it("keeps pooled render items in the nearest bundle revision across reparenting", () => {
  const outer = new BundleGroup(),
    inner = new BundleGroup(),
    scene = new Scene();
  const material = new UnlitMaterial(),
    geometry = planeGeometry(),
    mesh = new Mesh(geometry, material);
  const out = [];
  const key = () => buildRenderList(scene, out)[0].renderBundleKey;
  scene.add(outer);
  outer.add(inner);
  inner.add(mesh);
  try {
    expect(key()).toBe(inner.renderBundleKey);
    inner.static = false;
    expect(key()).toBeNull();
    outer.add(mesh);
    expect(key()).toBe(outer.renderBundleKey);
    const prior = key();
    outer.needsUpdate = true;
    expect(key()).not.toBe(prior);
    scene.add(mesh);
    expect(key()).toBeNull();
  } finally {
    material.dispose();
    geometry.dispose();
  }
});

it("keeps static policy but creates fresh recording identities on copies and .four reload", () => {
  const io = registerSceneNodeTypes();
  const source = new BundleGroup();
  source.add(new Group());
  source.groupRenderOrder = 4;
  source.needsUpdate = true;
  for (const active of [false, true]) {
    source.static = active;
    const document = decodeSceneDocument(
      encodeSceneDocument(serializeScene(source, io.components, io.write)),
    );
    const restored = instantiateSceneNodes(document, io.components, io.read)[0];
    expect(restored.id).toBe(source.id);
    for (const copy of [cloneSceneNode(source), restored]) {
      expect(copy).toBeInstanceOf(BundleGroup);
      expect(copy.static).toBe(active);
      expect(copy.groupRenderOrder).toBe(4);
      expect(copy.version).toBe(0);
      expect(copy.children).toHaveLength(1);
      if (active) expect(copy.renderBundleKey).not.toBe(source.renderBundleKey);
    }
  }
  expect(() =>
    io.read.nodeFactory({
      type: io.write.nodeTypeOf(source),
      data: { static: 42 },
    }),
  ).toThrow(/static/);
});
