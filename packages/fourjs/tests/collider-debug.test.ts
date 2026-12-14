import { DebugDrawBuffer, debugDrawStreams } from "@fourjs/diagnostics";
import { Vector2, Vector3 } from "@fourjs/math";
import {
  Collider,
  RigidBody,
  type CollisionShape,
  type PhysicsDimension,
} from "@fourjs/physics";
import { Group } from "@fourjs/scene";
import { it, expect } from "vitest";
import { collectColliderShapes } from "../src/collider-debug.js";

function bodyWith(shape: CollisionShape) {
  const body = new Group();
  body.addComponent(new RigidBody({ type: "static" }));
  const collider = new Collider({ shape });
  body.addComponent(collider);
  return { body, collider };
}

const vertices = [new Vector2(-1, 0), new Vector2(0, 2), new Vector2(1, 0)];
const corners = [
  new Vector3(),
  new Vector3(1, 0, 0),
  new Vector3(0, 1, 0),
  new Vector3(0, 0, 1),
];
const grid = {
  type: "height-field",
  rows: 2,
  columns: 2,
  heights: [0, 1, 2, 3],
  scale: new Vector3(2, 2, 4),
} as const;
const cases: [PhysicsDimension, CollisionShape, number][] = [
  ["2d", { type: "circle", radius: 1 }, 32],
  ["2d", { type: "rectangle", halfExtents: new Vector2(1, 2) }, 4],
  ["2d", { type: "capsule", radius: 1, halfHeight: 2 }, 34],
  ["2d", { type: "chain", vertices }, 3],
  ["2d", { type: "polyline", vertices }, 2],
  ["2d", { type: "polygon", vertices }, 3],
  ["3d", { type: "sphere", radius: 1 }, 96],
  ["3d", { type: "box", halfExtents: new Vector3(1, 2, 3) }, 12],
  ["3d", { type: "capsule", radius: 1, halfHeight: 2 }, 132],
  ["3d", { type: "cone", radius: 1, halfHeight: 2 }, 36],
  ["3d", { type: "cylinder", radius: 1, halfHeight: 2 }, 68],
  ["3d", { type: "convex-hull", points: corners }, 12],
  ["3d", { type: "triangle-mesh", vertices: corners, indices: [0, 1, 2] }, 3],
  ["3d", grid, 4],
];
it.each(cases)("draws a %s %j collider", (dimension, shape, segments) => {
  const { body } = bodyWith(shape);
  const buffer = new DebugDrawBuffer();
  expect(collectColliderShapes(body, buffer, { dimension })).toBe(1);
  expect(buffer.lineCount).toBe(segments);
  const { positions } = debugDrawStreams(buffer);
  expect(positions.every(Number.isFinite)).toBe(true);
  if (dimension === "2d")
    for (let i = 2; i < positions.length; i += 3) expect(positions[i]).toBe(0);
  if (shape.type === "height-field")
    expect(Array.from(positions.slice(0, 12))).toEqual([
      -1, 0, -2, -1, 2, 2, -1, 0, -2, 1, 4, -2,
    ]);
  if (shape.type === "cone")
    expect(Array.from(positions.slice(0, 6))).toEqual([1, -2, 0, 0, 2, 0]);
});
it("rotates a 3D offset in the body frame and composes noncommuting rotations", () => {
  const { body, collider } = bodyWith({
    type: "box",
    halfExtents: new Vector3(1, 2, 3),
  });
  body.position.set(2, 3, 4);
  body.rotation.setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2);
  collider.offset.position.set(1, 0, 0);
  collider.offset.rotation.setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2);
  const buffer = new DebugDrawBuffer();
  collectColliderShapes(body, buffer, { dimension: "3d" });
  expect(Array.from(debugDrawStreams(buffer).positions.slice(0, 6))).toEqual([
    expect.closeTo(0, 6),
    6,
    4,
    expect.closeTo(0, 6),
    6,
    2,
  ]);
});
it("prunes invisible or disabled branches and can select hidden triggers by component", () => {
  const { body, collider } = bodyWith({ type: "circle", radius: 1 });
  const parent = new Group().add(body);
  const buffer = new DebugDrawBuffer();
  parent.visible = false;
  const options = { dimension: "2d" } as const;
  expect(collectColliderShapes(body, buffer, options)).toBe(0);
  expect(collectColliderShapes(parent, buffer, options)).toBe(0);
  expect(
    collectColliderShapes(parent, buffer, {
      ...options,
      includeHidden: true,
      filter: (c) => c === collider,
    }),
  ).toBe(1);
  parent.enabled = false;
  expect(
    collectColliderShapes(body, buffer, { ...options, includeHidden: true }),
  ).toBe(0);
  parent.enabled = parent.visible = true;
  expect(
    collectColliderShapes(body, buffer, { ...options, filter: () => false }),
  ).toBe(0);
  collider.dispose();
  expect(collectColliderShapes(body, buffer, options)).toBe(0);
  expect(buffer.lineCount).toBe(32);
});
it("skips orphan colliders and reports incompatible shapes", () => {
  const node = new Group();
  const buffer = new DebugDrawBuffer();
  node.addComponent(new Collider({ shape: { type: "sphere", radius: 1 } }));
  expect(collectColliderShapes(node, buffer, { dimension: "3d" })).toBe(0);
  node.addComponent(new RigidBody({ type: "static" }));
  expect(() =>
    collectColliderShapes(node, buffer, { dimension: "2d" }),
  ).toThrow();
  expect(buffer.lineCount).toBe(0);
});
