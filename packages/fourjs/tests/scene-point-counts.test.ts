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
