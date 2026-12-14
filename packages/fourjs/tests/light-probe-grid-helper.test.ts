import { buildRenderList } from "@fourjs/render";
import { expect, it } from "vitest";
import { SphericalHarmonics3 } from "@fourjs/math";
import { LightProbeGrid } from "@fourjs/scene";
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
  const material = helper.material;
  helper.visible = false;
  expect(buildRenderList(helper, [])).toHaveLength(0);
  grid.intensity = 0.5;
  helper.update();
  expect(helper.visible).toBe(false);
  helper.visible = true;
  expect(buildRenderList(helper, [])).toHaveLength(1);
  expect(helper.material).toBe(material);
  expect(material.vertexColors).toBe(true);
  expect(helper.geometry.positions[0]).toBe(1.25);
  expect(helper.geometry.colors![0]).toBeCloseTo(0.488603 / 3);
  helper.transform.scale.set(0, 1, 1);
  expect(() => helper.update()).toThrow(RangeError);
  expect(() => new LightProbeGridHelper(grid, 0)).toThrow(RangeError);
  helper.dispose();
});
