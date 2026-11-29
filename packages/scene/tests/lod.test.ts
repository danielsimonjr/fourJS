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
