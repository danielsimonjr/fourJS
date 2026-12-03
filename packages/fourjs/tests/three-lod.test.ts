import { Group, LOD } from "@fourjs/scene";
import * as THREE from "three";
import { expect, it } from "vitest";
import { parseThreeObject } from "../src/index.js";

it("resolves serialized LOD children and switches previously hidden levels with hysteresis", () => {
  const source = new THREE.LOD();
  const near = new THREE.Group(),
    far = new THREE.Group(),
    other = new THREE.Group();
  source.add(other);
  source.addLevel(far, 10, 0.2);
  source.addLevel(near, 0);
  source.update(new THREE.PerspectiveCamera());
  expect(far.visible).toBe(false);
  const asset = parseThreeObject(source.toJSON());
  const lod = asset.root as LOD;
  const camera = new Group();
  expect(lod.levels.map((level) => level.node.id)).toEqual([
    near.uuid,
    far.uuid,
  ]);
  expect(lod.children.map((child) => child.id)).toEqual(
    source.children.map((child) => child.uuid),
  );
  expect(asset.nodes.get(far.uuid)?.visible).toBe(false);
  for (const [distance, selected] of [
    [0, near],
    [11, far],
    [9, far],
    [7, near],
  ] as const)
    expect(lod.selectForView(camera, distance)?.id).toBe(selected.uuid);
  const eye = new THREE.PerspectiveCamera();
  eye.position.z = 20;
  eye.updateMatrixWorld();
  source.update(eye);
  source.autoUpdate = false;
  const frozen = parseThreeObject(source.toJSON()).root as LOD;
  expect(frozen.selectForView(camera, 0)?.id).toBe(far.uuid);
  expect(frozen.update(camera)?.id).toBe(near.uuid);
  expect((parseThreeObject(source.toJSON()).root as LOD).autoUpdate).toBe(
    false,
  );
  asset.dispose();
});

it("rejects LOD references outside the group's children", () => {
  expect(() =>
    parseThreeObject({
      object: {
        type: "LOD",
        uuid: "root",
        levels: [{ object: "root", distance: 0 }],
      },
    }),
  ).toThrow(/direct child/);
});
