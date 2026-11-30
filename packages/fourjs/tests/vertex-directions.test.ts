import { expect, it } from "vitest";
import { DebugDrawBuffer, debugDrawStreams } from "@fourjs/diagnostics";
import { BufferGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Renderable } from "@fourjs/render";
import { Group } from "@fourjs/scene";
import { collectVertexDirections } from "../src/vertex-directions.js";

it("keeps normals and tangents perpendicular under a nonuniform parent transform", () => {
  const geometry = new BufferGeometry({
    mode: "points",
    positions: Float32Array.of(1, 0, 0),
    normals: Float32Array.of(1, 1, 0),
    tangents: Float32Array.of(1, -1, 0, -1),
  });
  const material = new UnlitMaterial(),
    draw = new Renderable(geometry, material),
    group = new Group(),
    buffer = new DebugDrawBuffer();
  group.add(draw);
  group.position.set(3, 0, 0);
  group.scale.set(2, 1, 1);
  expect(collectVertexDirections(buffer, draw, "normal", Math.sqrt(5))).toBe(1);
  expect(
    collectVertexDirections(
      buffer,
      draw,
      "tangent",
      Math.sqrt(5),
      [0, 1, 0, 1],
    ),
  ).toBe(1);
  const streams = debugDrawStreams(buffer);
  expect([...streams.positions]).toEqual([5, 0, 0, 6, 2, 0, 5, 0, 0, 7, -1, 0]);
  expect([...streams.colors.slice(-4)]).toEqual([0, 1, 0, 1]);
  group.position.set(-3, 0, 0);
  buffer.clear();
  collectVertexDirections(buffer, draw, "normal", 0);
  expect([...debugDrawStreams(buffer).positions]).toEqual([-1, 0, 0, -1, 0, 0]);
  geometry.tangents = undefined;
  expect(collectVertexDirections(buffer, draw, "tangent")).toBe(0);
  expect(() =>
    collectVertexDirections(buffer, draw, "normal", Infinity),
  ).toThrow();
  geometry.dispose();
  material.dispose();
});
