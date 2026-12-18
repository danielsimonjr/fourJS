import { test } from "@playwright/test";
import { registerBabylonRenderTest } from "../fixtures/babylon-render-check.js";
// Chromium needs shared WebGPU images for Babylon's engine on Linux SwiftShader.
if (process.platform === "linux")
  test.use({
    launchOptions: {
      args: [
        "--use-gl=angle",
        "--use-angle=swiftshader",
        "--enable-unsafe-webgpu",
        "--enable-features=Vulkan",
        "--use-vulkan=swiftshader",
      ],
    },
  });
registerBabylonRenderTest();
