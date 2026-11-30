import { registerMrtTest } from "../fixtures/mrt-check.js";
registerMrtTest("webgpu");

import { expect, test } from "@playwright/test";
import { loadProbe } from "../fixtures/cube-background-check.js";
test("copies a resolved native framebuffer rectangle like r187 WebGPU", async ({
  page,
}) => {
  await loadProbe(
    page,
    "webgpu-framebuffer-copy-page.mjs",
    "[data-gpu-framebuffer-copy='ready']",
  );
  const values = await page.evaluate(() =>
    (
      window as unknown as { probeGpuFramebufferCopy(): Promise<number[][]> }
    ).probeGpuFramebufferCopy(),
  );
  expect(values).toEqual([
    [80, 48, 64, 255],
    [80, 48, 64, 255],
    [0.3125, 0.1875, 2.5, 1],
  ]);
});
