import { Scene } from "@fourjs/scene";
import { expect, it } from "vitest";
import {
  ComponentSerializerRegistry,
  serializeScene,
  encodeSceneDocument,
  decodeSceneDocument,
  encodeFourBinaryPackage,
  decodeFourBinaryPackage,
  validateSceneDocument,
} from "../src/index.js";

it("keeps static documents clean and round trips independent runtime sections", () => {
  const scene = new Scene();
  const registry = new ComponentSerializerRegistry();
  const base = serializeScene(scene, registry);
  expect(Object.keys(base)).toEqual(["formatVersion", "nodes"]);
  const sections = {
    replay: { steps: [1, 2] },
    physics: { snapshot: { tick: 1 } },
    animation: { time: 0.5 },
  };
  const doc = serializeScene(scene, registry, { sections });
  expect(Object.keys(doc)).toEqual([
    "formatVersion",
    "nodes",
    "physics",
    "animation",
    "replay",
  ]);
  expect(doc).toEqual({ ...base, ...sections });
  sections.physics.snapshot.tick = 5;
  expect(doc.physics).toEqual({ snapshot: { tick: 1 } });
  expect(Object.isFrozen(doc.physics?.["snapshot"])).toBe(true);
  expect(decodeSceneDocument(encodeSceneDocument(doc))).toEqual(doc);
  expect(
    decodeFourBinaryPackage(encodeFourBinaryPackage({ document: doc }))
      .document,
  ).toEqual(doc);
  expect(
    serializeScene(scene, registry, {
      sections: { animation: sections.animation },
    }),
  ).toEqual({ ...base, animation: sections.animation });
});
it("refuses nonobject state, invalid payloads and oversized input", () => {
  const base = { formatVersion: 1, nodes: [] };
  for (const value of [null, [], 0, { time: NaN }, { fn: () => 0 }])
    expect(() => validateSceneDocument({ ...base, animation: value })).toThrow(
      /animation/,
    );
  expect(() =>
    decodeSceneDocument(
      JSON.stringify({ ...base, replay: { frames: [1, 2] } }),
      { maximumTextLength: 10 },
    ),
  ).toThrow();
});
