import { expect, it } from "vitest";
import { Group, LOD } from "@fourjs/scene";
import {
  createDefaultComponentSerializers,
  decodeSceneDocument,
  encodeSceneDocument,
  instantiateSceneNodes,
  serializeScene,
  validateSceneDocument,
} from "../src/index.js";
const registry = createDefaultComponentSerializers();
it("round-trips ordered child references, authored hysteresis and manual switching across JSON", () => {
  const root = new LOD(),
    near = new Group(),
    far = new LOD(),
    ordinary = new Group();
  far.addLevel(new Group(), 0);
  root.add(ordinary);
  root.addLevel(far, 20, 0.25);
  root.addLevel(near, 0);
  root.autoUpdate = false;
  const doc = decodeSceneDocument(
    encodeSceneDocument(serializeScene(root, registry)),
  );
  const copy = instantiateSceneNodes(doc, registry)[0] as LOD;
  expect(copy.children.map((c) => c.id)).toEqual([
    ordinary.id,
    far.id,
    near.id,
  ]);
  expect(copy.autoUpdate).toBe(false);
  expect(copy.levels.map((l) => [l.node.id, l.distance, l.hysteresis])).toEqual(
    [
      [near.id, 0, 0],
      [far.id, 20, 0.25],
    ],
  );
  expect(copy.levels[1].node).toBe(copy.children[1]);
  expect((copy.children[1] as LOD).levels[0].node).toBe(
    copy.children[1].children[0],
  );
  const eye = new Group();
  eye.position.set(0, 0, 30);
  expect(copy.update(eye)).toBe(copy.children[1]);
  eye.position.set(0, 0, 16);
  expect(copy.update(eye)).toBe(copy.children[1]);
});
it("restores empty and defaulted levels and rejects unresolved or malformed references", () => {
  const load = (data?: unknown) =>
    instantiateSceneNodes(
      validateSceneDocument({
        formatVersion: 1,
        nodes: [
          {
            type: "lod",
            ...(data === undefined ? {} : { data }),
            children: [{ type: "group", id: "rep" }],
          },
        ],
      }),
      registry,
    )[0] as LOD;
  expect(load().levels).toHaveLength(0);
  const entry = { node: "rep", distance: 10 };
  expect(load({ levels: [entry] }).levels[0].hysteresis).toBe(0);
  for (const data of [
    null,
    {},
    { autoUpdate: "no", levels: [] },
    { levels: [null] },
    { levels: [{}] },
    { levels: [{ node: "rep" }] },
    { levels: [{ ...entry, hysteresis: "bad" }] },
    { levels: [{ ...entry, node: "missing" }] },
    { levels: [entry, entry] },
    { levels: [{ ...entry, hysteresis: 2 }] },
  ])
    expect(() => load(data)).toThrow();
});
