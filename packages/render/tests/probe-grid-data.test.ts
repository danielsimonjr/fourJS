import { LightProbeGrid } from "@fourjs/scene";
import { expect, it } from "vitest";
import { packLightProbeGrids } from "../src/probe-grid-data.js";

it("orders overlapping volumes by priority and child order, excludes singular transforms and packs updated coefficients", () => {
  const first = new LightProbeGrid(2, 4, 6, 2, 1, 1),
    second = new LightProbeGrid(),
    hidden = new LightProbeGrid();
  first.transform.position.set(3, 0, 0);
  hidden.transform.scale.set(1, 0, 1);
  first.coefficients[27 + 2] = 9;
  second.coefficients[0] = 5;
  const data = packLightProbeGrids([first, second, hidden]);
  expect(data[0]).toBe(2);
  expect(Array.from(data.slice(24, 28))).toEqual([1, 1, 1, 13]);
  expect(data[52]).toBe(5);
  expect(Array.from(data.slice(40, 44))).toEqual([-3, 0, 0, 1]);
  expect(Array.from(data.slice(44, 52))).toEqual([2, 4, 6, 1, 2, 1, 1, 22]);
  expect(data[4 * (22 + 9) + 2]).toBe(9);
  first.priority = 2;
  first.coefficients[0] = 3;
  expect(packLightProbeGrids([first, second])[52]).toBe(3);
  expect(Array.from(packLightProbeGrids([]))).toEqual([0, 0, 0, 0]);
});
