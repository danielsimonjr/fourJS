import { test, type Page } from "@playwright/test";

/** Launch a browser with a working WebGPU canvas swap chain on headless Linux. */
export function canvasTest(name: string, check: (page: Page) => Promise<void>) {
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
