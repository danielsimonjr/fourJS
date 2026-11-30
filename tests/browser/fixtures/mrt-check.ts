import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { build } from "vite";

/** Checks independent attachment values in the selected browser backend. */
export function registerMrtTest(backend: "webgl" | "webgpu"): void {
  test("writes distinct rgba8 and floating attachments in one draw", async ({
    page,
  }) => {
    const output = await build({
      logLevel: "error",
      build: {
        write: false,
        target: "es2022",
        lib: {
          entry: fileURLToPath(new URL("mrt-page.ts", import.meta.url)),
          name: "mrt",
          formats: ["iife"],
        },
      },
    });
    const bundle = Array.isArray(output) ? output[0] : output;
    if (!("output" in bundle)) throw new Error("Missing MRT fixture.");
    await page.goto("http://localhost:4173/");
    await page.addScriptTag({ content: bundle.output[0].code });
    const [albedo, position, resized] = await page.evaluate(
      (b) => window.probeMrt(b),
      backend,
    );
    expect(albedo).toEqual([
      64, 64, 0, 255, 191, 64, 0, 255, 64, 191, 0, 255, 191, 191, 0, 255,
    ]);
    expect(position).toEqual([
      1, 1, -0.5, 0.5, 3, 1, -0.5, 0.5, 1, 3, -0.5, 0.5, 3, 3, -0.5, 0.5,
    ]);
    expect(resized).toEqual([2, 2, -0.5, 0.5]);
  });
}
