import { expect, it } from "vitest";
import { LightProbeGrid } from "@fourjs/scene";
import { collectSceneLights, createSceneLights } from "../src/index.js";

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
