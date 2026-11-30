import { Vector3 } from "@fourjs/math";
import { expect, it } from "vitest";
import {
  parametricGeometry,
  kleinSurface,
  planeSurface,
  mobiusSurface,
  mobiusTubeSurface,
} from "../src/index.js";
it("samples the reference surfaces with the native UV mesh builder", () => {
  const p = new Vector3();
  planeSurface(0.25, 0.75, p);
  expect([p.x, p.y, p.z]).toEqual([0.25, 0, 0.75]);
  kleinSurface(0, 0, p);
  expect(p.x).toBe(4);
  kleinSurface(0, 0.5, p);
  expect(p.x).toBeCloseTo(-6);
  mobiusTubeSurface(0, 0, p);
  expect(p.x).toBe(2.375);
  const a = new Vector3();
  mobiusSurface(0.2, 0, a);
  mobiusSurface(0.8, 1, p);
  expect(a.distanceTo(p)).toBeLessThan(1e-10);
  for (const surface of [
    planeSurface,
    kleinSurface,
    mobiusSurface,
    mobiusTubeSurface,
  ]) {
    const g = parametricGeometry(surface, 8, 6);
    expect(g.vertexCount).toBe(63);
    expect(g.indices).toHaveLength(288);
    expect(g.normals!.every(Number.isFinite)).toBe(true);
  }
});
