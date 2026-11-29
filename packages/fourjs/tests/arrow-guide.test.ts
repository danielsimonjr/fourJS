import { describe, it, expect } from "vitest";
import { Vector3 } from "@fourjs/math";
import { Group, resolveWorldTransform } from "@fourjs/scene";
import { ArrowGuide } from "../src/arrow-guide.js";

describe("ArrowGuide", () => {
  it("places a cone tip at origin plus normalized direction times length under a parent", () => {
    const parent = new Group();
    parent.transform.position.z = 7;
    const guide = new ArrowGuide({
      origin: { x: 2, y: 1, z: 0 },
      direction: { x: 3, y: 4, z: 0 },
      length: 5,
      headLength: 1,
      headWidth: 0.5,
    });
    parent.add(guide);
    const tip = new Vector3(0, 0.5, 0).applyMatrix4(
      resolveWorldTransform(guide.head),
    );
    expect(tip.x).toBeCloseTo(5);
    expect(tip.y).toBeCloseTo(5);
    expect(tip.z).toBeCloseTo(7);
    expect(guide.shaft.material).toBe(guide.head.material);
  });
  it("reuses geometry through direction and length changes and releases its resources", () => {
    const guide = new ArrowGuide(),
      geometry = guide.head.geometry;
    guide.setDirection({ x: 0, y: -2, z: 0 }).setLength(2, 2, 1);
    expect(guide.shaft.visible).toBe(false);
    expect(
      new Vector3(0, 0.5, 0).applyMatrix4(resolveWorldTransform(guide.head)).y,
    ).toBeCloseTo(-2);
    guide.setLength(0);
    expect(guide.head.visible).toBe(false);
    expect(guide.head.geometry).toBe(geometry);
    guide.dispose();
    expect(geometry.disposed).toBe(true);
    expect(guide.material.disposed).toBe(true);
  });
  it("rejects invalid poses and dimensions before changing an existing guide", () => {
    const guide = new ArrowGuide();
    expect(() => guide.setLength(1, 2)).toThrow(RangeError);
    expect(() => guide.setDirection({ x: 0, y: 0, z: 0 })).toThrow(RangeError);
    expect(
      () => new ArrowGuide({ origin: { x: Infinity, y: 0, z: 0 } }),
    ).toThrow(RangeError);
    expect(guide.shaft.transform.scale.y).toBeCloseTo(0.8);
  });
});
