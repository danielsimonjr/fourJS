import { expect, test } from "@playwright/test";
import { loadProbe } from "./fixtures/cube-background-check.js";

import { registerMrtTest } from "./fixtures/mrt-check.js";
registerMrtTest("webgl");

test("copies active, canvas and resolved framebuffers into a nonzero mip like r187", async ({
  page,
}) => {
  await loadProbe(
    page,
    "framebuffer-copy-page.mjs",
    "[data-framebuffer-copy='ready']",
  );
  const [active, canvas, resolved] = await page.evaluate(() =>
    (
      window as unknown as { probeFramebufferCopy(): Promise<number[][]> }
    ).probeFramebufferCopy(),
  );
  expect(active.slice(0, 4)).toEqual([96, 32, 128, 255]);
  expect(canvas.slice(12)).toEqual([128, 64, 255, 255]);
  expect(resolved).toEqual(
    Array.from({ length: 4 }, () => [255, 0, 255, 255]).flat(),
  );
});

test("renders stereo eyes in separate array viewports and switches detail at distance", async ({
  page,
}) => {
  await loadProbe(page, "compat-scene-page.mjs", "[data-compat-scene=ready]");
  const frames = await page.evaluate(() =>
    (window as unknown as { compatStereo(): number[][][] }).compatStereo(),
  );
  const black = [0, 0, 0];
  const near = [[255, 0, 0], [0, 255, 0], black, black];
  const far = [[0, 0, 255], [255, 255, 0], black, black];
  expect(frames).toEqual([near, near, far, near]);
});

test("updates vertex-tinted line dashes and sized point sprites", async ({
  page,
}) => {
  await loadProbe(page, "compat-scene-page.mjs", "[data-compat-scene=ready]");
  const frames = await page.evaluate(() =>
    (
      window as unknown as { compatPrimitives(): number[][][] }
    ).compatPrimitives(),
  );
  const black = [0, 0, 0],
    red = [255, 0, 0],
    green = [0, 255, 0],
    blue = [0, 0, 255];
  expect(frames).toEqual([
    [red, black, green, green, black],
    [red, red, black, black, blue],
  ]);
});

test("faces a textured billboard toward a moving camera and updates rotation and attenuation", async ({
  page,
}) => {
  await loadProbe(page, "compat-scene-page.mjs", "[data-compat-scene=ready]");
  const frames = await page.evaluate(() =>
    (
      window as unknown as { compatBillboard(): number[][][] }
    ).compatBillboard(),
  );
  const black = [0, 0, 0],
    red = [255, 0, 0],
    green = [0, 255, 0];
  expect(frames).toEqual([
    [black, red, green],
    [black, red, green],
    [red, green, black],
    [black, red, green],
    [[0, 0, 255]],
  ]);
});

test("issues instanced GL draws and refreshes edited matrices, tints and active count", async ({
  page,
}) => {
  await loadProbe(page, "compat-scene-page.mjs", "[data-compat-scene=ready]");
  const result = await page.evaluate(() =>
    (
      window as unknown as {
        compatInstances(): { calls: number[]; frames: number[][][] };
      }
    ).compatInstances(),
  );
  const black = [0, 0, 0],
    red = [255, 0, 0],
    green = [0, 255, 0],
    blue = [0, 0, 255];
  expect(result).toEqual({
    calls: [2, 2],
    frames: [
      [red, black, red],
      [black, red, red],
      [black, green, blue],
      [black, green, black],
    ],
  });
});

import { registerViewClearsTest } from "./fixtures/compat-view-clears-check.js";
registerViewClearsTest(false);

import { registerSurfaceTest } from "./fixtures/compat-surface-check.js";
registerSurfaceTest(false);
