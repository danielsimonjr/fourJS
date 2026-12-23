import { it, expect } from "vitest";
import { Box3, Sphere } from "@fourjs/math";
import {
  BufferGeometry,
  computeMorphBoundingBox,
  computeMorphBoundingSphere,
} from "../src/index.js";

it("encloses all absolute targets around the same center and radius as r187", () => {
  const positions = Float32Array.of(-1, 0, 0, 0, 3, 0, 1, 0, 0);
  const poses = [
    Float32Array.of(-6, -4, -1, 1, 0, 1, 2, 2, 0),
    Float32Array.of(2, 3, 5, 9, 1, 0, 3, 2, 1),
  ];
  const g = new BufferGeometry({
    positions,
    positions1: poses[0],
    extraMorphTargets: [{ positions: poses[1] }],
  });
  const box = new Box3(),
    sphere = new Sphere();
  // three r187 bounding box and sphere
  for (const [max, center, radius] of [
    [9, [1.5, -0.5, 2], 8.803408430829505],
    [13, [3.5, -0.5, 2], 10.559356040971437],
  ]) {
    poses[1][3] = max;
    g.markDirty();
    expect(computeMorphBoundingBox(g, box)).toBe(box);
    expect(box.min.toArray()).toEqual([-6, -4, -1]);
    expect(box.max.toArray()).toEqual([max, 3, 5]);
    expect(computeMorphBoundingSphere(g, sphere)).toBe(sphere);
    expect(sphere.center.toArray()).toEqual(center);
    expect(sphere.radius).toBeCloseTo(radius, 12);
    expect(g.computeBounds().max.x).toBe(1);
  }
});

it("handles empty meshes and meshes with only base positions", () => {
  const sphere = new Sphere(),
    box = new Box3();
  const empty = new BufferGeometry({ positions: new Float32Array() });
  expect(computeMorphBoundingSphere(empty, sphere).isEmpty()).toBe(true);
  expect(computeMorphBoundingBox(empty, box).isEmpty()).toBe(true);
  const g = new BufferGeometry({
    positions: Float32Array.of(-1, 0, 0, 1, 0, 0, 0, 1, 0),
  });
  expect(computeMorphBoundingBox(g, box).max.toArray()).toEqual([1, 1, 0]);
  expect(computeMorphBoundingSphere(g, sphere).radius).toBeCloseTo(
    Math.sqrt(1.25),
  );
});
