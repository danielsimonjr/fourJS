import { DebugEnvironment } from "../src/debug-environment.js";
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

it("owns the calibration room panels and keeps their HDR emission independent of diffuse color", () => {
  const env = new DebugEnvironment();
  const meshes = env.children.filter((n) => n instanceof Mesh);
  expect(meshes.length).toBe(4);
  expect(new Set(meshes.map((m) => m.geometry)).size).toBe(1);
  expect(meshes[0].material.side).toBe("back");
  for (const [i, m] of meshes.slice(1).entries()) {
    const mat = m.material as StandardMaterial;
    expect(mat.baseColor[i]).toBe(1);
    expect(mat.baseColor[(i + 1) % 3]).toBe(0);
    expect(mat.emissive).toEqual([10, 10, 10]);
  }
  const external = new Mesh(boxGeometry(), new StandardMaterial());
  env.remove(meshes[1]);
  env.add(external);
  env.dispose();
  env.dispose();
  expect(
    meshes.every(
      (m) => m.geometry.disposed && (m.material as StandardMaterial).disposed,
    ),
  ).toBe(true);
  expect(external.geometry.disposed).toBe(false);
  expect(external.material.disposed).toBe(false);
  external.geometry.dispose();
  external.material.dispose();
});
