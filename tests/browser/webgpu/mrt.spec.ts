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
test("copies WebGPU canvas colors before presentation and after resize", async ({
  browser,
  playwright,
}, info) => {
  // Headless Linux needs a Vulkan swap-chain backing to present a real canvas.
  // Limit this compositor mode to the canvas probe; the other GPU tests render offscreen.
  const dedicated =
    process.platform === "linux"
      ? await playwright.chromium.launch({
          ...info.project.use.launchOptions,
          args: [
            "--enable-unsafe-webgpu",
            "--use-webgpu-adapter=swiftshader",
            "--enable-features=Vulkan,DefaultANGLEVulkan,VulkanFromANGLE",
            "--enable-vulkan",
            "--disable-vulkan-surface",
            "--use-vulkan=swiftshader",
            "--use-angle=swiftshader",
          ],
        })
      : undefined;
  const page = await (dedicated ?? browser).newPage();
  try {
    await loadProbe(
      page,
      "webgpu-framebuffer-copy-page.mjs",
      "[data-gpu-framebuffer-copy='ready']",
    );
    const rows = await page.evaluate(() =>
      (
        window as unknown as { probeGpuCanvasCopy(): Promise<number[][]> }
      ).probeGpuCanvasCopy(),
    );
    const pixels = [
      0, 0, 255, 255, 255, 0, 0, 255, 255, 0, 0, 255, 0, 255, 255, 255, 255,
      255, 0, 255, 255, 255, 0, 255,
    ];
    expect(rows).toEqual([pixels, pixels]);
  } finally {
    await page.close();
    await dedicated?.close();
  }
});
