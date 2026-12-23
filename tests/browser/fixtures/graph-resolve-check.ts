import { fileURLToPath } from "node:url";
import { test, expect } from "@playwright/test";
import { build } from "vite";
import { serveFixture } from "./fixture-server.js";
export function registerGraphCheck() {
  test("clear through a four-sample transient and resolve pass", async ({
    page,
  }, info) => {
    test.setTimeout(90000);
    const result = await build({
      logLevel: "error",
      build: {
        write: false,
        minify: false,
        target: "es2022",
        lib: {
          entry: fileURLToPath(
            new URL("graph-resolve-page.mjs", import.meta.url),
          ),
          formats: ["iife"],
          name: "graph",
        },
      },
    });
    const output = Array.isArray(result) ? result[0] : result;
    if (!("output" in output)) throw Error("missing bundle");
    const server = await serveFixture(output.output[0].code);
    try {
      const gpu = info.project.name === "webgpu";
      await page.goto(server.url);
      const frames = await page.evaluate(
        (gpu) => Reflect.get(window, "graphCheck")(gpu),
        gpu,
      );
      await info.attach("graph-frames.json", {
        body: JSON.stringify(frames),
        contentType: "application/json",
      });
      // Babylon.js 9.40.0 returned the same bytes from a one-sample
      // FrameGraphClearTextureTask copied to the WebGL2 back buffer.
      expect(frames.actual).toEqual(Array(128).fill([32, 96, 180, 255]).flat());
      expect(frames.passes).toBe(2);
      expect(frames.slots).toBe(1);
      expect(frames.planned).toBe(3584);
      expect(frames.bytes).toEqual([frames.planned, frames.planned, 0]);
      expect(frames.destroyed).toBe(true);
      expect(frames.compute).toBe(gpu);
      expect(frames.dispatch).toBe(gpu);
    } finally {
      await server.close();
    }
  });
}
