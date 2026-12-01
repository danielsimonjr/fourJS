import { expect, it } from "vitest";
import * as T from "three";
import { computeSolidVoxels } from "three/addons/lighting/vxgi/VXGISceneCollector.js";
import { BufferGeometry } from "@fourjs/geometry";
import { Vector3 } from "@fourjs/math";
import { StandardMaterial } from "@fourjs/materials";
import { Mesh } from "@fourjs/render";
import { Scene } from "@fourjs/scene";
import { voxelSolidInterior } from "../src/voxel-solid.js";

it.each([
  "closed",
  "mirrored",
  "inward",
  "open",
  "transparent",
  "cutout",
  "double",
])("matches every upstream 2×2×2 interior bit for %s geometry", (mode) => {
  const cube = new T.BoxGeometry(2, 2, 2),
    positions = cube.attributes.position.array,
    idx = Array.from(cube.index.array);
  if (mode === "open") idx.splice(0, 6);
  if (mode === "inward")
    for (let i = 0; i < idx.length; i += 3)
      [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
  cube.setIndex(idx);
  const opaque = new T.MeshStandardMaterial({
    transparent: mode === "transparent",
    alphaTest: mode === "cutout" ? 0.1 : 0,
    side: mode === "double" ? T.DoubleSide : T.FrontSide,
  });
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
    ref = new T.Scene(),
    a = new Mesh(geometry, material),
    b = new T.Mesh(cube, opaque);
  a.position.set(0.125, 0.25, 0.125);
  b.position.set(0.125, 0.25, 0.125);
  if (mode === "mirrored") {
    a.scale.x = -1;
    b.scale.x = -1;
  }
  scene.add(a);
  ref.add(b);
  ref.updateMatrixWorld();
  const expected = new Uint8Array(12 ** 3);
  computeSolidVoxels(
    ref,
    {
      boundsMin: new T.Vector3(-1.5, -1.5, -1.5),
      voxelSize: 0.25,
      gridSize: new T.Vector3(12, 12, 12),
      layers: new T.Layers(),
      exclude: new Set(),
    },
    expected,
  );
  const actual = voxelSolidInterior(
    scene,
    {},
    new Vector3(-1.5, -1.5, -1.5),
    0.25,
    [12, 12, 12],
  );
  expect(actual).toEqual(expected);
  expect(actual.some((v) => v === 255)).toBe(
    mode === "closed" || mode === "mirrored",
  );
  cube.dispose();
  geometry.dispose();
  opaque.dispose();
  material.dispose();
});
