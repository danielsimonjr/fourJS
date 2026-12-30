import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { expect, test } from "@playwright/test";
import { build } from "vite";

async function bundleFixture(): Promise<string> {
  const entry = fileURLToPath(
    new URL("../browser/fixtures/visual-categories.ts", import.meta.url),
  );
  if (!existsSync(entry)) {
    throw new Error(`fixture missing: ${entry}`);
  }
  const result = await build({
    logLevel: "error",
    build: {
      write: false,
      minify: false,
      target: "es2022",
      lib: { entry, formats: ["es"], fileName: "visual-categories" },
    },
  });
  const outputs: unknown = Array.isArray(result) ? result[0] : result;
  const chunks: unknown[] =
    typeof outputs === "object" && outputs !== null && "output" in outputs
      ? (outputs as { output: unknown[] }).output
      : [];
  let code = "";
  for (const chunk of chunks) {
    if (typeof chunk === "object" && chunk !== null && "code" in chunk) {
      code += `${String(chunk.code)}\n`;
    }
  }
  if (code === "") {
    throw new Error("the fixture bundled to nothing");
  }
  return code;
}
test.use({
  // Keep the project's software renderer and runner-specific preview address.
  launchOptions: async ({ launchOptions }, use) => {
    await use({
      ...launchOptions,
      args: [...(launchOptions.args ?? []), "--enable-unsafe-webgpu"],
    });
  },
});
let code: string;
test.beforeAll(async () => {
  code = await bundleFixture();
});
for (const backend of ["canvas", "svg", "webgl", "webgpu"]) {
  test("§92 visual categories on " + backend, async ({ page }) => {
    await page.goto("http://localhost:4173/");
    await page.setContent(
      `<!doctype html><body data-backend="${backend}"></body>`,
    );
    page.on("pageerror", (err) => {
      throw err;
    });
    await page.addScriptTag({ content: code, type: "module" });
    await expect(page.locator("#capture[data-drawn]")).toHaveScreenshot(
      backend + ".png",
      { threshold: 0.15, maxDiffPixelRatio: 0.001, timeout: 45000 },
    );
  });
}
