import { expect, it } from "vitest";
import * as T from "three";
import { Group, LOD, PerspectiveCamera } from "@fourjs/scene";
import { writeThreeObject, parseThreeObject } from "../src/index.ts";

it("preserves actual r187 distance/zoom transitions, hysteresis and ordinary children", () => {
  const lod = new LOD(),
    hi = new Group(),
    lo = new Group(),
    helper = new Group(),
    camera = new PerspectiveCamera({ zoom: 2 });
  lod.addLevel(lo, 10, 0.2);
  lod.add(helper);
  lod.addLevel(hi, 0);
  lod.position.x = 3;
  lod.update(camera);
  const doc = writeThreeObject(lod),
    ref = new T.ObjectLoader().parse(JSON.parse(JSON.stringify(doc))),
    eye = new T.PerspectiveCamera();
  eye.zoom = camera.zoom;
  ref.updateMatrixWorld(true);
  expect(
    ref.levels.map((l) => [l.object.uuid, l.distance, l.hysteresis]),
  ).toEqual([
    [hi.id, 0, 0],
    [lo.id, 10, 0.2],
  ]);
  for (const distance of [15, 20, 18, 16, 15.9, 22]) {
    camera.position.set(3, 0, distance);
    eye.position.set(3, 0, distance);
    eye.updateMatrixWorld();
    const expected = lod.update(camera);
    ref.update(eye);
    expect(ref.levels[ref.getCurrentLevel()].object.uuid).toBe(expected.id);
    expect(ref.getObjectByProperty("uuid", helper.id).visible).toBe(true);
  }
  expect(hi.visible).toBe(true);
  expect(lo.visible).toBe(true);
});

it("exports frozen levels per camera, falls back to authored initial state and round-trips nested empty groups", () => {
  const root = new LOD(),
    a = new LOD(),
    b = new Group(),
    near = new PerspectiveCamera(),
    far = new PerspectiveCamera();
  root.addLevel(a, 0);
  root.addLevel(b, 8, 0.1);
  root.autoUpdate = false;
  root.initialLevel = b;
  const load = (options) =>
    new T.ObjectLoader().parse(writeThreeObject(root, options));
  expect(load().levels.map((level) => level.object.visible)).toEqual([
    false,
    true,
  ]);
  far.position.z = 20;
  root.update(far);
  root.update(near);
  expect(load().levels.map((level) => level.object.visible)).toEqual([
    true,
    false,
  ]);
  expect(
    load({ lodView: far }).levels.map((level) => level.object.visible),
  ).toEqual([false, true]);
  const asset = parseThreeObject(
    JSON.parse(JSON.stringify(writeThreeObject(root, { lodView: far }))),
  );
  expect(asset.root.autoUpdate).toBe(false);
  expect(asset.root.initialLevel.id).toBe(b.id);
  expect(asset.root.levels[0].node.levels).toEqual([]);
  asset.dispose();
});
