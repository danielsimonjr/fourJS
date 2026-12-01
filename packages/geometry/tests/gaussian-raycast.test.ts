import { expect, it } from "vitest";
import { Ray, Vector3 } from "@fourjs/math";
import { raycastGaussianSplats } from "../src/index.js";
const g = {
  positions: new Float32Array([0, 0, 0, 0, 0, 5]),
  covariances: new Float32Array([1, 0, 0, 1, 0, 1, 1, 0, 0, 1, 0, 1]),
  colors: new Uint8Array(8).fill(255),
};
it("returns the nearer visible ellipsoid and handles unnormalized and interior rays", () => {
  const ray = new Ray(new Vector3(0, 0, 10), new Vector3(0, 0, -2));
  const hit = raycastGaussianSplats(g, ray)!;
  expect(hit.index).toBe(1);
  expect(hit.parameter).toBeCloseTo((5 - 2 * Math.sqrt(1.0001)) / 2, 12);
  expect(raycastGaussianSplats(g, ray, { far: 1 })).toBeUndefined();
  const colors = g.colors.slice();
  colors[7] = 1;
  expect(raycastGaussianSplats({ ...g, colors }, ray)?.index).toBe(0);
  ray.origin.z = 5;
  expect(raycastGaussianSplats(g, ray)?.parameter).toBeCloseTo(
    Math.sqrt(1.0001),
    12,
  );
});
it("intersects a rotated thin sheet beyond its largest diagonal variance radius", () => {
  const sheet = {
    positions: new Float32Array(3),
    covariances: new Float32Array([1, 0.999, 0, 1, 0, 0]),
    colors: new Uint8Array(4).fill(255),
  };
  const ray = new Ray(new Vector3(1.8, 1.8, 2), new Vector3(0, 0, -1));
  expect(raycastGaussianSplats(sheet, ray)?.index).toBe(0);
  ray.origin.y = -1.8;
  expect(raycastGaussianSplats(sheet, ray)).toBeUndefined();
  expect(() => raycastGaussianSplats(sheet, ray, { sigma: -1 })).toThrow();
  expect(() =>
    raycastGaussianSplats({ ...sheet, colors: new Uint8Array() }, ray),
  ).toThrow();
  ray.direction.set(0, 0, 0);
  expect(() => raycastGaussianSplats(sheet, ray)).toThrow();
});

it("visits farther splats after a nearer hit while retaining the nearest result", () => {
  const source = {
    positions: new Float32Array([0, 0, 0, 0, 0, -3]),
    covariances: new Float32Array([1, 0, 0, 1, 0, 1, 1, 0, 0, 1, 0, 1]),
    colors: new Uint8Array(8).fill(255),
  };
  const hits: number[] = [];
  const nearest = raycastGaussianSplats(
    source,
    new Ray(new Vector3(0, 0, 5), new Vector3(0, 0, -1)),
    { onHit: (index) => hits.push(index) },
  );
  expect(nearest?.index).toBe(0);
  expect(hits).toEqual([0, 1]);
});
