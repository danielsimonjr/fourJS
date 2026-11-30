import { expect, it } from "vitest";
import { Mesh } from "@fourjs/render";
import { StandardMaterial } from "@fourjs/materials";
import { boxGeometry } from "@fourjs/geometry";
import { RoomEnvironment } from "../src/room-environment.js";
it("shares the studio box and disposes only its own resources, including removed props", () => {
  const room = new RoomEnvironment();
  const boxes = room.children.filter((node) => node instanceof Mesh);
  expect(boxes).toHaveLength(13);
  expect(new Set(boxes.map((mesh) => mesh.geometry)).size).toBe(1);
  const extra = new Mesh(boxGeometry(), new StandardMaterial());
  room.remove(boxes[0]);
  room.add(extra);
  room.dispose();
  room.dispose();
  for (const mesh of boxes) {
    expect(mesh.geometry.disposed).toBe(true);
    expect((mesh.material as StandardMaterial).disposed).toBe(true);
  }
  expect(extra.material.disposed).toBe(false);
  expect(extra.geometry.disposed).toBe(false);
  extra.material.dispose();
  extra.geometry.dispose();
});
