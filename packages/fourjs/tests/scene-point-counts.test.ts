import { readFileSync } from "node:fs";
import { UnlitMaterial } from "@fourjs/materials";
import {
  decodeSceneDocument,
  instantiateSceneNodes,
} from "@fourjs/serialization";
import { expect, it, vi } from "vitest";
import {
  registerSceneNodeTypes,
  registerShapeSerializers,
} from "../src/scene-serializers.js";

const material = new UnlitMaterial();
const materials = { keyOf: () => "m", get: () => material };
const io = registerSceneNodeTypes({ materials });

it("counts polygon, polyline and path points together before constructing shapes", () => {
  const document = decodeSceneDocument(
    JSON.stringify({
      formatVersion: 1,
      nodes: [
        {
          type: "group",
          children: [
            {
              type: "render:polygon",
              data: {
                material: "m",
                points: [
                  [0, 0],
                  [1, 0],
                  [0, 1],
                ],
              },
            },
            {
              type: "render:polyline",
              data: {
                material: "m",
                stroke: { width: 1 },
                points: [
                  [0, 0],
                  [1, 0],
                ],
              },
            },
          ],
        },
        {
          type: "render:path",
          data: {
            material: "m",
            path: {
              commands: [
                ["M", 0, 0],
                ["L", 1, 0],
                ["Q", 2, 0, 2, 1],
                ["C", 2, 2, 1, 2, 0, 1],
                ["Z"],
              ],
            },
          },
        },
      ],
    }),
  );
  for (const reader of [
    io.read,
    registerShapeSerializers({ materials }).read,
  ]) {
    const nodeFactory = vi.fn(reader.nodeFactory);
    const options = { ...reader, nodeFactory, maximumNodes: 4 };
    expect(() =>
      instantiateSceneNodes(document, io.components, {
        ...options,
        maximumPoints: 11,
      }),
    ).toThrow(
      expect.objectContaining({
        code: "UNTRUSTED_INPUT_REJECTED",
        context: expect.objectContaining({
          limitName: "maximumPoints",
          limit: 11,
          observed: 12,
        }),
      }),
    );
    expect(nodeFactory).not.toHaveBeenCalled();
    expect(
      instantiateSceneNodes(document, io.components, {
        ...options,
        maximumPoints: 12,
      }),
    ).toHaveLength(2);
    expect(nodeFactory).toHaveBeenCalledTimes(4);
  }
});

it("counts arc centers and leaves malformed payload validation to the factory", () => {
  const count = io.read.pointCountOf!;
  expect(
    count({
      type: "render:path",
      data: { path: { commands: [["A", 1, 2, 3, 4, 0, 0, 1], ["Z"]] } },
    }),
  ).toBe(1);
  expect(
    count({
      type: "render:path",
      data: { path: { commands: [null, ["unknown"]] } },
    }),
  ).toBe(0);
  expect(count({ type: "render:path" })).toBe(0);
  expect(count({ type: "render:polygon" })).toBe(0);
  expect(count({ type: "group", data: { points: [1, 2, 3] } })).toBeUndefined();
});

it.each([
  ["periapsis/transfer", 11],
  ["skyreef/voyage", 13],
] as const)(
  "loads the shipped %s scene with its exact node count",
  (example, maximumNodes) => {
    const source = readFileSync(
      new URL("../../../examples/" + example + ".four.json", import.meta.url),
      "utf8",
    );
    const document = decodeSceneDocument(source);
    const options = { ...io.read, maximumNodes, maximumPoints: 0 };
    expect(
      instantiateSceneNodes(document, io.components, options),
    ).toHaveLength(1);
    expect(() =>
      instantiateSceneNodes(document, io.components, {
        ...options,
        maximumNodes: maximumNodes - 1,
      }),
    ).toThrow(/maximumNodes/);
  },
);

function drawing(nodeCount: number, pointsPerLine: number) {
  const nodes = Array.from({ length: nodeCount }, (_, i) =>
    i < 100
      ? {
          type: "render:polyline",
          data: {
            material: "m",
            stroke: { width: 1 },
            points: Array.from({ length: pointsPerLine }, (_, x) => [x, i]),
          },
        }
      : { type: "group" },
  );
  return decodeSceneDocument(JSON.stringify({ formatVersion: 1, nodes }));
}

it(
  "accepts a drawing at both viewer limits and refuses a one-unit shortfall before construction",
  { timeout: 30000 },
  () => {
    const document = drawing(10_000, 500);
    const limits = { maximumNodes: 10000, maximumPoints: 50000 };
    const nodeFactory = vi.fn(io.read.nodeFactory);
    for (const key of ["maximumNodes", "maximumPoints"] as const) {
      expect(() =>
        instantiateSceneNodes(document, io.components, {
          ...io.read,
          ...limits,
          nodeFactory,
          [key]: limits[key] - 1,
        }),
      ).toThrow(
        expect.objectContaining({
          code: "UNTRUSTED_INPUT_REJECTED",
          context: expect.objectContaining({
            limitName: key,
            observed: limits[key],
          }),
        }),
      );
    }
    expect(nodeFactory).not.toHaveBeenCalled();
    const roots = instantiateSceneNodes(document, io.components, {
      ...io.read,
      ...limits,
    });
    expect(roots).toHaveLength(limits.maximumNodes);
  },
);

it(
  "keeps both viewer limits opt-in for larger drawings",
  { timeout: 30000 },
  () => {
    const document = drawing(10_001, 501);
    const nodeFactory = vi.fn(io.read.nodeFactory);
    for (const options of [
      { maximumNodes: 10_000 },
      { maximumPoints: 50_000 },
    ]) {
      expect(() =>
        instantiateSceneNodes(document, io.components, {
          ...io.read,
          ...options,
          nodeFactory,
        }),
      ).toThrow(expect.objectContaining({ code: "UNTRUSTED_INPUT_REJECTED" }));
    }
    expect(nodeFactory).not.toHaveBeenCalled();
    const pointCountOf = vi.fn(io.read.pointCountOf);
    expect(
      instantiateSceneNodes(document, io.components, {
        ...io.read,
        pointCountOf,
      }),
    ).toHaveLength(10_001);
    expect(pointCountOf).not.toHaveBeenCalled();
  },
);
