import { expect, it } from "vitest";
import { SphericalHarmonics3 } from "@fourjs/math";
import { LightProbeGrid } from "@fourjs/scene";
import { collectSceneLights, createSceneLights } from "@fourjs/render";
import { LightProbeGridHelper } from "../src/index.js";

it("visualizes oriented harmonics at a transformed probe and follows coefficient edits", () => {
  const grid = new LightProbeGrid(),
    sh = new SphericalHarmonics3();
  grid.transform.position.set(2, 0, 0);
  sh.coefficients[3].set(1, 0, 0);
  grid.setProbe(0, 0, 0, sh);
  const helper = new LightProbeGridHelper(grid, 0.25);
  expect(helper.geometry.positions[0]).toBe(2.25);
  expect(helper.geometry.indices?.length).toBe(24);
  expect(helper.geometry.colors![0]).toBeCloseTo((0.488603 * 2) / 3);
  expect(helper.geometry.colors![4]).toBe(0);
  helper.transform.position.set(1, 0, 0);
  grid.intensity = 0.5;
  helper.update();
  expect(helper.geometry.positions[0]).toBe(1.25);
  expect(helper.geometry.colors![0]).toBeCloseTo(0.488603 / 3);
  helper.transform.scale.set(0, 1, 1);
  expect(() => helper.update()).toThrow(RangeError);
  expect(() => new LightProbeGridHelper(grid, 0)).toThrow(RangeError);
  helper.dispose();
});
it("collects visible grids in scene order and clears them between frames", () => {
  const a = new LightProbeGrid(),
    b = new LightProbeGrid(),
    lights = createSceneLights();
  a.add(b);
  collectSceneLights(a, lights);
  expect(lights.probeGrids).toEqual([a, b]);
  b.visible = false;
  collectSceneLights(a, lights);
  expect(lights.probeGrids).toEqual([a]);
  collectSceneLights(a, lights, 0);
  expect(lights.probeGrids).toEqual([]);
});
