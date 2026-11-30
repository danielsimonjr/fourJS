import { SphericalHarmonics3, Vector3 } from "@fourjs/math";
import { expect, it } from "vitest";
import { Group, LightProbeGrid } from "../src/index.js";

it("interpolates all nine coefficients across eight centered cells with r187 normal offset", () => {
  const grid = new LightProbeGrid(4, 6, 8, 2, 2, 2);
  const sh = new SphericalHarmonics3(),
    expected = new SphericalHarmonics3(),
    out = new Vector3();
  for (let z = 0; z < 2; z++)
    for (let y = 0; y < 2; y++)
      for (let x = 0; x < 2; x++) {
        const value = x + 2 * y + 4 * z;
        for (let i = 0; i < 9; i++) sh.coefficients[i].set(i * value, value, 1);
        grid.setProbe(x, y, z, sh);
      }
  const n = new Vector3(1, 2, 3).normalize();
  const position = new Vector3(-n.x, -1.5 * n.y, -2 * n.z);
  for (let i = 0; i < 9; i++) expected.coefficients[i].set(i * 3.5, 3.5, 1);
  expect(grid.sampleIrradiance(position, n, out)).toBe(true);
  expect(
    out.distanceTo(expected.getIrradianceAt(n, new Vector3())),
  ).toBeLessThan(1e-7);
});
it("maps transformed cell centers, clamps the biased boundary and rejects samples outside or singular", () => {
  const grid = new LightProbeGrid(4, 2, 2, 2, 1, 1),
    group = new Group();
  group.transform.position.set(10, 0, 0);
  group.transform.scale.set(2, 1, 1);
  group.add(grid);
  const out = new Vector3(),
    normal = new Vector3(0, 1, 0);
  expect(grid.getProbePosition(0, 0, 0, out).x).toBe(8);
  expect(grid.getProbePosition(1, 0, 0, out).x).toBe(12);
  expect(grid.sampleIrradiance(new Vector3(14, 0, 0), normal, out)).toBe(true);
  for (const p of [
    [5, 0, 0],
    [15, 0, 0],
    [10, -4, 0],
    [10, 4, 0],
    [10, 0, -4],
    [10, 0, 4],
  ])
    expect(grid.sampleIrradiance(new Vector3(...p), normal, out)).toBe(false);
  group.transform.scale.set(0, 1, 1);
  expect(grid.sampleIrradiance(new Vector3(10, 0, 0), normal, out)).toBe(false);
  expect(out.length()).toBe(0);
});
it("validates storage and indices before sampling", () => {
  const grid = new LightProbeGrid(),
    out = new Vector3();
  expect(grid.coefficients.length).toBe(27);
  for (const args of [
    [0],
    [1, 0],
    [1, 1, Infinity],
    [1, 1, 1, 2.5],
    [1, 1, 1, 10000, 10000, 1],
  ])
    expect(() => new LightProbeGrid(...args)).toThrow(RangeError);
  for (const ids of [
    [0.5, 0, 0],
    [0, 0.5, 0],
    [0, 0, 0.5],
    [-1, 0, 0],
    [1, 0, 0],
    [0, -1, 0],
    [0, 1, 0],
    [0, 0, -1],
    [0, 0, 1],
  ])
    expect(() => grid.getProbePosition(ids[0], ids[1], ids[2], out)).toThrow(
      RangeError,
    );
});
