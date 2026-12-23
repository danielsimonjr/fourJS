import { test } from "@playwright/test";
import { loadProbe } from "../fixtures/cube-background-check.js";
import { checkOfflineGlslOutparam } from "../fixtures/offline-glsl-outparam-check.js";

test("renders offline GLSL helper output parameters like the emitted TSL module in r187", async ({
  page,
}, info) => {
  await loadProbe(
    page,
    "offline-tsl-native-page.mjs",
    "[data-offline-tsl='ready']",
  );
  await checkOfflineGlslOutparam(page, info.project.name.includes("webgpu"));
});
