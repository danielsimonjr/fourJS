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
