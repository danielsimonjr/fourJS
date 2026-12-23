import { fileURLToPath } from "node:url";
import { test, expect } from "@playwright/test";
import { build } from "vite";
import { serveFixture } from "./fixture-server.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

// Babylon.js 9.40.0 matrices and pixels, per backend, on Chromium SwiftShader.
const reference = recorded(import.meta.url);
export function registerBabylonRenderTest() {
  test("recorded Babylon camera, linear texture labels and glTF point attenuation", async ({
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
            new URL("babylon-render-page.mjs", import.meta.url),
          ),
          formats: ["iife"],
          name: "probe",
        },
      },
    });
    const output = Array.isArray(result) ? result[0] : result;
    if (!("output" in output)) throw Error("missing bundle");
    const server = await serveFixture(output.output[0].code);
    try {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(server.url);
      const gpu = info.project.name === "webgpu";
      const expected = reference(gpu ? "webgpu" : "webgl2");
      const native = await page.evaluate(
        (gpu) => Reflect.get(window, "renderReadings")(gpu),
        gpu,
      );
      expect(errors).toEqual([]);
      for (const key of ["view", "projection"]) {
        expect(expected[key]).toHaveLength(16);
        for (let i = 0; i < 16; i++)
          expect(
            Math.abs(expected[key][i] - native[key][i]),
            key + "[" + i + "]",
          ).toBeLessThan(1e-6);
      }
      for (const key of [
        "emission",
        "exposed",
        "lit",
        "packed",
        "ao",
        "normal",
        "inverted",
      ]) {
        expect(expected[key]).toHaveLength(4);
        for (let i = 0; i < 4; i++) {
          const pixel = expected[key][i];
          expect(pixel).toHaveLength(4);
          for (let c = 0; c < 4; c++)
            expect(
              Math.abs(pixel[c] - native[key][i][c]),
              key + " sample " + i + " channel " + c,
            ).toBeLessThanOrEqual(1);
        }
      }
    } finally {
      await server.close();
    }
  });
}
