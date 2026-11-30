import { createPlyLoader } from "@fourjs/assets";
import { BufferGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Mesh } from "@fourjs/render";
import { Group } from "@fourjs/scene";
import { expect, it } from "vitest";
import { exportMeshScenePly } from "../src/ply-scene.js";

it("exports independently transformed shared meshes and mixed point draws", async () => {
  const root = new Group(),
    parent = new Group();
  parent.position.set(10, 0, 0);
  parent.add(root);
  const geometry = new BufferGeometry({
    positions: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0),
  });
  const material = new UnlitMaterial(),
    left = new Mesh(geometry, material),
    right = new Mesh(geometry, material);
  root.add(left, right);
  right.position.set(2, 0, 0);
  const read = () =>
    createPlyLoader().load(
      new Response(exportMeshScenePly(root, "binary_big_endian")),
      "world.ply",
    );
  const mesh = await read();
  expect(mesh.indices).toEqual(Uint16Array.of(0, 1, 2, 3, 4, 5));
  expect(mesh.positions[9]).toBe(12);
  root.add(
    new Mesh(
      new BufferGeometry({
        mode: "points",
        positions: Float32Array.of(0, 0, 1, 0, 0, 2),
        indices: Uint16Array.of(1, 1, 0),
      }),
      material,
    ),
  );
  const cloud = await read();
  expect(cloud.mode).toBe("points");
  expect([...cloud.positions.slice(-9)]).toEqual([
    10, 0, 2, 10, 0, 2, 10, 0, 1,
  ]);
});
