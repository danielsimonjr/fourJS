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

describe("LOD.addLevels", () => {
  it("matches addLevel called once per entry", () => {
    const make = () => [new Group(), new Group(), new Group()];
    const one = new LOD();
    const many = new LOD();
    const a = make();
    const b = make();
    one.addLevel(a[0], 20, 0.1).addLevel(a[1]).addLevel(a[2], 5);
    one.addLevel(a[0], 7);
    many.addLevels([
      { node: b[0], distance: 20, hysteresis: 0.1 },
      { node: b[1] },
      { node: b[2], distance: 5 },
      { node: b[0], distance: 7 },
    ]);

    const shape = (lod: LOD, nodes: Group[]) =>
      lod.levels.map((level) => [
        nodes.indexOf(level.node as Group),
        level.distance,
        level.hysteresis,
      ]);
    expect(shape(many, b)).toEqual(shape(one, a));
    expect(shape(many, b)).toEqual([
      [1, 0, 0],
      [2, 5, 0],
      [0, 7, 0],
    ]);

    // A level still leaves with its node, and its distance is free again.
    many.remove(b[2]);
    expect(many.levels.map((level) => level.node)).toEqual([b[1], b[0]]);
    many.addLevels([{ node: new Group(), distance: 5 }]);
    expect(many.levels).toHaveLength(3);
  });

  it("refuses what addLevel refuses and keeps the entries before it", () => {
    const lod = new LOD();
    const first = new Group();
    expect(() =>
      lod.addLevels([
        { node: first, distance: 1 },
        { node: new Group(), distance: 1 },
      ]),
    ).toThrow(/unique within the group/);
    expect(lod.levels.map((level) => level.node)).toEqual([first]);
    expect(() => lod.addLevels([{ node: new Group(), distance: -1 }])).toThrow(
      /nonnegative/,
    );
    expect(() =>
      lod.addLevels([{ node: new Group(), distance: 2, hysteresis: 2 }]),
    ).toThrow(/Hysteresis/);
  });
});
