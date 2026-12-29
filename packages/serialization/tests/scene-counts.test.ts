import { expect, it, vi } from "vitest";
import { MAXIMUM_SCENE_DEPTH } from "@fourjs/scene";
import {
  createDefaultComponentSerializers,
  decodeFourBinaryPackage,
  decodeSceneDocument,
  encodeFourBinaryPackage,
  instantiateScene,
  instantiateSceneNodes,
  type SceneNodeDocument,
} from "../src/index.js";

const registry = createDefaultComponentSerializers();
const leaf = { type: "group" };
const root = { type: "group", children: [{ type: "group", children: [leaf] }] };
const doc = decodeSceneDocument(
  JSON.stringify({ formatVersion: 1, nodes: [leaf, root] }),
);

it("counts every root and descendant before the first node factory call", () => {
  const binary = decodeFourBinaryPackage(
    encodeFourBinaryPackage({ document: doc }),
  );
  for (const document of [doc, binary.document]) {
    const nodeFactory = vi.fn(() => undefined);
    expect(() =>
      instantiateSceneNodes(document, registry, {
        maximumNodes: 3,
        nodeFactory,
      }),
    ).toThrow(
      expect.objectContaining({
        code: "UNTRUSTED_INPUT_REJECTED",
        context: expect.objectContaining({
          limitName: "maximumNodes",
          limit: 3,
          observed: 4,
        }),
      }),
    );
    expect(nodeFactory).not.toHaveBeenCalled();
    expect(
      instantiateSceneNodes(document, registry, {
        maximumNodes: 4,
        nodeFactory,
      }),
    ).toHaveLength(2);
    expect(nodeFactory).toHaveBeenCalledTimes(4);
  }
});

it("shares the same limits on single-root loads and skips counters by default", () => {
  const document = { ...doc, nodes: [root] };
  const pointCountOf = vi.fn(() => 1);
  instantiateScene(document, registry, { pointCountOf, maximumNodes: 3 });
  expect(pointCountOf).not.toHaveBeenCalled();
  expect(() =>
    instantiateScene(document, registry, { maximumNodes: 2 }),
  ).toThrow(/maximumNodes/);
  expect(() =>
    instantiateScene(document, registry, { maximumPoints: 2, pointCountOf }),
  ).toThrow(/maximumPoints/);
  expect(pointCountOf).toHaveBeenCalledTimes(3);
  instantiateScene(document, registry, { maximumPoints: 3, pointCountOf });
  expect(
    instantiateSceneNodes({ ...doc, nodes: [] }, registry, { maximumNodes: 0 }),
  ).toEqual([]);
});

it("refuses invalid caller policies separately from oversized documents", () => {
  for (const options of [
    { maximumNodes: -1 },
    { maximumNodes: NaN },
    { maximumPoints: 0.5 },
    { maximumPoints: 1 },
    { maximumPoints: 1, pointCountOf: () => -1 },
    { maximumPoints: 1, pointCountOf: () => NaN },
  ]) {
    expect(() => instantiateSceneNodes(doc, registry, options)).toThrow(
      expect.objectContaining({ code: "INVALID_APPLICATION_STATE" }),
    );
  }
});

it("rejects a null point count from a JavaScript reader before construction", () => {
  const nodeFactory = vi.fn(() => undefined);
  expect(() =>
    instantiateSceneNodes(doc, registry, {
      maximumPoints: 0,
      pointCountOf: () => null as unknown as number,
      nodeFactory,
    }),
  ).toThrow(expect.objectContaining({ code: "INVALID_APPLICATION_STATE" }));
  expect(nodeFactory).not.toHaveBeenCalled();
});

it("bounds the preflight depth even for unvalidated input", () => {
  let node: SceneNodeDocument = leaf;
  for (let i = 0; i < MAXIMUM_SCENE_DEPTH; i++)
    node = { type: "group", children: [node] };
  expect(() =>
    instantiateScene({ ...doc, nodes: [node] }, registry, {
      maximumNodes: 1000,
    }),
  ).toThrow(expect.objectContaining({ code: "INVALID_SCENE_GRAPH" }));
});
