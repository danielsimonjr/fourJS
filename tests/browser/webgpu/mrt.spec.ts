import { registerMrtTest } from "../fixtures/mrt-check.js";
registerMrtTest("webgpu");

import { expect, test, type Page } from "@playwright/test";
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
function canvasTest(name: string, check: (page: Page) => Promise<void>) {
  test(name, async ({ browser, playwright }, info) => {
    // Headless Linux needs a Vulkan swap-chain backing to present a real canvas.
    // Limit this compositor mode to the canvas probe; the other GPU tests render offscreen.
    const dedicated =
      process.platform === "linux"
        ? await playwright.chromium.launch({
            ...info.project.use.launchOptions,
            args: [
              // Keep localhost routed to this runner when replacing ANGLE with Vulkan.
              ...(info.project.use.launchOptions?.args ?? []).filter((flag) =>
                flag.startsWith("--host-resolver-rules="),
              ),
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
      await check(page);
    } finally {
      await page.close();
      await dedicated?.close();
    }
  });
}

canvasTest(
  "copies WebGPU canvas colors before presentation and after resize",
  async (page) => {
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
  },
);

canvasTest(
  "compatibility scenes preserve live meshes and sRGB canvas output",
  async (page) => {
    await loadProbe(page, "compat-scene-page.mjs", "[data-compat-scene=ready]");
    const [reference, gl, gpu] = await page.evaluate(() =>
      (
        window as unknown as { compatScene(): Promise<number[][][]> }
      ).compatScene(),
    );
    expect(reference).toEqual([
      [64, 128, 192, 255],
      [128, 64, 32, 255],
      [32, 208, 96, 255],
      [255, 0, 255, 255],
      [0, 255, 255, 255],
    ]);
    for (const frames of [gl, gpu]) {
      reference.forEach((rgba, i) =>
        rgba.forEach((v, k) =>
          expect(Math.abs(v - frames[i][k])).toBeLessThanOrEqual(1),
        ),
      );
    }
    for (const frames of [gl, gpu]) {
      expect(frames[5]).toEqual([255, 0, 0, 255]);
      expect(frames[6]).toEqual([0, 255, 0, 255]);
    }
  },
);

import { registerViewClearsTest } from "../fixtures/compat-view-clears-check.js";
registerViewClearsTest(true);

import { registerSurfaceTest } from "../fixtures/compat-surface-check.js";
registerSurfaceTest(true);
