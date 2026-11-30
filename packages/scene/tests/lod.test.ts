import { describe, expect, it } from "vitest";
import { Group, LOD, isLODGroup, isLODVisible } from "../src/index.js";

describe("LOD", () => {
  it("sorts, updates, and unregisters levels when they are reparented", () => {
    const lod = new LOD(),
      near = new Group(),
      far = new Group(),
      normal = new Group();
    expect(isLODGroup(lod)).toBe(true);
    expect(isLODGroup(normal)).toBe(false);
    expect(isLODGroup(null)).toBe(false);
    expect(lod.levelAtDistance(100)).toBeUndefined();
    lod.add(normal).addLevel(far, 20).addLevel(near, 5);
    expect(lod.levelAtDistance(0)).toBe(near);
    expect(lod.levelAtDistance(20)).toBe(far);
    expect(lod.addLevel(far, 10).levelAtDistance(10)).toBe(far);
    for (const distance of [-1, NaN, Infinity, 5])
      expect(() => lod.addLevel(normal, distance)).toThrow();
    new Group().add(near);
    expect(lod.levels).toHaveLength(1);
    expect(lod.levelAtDistance(0)).toBe(far);
    lod.add(near);
    expect(lod.levels).toHaveLength(1);
    expect(isLODVisible(near, new Group())).toBe(true);
    lod.remove(far);
    expect(lod.levels).toHaveLength(0);
  });
});

it("uses the active hysteresis band for CPU picking and validates it on registration", () => {
  const lod = new LOD(),
    near = new Group(),
    far = new Group(),
    camera = new Group();
  expect(lod.update(camera)).toBeUndefined();
  expect(lod.getCurrentLevel()).toBe(0);
  lod.autoUpdate = false;
  lod.addLevel(near, 0).addLevel(far, 10, 0.2);
  expect(isLODVisible(near, camera)).toBe(true);
  lod.autoUpdate = true;
  camera.transform.position.set(0, 0, 11);
  expect(isLODVisible(far, camera)).toBe(true);
  camera.transform.position.set(0, 0, 8);
  expect(isLODVisible(far, camera)).toBe(true);
  camera.transform.position.set(0, 0, 7.9);
  expect(isLODVisible(near, camera)).toBe(true);
  for (const h of [-0.1, 1.1, NaN])
    expect(() => lod.addLevel(far, 10, h)).toThrow();
});

it("reports an authored frozen level until the requested camera has a selection", () => {
  const lod = new LOD(),
    near = new Group(),
    far = new Group(),
    camera = new Group();
  lod.addLevel(near, 0).addLevel(far, 8);
  lod.autoUpdate = false;
  expect(lod.getCurrentLevel(camera)).toBe(0);
  lod.initialLevel = far;
  expect(lod.getCurrentLevel()).toBe(1);
  expect(lod.getCurrentLevel(camera)).toBe(1);
  lod.update(camera);
  expect(lod.getCurrentLevel(camera)).toBe(0);
  expect(lod.getCurrentLevel(new Group())).toBe(1);
});
