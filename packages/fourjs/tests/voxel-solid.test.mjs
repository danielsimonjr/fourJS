import { expect, it } from "vitest";
import { BufferGeometry } from "@fourjs/geometry";
import { Vector3 } from "@fourjs/math";
import { StandardMaterial } from "@fourjs/materials";
import { Mesh } from "@fourjs/render";
import { Scene } from "@fourjs/scene";
import { voxelSolidInterior } from "../src/voxel-solid.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

it.each([
  "closed",
  "mirrored",
  "inward",
  "open",
  "transparent",
  "cutout",
  "double",
])("matches every upstream 2×2×2 interior bit for %s geometry", (mode) => {
  // r187 BoxGeometry(2, 2, 2)
  const { positions, indices: idx } = reference("box");
  if (mode === "open") idx.splice(0, 6);
  if (mode === "inward")
    for (let i = 0; i < idx.length; i += 3)
      [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
  const material = new StandardMaterial({
    transparent: mode === "transparent",
    alphaCutoff: mode === "cutout" ? 0.1 : null,
    side: mode === "double" ? "double" : "front",
  });
  const geometry = new BufferGeometry({
    positions,
    indices: Uint16Array.from(idx),
  });
  const scene = new Scene(),
    a = new Mesh(geometry, material);
  a.position.set(0.125, 0.25, 0.125);
  if (mode === "mirrored") a.scale.x = -1;
  scene.add(a);
  const actual = voxelSolidInterior(
    scene,
    {},
    new Vector3(-1.5, -1.5, -1.5),
    0.25,
    [12, 12, 12],
  );
  expect(actual).toEqual(reference(mode));
  expect(actual.some((v) => v === 255)).toBe(
    mode === "closed" || mode === "mirrored",
  );
  geometry.dispose();
  material.dispose();
});
